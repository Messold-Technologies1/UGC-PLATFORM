"""
PART 3 — TESTING THE WHOLE SERVICE, WITH ZERO NETWORK CALLS
===========================================================

Run:  cd learning/fastapi-llm && .venv/bin/python -m pytest part3_integration/test_app.py -v

The pattern: override the `get_llm` dependency with an LLMClient whose
transport is an httpx.MockTransport. Everything else — routing, validation,
auth, SSE framing, error mapping, background tasks — is the real code.
"""

from __future__ import annotations

import json
import os
import sys
from collections.abc import Iterator
from typing import Any

import httpx
import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "part2_llm_httpx"))

from llm_client import LLMClient, LLMConfig  # noqa: E402
from part3_integration.app import AUDIT, app, get_llm  # noqa: E402

AUTH = {"X-API-Key": "test-key"}


# ---------------------------------------------------------------------------
# Canned upstream responses
# ---------------------------------------------------------------------------


def message_response(text: str = "Hello from the model", *, stop: str = "end_turn",
                     usage: dict | None = None) -> httpx.Response:
    return httpx.Response(200, headers={"request-id": "req_test"}, json={
        "id": "msg_1", "type": "message", "role": "assistant", "model": "claude-opus-5-5",
        "content": [{"type": "text", "text": text}],
        "stop_reason": stop, "stop_sequence": None,
        "usage": usage or {"input_tokens": 12, "output_tokens": 4,
                           "cache_creation_input_tokens": 0, "cache_read_input_tokens": 0},
    })


def stream_response(words: list[str]) -> httpx.Response:
    frames = [("message_start", {"type": "message_start", "message": {
        "id": "m", "content": [], "usage": {"input_tokens": 9, "output_tokens": 0}}})]
    frames.append(("content_block_start", {"type": "content_block_start", "index": 0,
                                           "content_block": {"type": "text", "text": ""}}))
    for w in words:
        frames.append(("content_block_delta", {"type": "content_block_delta", "index": 0,
                                               "delta": {"type": "text_delta", "text": w}}))
    frames += [
        ("content_block_stop", {"type": "content_block_stop", "index": 0}),
        ("message_delta", {"type": "message_delta", "delta": {"stop_reason": "end_turn"},
                           "usage": {"output_tokens": len(words)}}),
        ("message_stop", {"type": "message_stop"}),
    ]
    body = b"".join(f"event: {n}\ndata: {json.dumps(p)}\n\n".encode() for n, p in frames)
    return httpx.Response(200, headers={"content-type": "text/event-stream"}, content=body)


def count_response(n: int = 20) -> httpx.Response:
    return httpx.Response(200, json={"input_tokens": n})


class Upstream:
    """Routes mock traffic and records what the app actually sent."""

    def __init__(self) -> None:
        self.requests: list[dict[str, Any]] = []
        self.token_count = 20
        self.messages_response: Any = message_response

    def handler(self, request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content or b"{}")
        self.requests.append(body)
        if request.url.path.endswith("/count_tokens"):
            return count_response(self.token_count)
        if body.get("stream"):
            return stream_response(["Hello ", "there ", "friend"])
        resp = self.messages_response
        return resp(body) if callable(resp) and resp is not message_response else resp()


# ---------------------------------------------------------------------------
# Fixtures
# ---------------------------------------------------------------------------


@pytest.fixture
def upstream() -> Upstream:
    return Upstream()


@pytest.fixture
def client(upstream: Upstream) -> Iterator[TestClient]:
    llm = LLMClient(LLMConfig(api_key="test", base_backoff=0.001),
                    transport=httpx.MockTransport(upstream.handler))
    app.dependency_overrides[get_llm] = lambda: llm
    AUDIT.clear()
    with TestClient(app) as c:
        yield c
    app.dependency_overrides.clear()


# ---------------------------------------------------------------------------
# Auth and validation
# ---------------------------------------------------------------------------


def test_auth_required(client: TestClient) -> None:
    assert client.post("/v1/chat", json={"message": "hi"}).status_code == 401


@pytest.mark.parametrize(("payload", "expected"), [
    ({"message": ""}, 422),                      # min_length
    ({}, 422),                                   # missing
    ({"message": "hi", "max_tokens": 0}, 422),   # ge=1
    ({"message": "hi", "effort": "turbo"}, 422),  # not in the Literal
    ({"message": "hi"}, 200),
])
def test_request_validation(client: TestClient, payload: dict, expected: int) -> None:
    assert client.post("/v1/chat", json=payload, headers=AUTH).status_code == expected


# ---------------------------------------------------------------------------
# The happy path
# ---------------------------------------------------------------------------


def test_chat_returns_contract(client: TestClient) -> None:
    r = client.post("/v1/chat", json={"message": "hi"}, headers=AUTH)
    assert r.status_code == 200
    body = r.json()
    assert body["message"] == "Hello from the model"
    assert body["stop_reason"] == "end_turn"
    assert body["conversation_id"].startswith("conv_")
    assert body["usage"]["output_tokens"] == 4
    assert body["usage"]["cost_usd"] > 0
    assert r.headers["X-Request-ID"]


def test_request_id_is_echoed(client: TestClient) -> None:
    r = client.post("/v1/chat", json={"message": "hi"},
                    headers={**AUTH, "X-Request-ID": "trace-abc"})
    assert r.headers["X-Request-ID"] == "trace-abc"


def test_conversation_history_is_sent_upstream(client: TestClient, upstream: Upstream) -> None:
    first = client.post("/v1/chat", json={"message": "one"}, headers=AUTH).json()
    cid = first["conversation_id"]
    client.post("/v1/chat", json={"message": "two", "conversation_id": cid}, headers=AUTH)

    second_call = [r for r in upstream.requests if "messages" in r and "max_tokens" in r][-1]
    roles = [m["role"] for m in second_call["messages"]]
    assert roles == ["user", "assistant", "user"]       # history replayed, alternating


def test_assistant_content_blocks_are_stored_not_just_text(
    client: TestClient, upstream: Upstream
) -> None:
    cid = client.post("/v1/chat", json={"message": "one"}, headers=AUTH).json()["conversation_id"]
    stored = client.get(f"/v1/conversations/{cid}", headers=AUTH).json()["messages"]
    assistant = stored[1]
    assert isinstance(assistant["content"], list)       # blocks, not a string
    assert assistant["content"][0]["type"] == "text"


def test_system_prompt_is_forwarded(client: TestClient, upstream: Upstream) -> None:
    client.post("/v1/chat", json={"message": "hi", "system": "Be terse."}, headers=AUTH)
    call = [r for r in upstream.requests if "max_tokens" in r][-1]
    assert call["system"] == "Be terse."


def test_effort_is_forwarded(client: TestClient, upstream: Upstream) -> None:
    client.post("/v1/chat", json={"message": "hi", "effort": "xhigh"}, headers=AUTH)
    call = [r for r in upstream.requests if "max_tokens" in r][-1]
    assert call["output_config"]["effort"] == "xhigh"


# ---------------------------------------------------------------------------
# Guards
# ---------------------------------------------------------------------------


def test_oversized_conversation_is_413_not_an_upstream_400(
    client: TestClient, upstream: Upstream
) -> None:
    upstream.token_count = 10_000_000
    r = client.post("/v1/chat", json={"message": "hi"}, headers=AUTH)
    assert r.status_code == 413
    # and it never reached the model
    assert not any("max_tokens" in req for req in upstream.requests)


# ---------------------------------------------------------------------------
# Upstream failures map to honest status codes
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(("status", "error_type", "expected"), [
    (429, "rate_limit_error", 503),      # not the caller's fault
    (529, "overloaded_error", 503),
    (500, "api_error", 502),
    (401, "authentication_error", 500),  # our key is misconfigured
    (404, "not_found_error", 500),       # our model id is wrong
    (400, "invalid_request_error", 500), # our body is wrong
])
def test_upstream_error_mapping(upstream: Upstream, status: int,
                                error_type: str, expected: int) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/count_tokens"):
            return count_response(10)
        return httpx.Response(status, json={"type": "error",
                                            "error": {"type": error_type, "message": "x"}})

    llm = LLMClient(LLMConfig(api_key="t", max_attempts=2, base_backoff=0.001),
                    transport=httpx.MockTransport(handler))
    app.dependency_overrides[get_llm] = lambda: llm
    try:
        with TestClient(app) as c:
            r = c.post("/v1/chat", json={"message": "hi"}, headers=AUTH)
        assert r.status_code == expected
        assert r.json()["error"]["code"]
        if expected >= 500:
            # internals must not leak to the caller
            assert "x" not in r.json()["error"]["message"]
    finally:
        app.dependency_overrides.clear()


def test_refusal_is_422(upstream: Upstream) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/count_tokens"):
            return count_response(10)
        return httpx.Response(200, json={
            "id": "m", "type": "message", "role": "assistant", "model": "claude-opus-5-5",
            "content": [], "stop_reason": "refusal",
            "stop_details": {"type": "refusal", "category": "cyber"},
            "usage": {"input_tokens": 1, "output_tokens": 0}})

    llm = LLMClient(LLMConfig(api_key="t"), transport=httpx.MockTransport(handler))
    app.dependency_overrides[get_llm] = lambda: llm
    try:
        with TestClient(app) as c:
            r = c.post("/v1/chat", json={"message": "hi"}, headers=AUTH)
        assert r.status_code == 422
        assert r.json()["error"]["code"] == "content_declined"
    finally:
        app.dependency_overrides.clear()


# ---------------------------------------------------------------------------
# Streaming
# ---------------------------------------------------------------------------


def parse_sse(raw: str) -> list[tuple[str, dict]]:
    out = []
    for frame in raw.split("\n\n"):
        if not frame.strip():
            continue
        event, data = "message", []
        for line in frame.split("\n"):
            if line.startswith(":"):
                continue
            if line.startswith("event:"):
                event = line[6:].strip()
            elif line.startswith("data:"):
                data.append(line[5:].lstrip())
        if data:
            out.append((event, json.loads("\n".join(data))))
    return out


def test_stream_event_sequence(client: TestClient) -> None:
    with client.stream("POST", "/v1/chat/stream",
                       json={"message": "hi"}, headers=AUTH) as r:
        assert r.headers["content-type"].startswith("text/event-stream")
        assert r.headers["x-accel-buffering"] == "no"
        events = parse_sse("".join(r.iter_text()))

    names = [name for name, _ in events]
    assert names[0] == "start"
    assert names[-1] == "done"
    assert names.count("token") == 3

    text = "".join(payload["text"] for name, payload in events if name == "token")
    assert text == "Hello there friend"

    done = events[-1][1]
    assert done["stop_reason"] == "end_turn"
    assert done["usage"]["output_tokens"] == 3
    assert done["conversation_id"] == events[0][1]["conversation_id"]


def test_stream_persists_the_turn(client: TestClient) -> None:
    with client.stream("POST", "/v1/chat/stream",
                       json={"message": "hi"}, headers=AUTH) as r:
        events = parse_sse("".join(r.iter_text()))
    cid = events[0][1]["conversation_id"]
    stored = client.get(f"/v1/conversations/{cid}", headers=AUTH).json()
    assert stored["turns"] == 2


def test_stream_guard_runs_before_the_first_byte(client: TestClient, upstream: Upstream) -> None:
    # A failure found before the stream starts must be a real HTTP error,
    # not a 200 with an error event.
    upstream.token_count = 10_000_000
    r = client.post("/v1/chat/stream", json={"message": "hi"}, headers=AUTH)
    assert r.status_code == 413


def test_stream_error_is_in_band(upstream: Upstream) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/count_tokens"):
            return count_response(10)
        body = (b'event: message_start\ndata: {"type":"message_start",'
                b'"message":{"id":"m","content":[],"usage":{}}}\n\n'
                b'event: error\ndata: {"type":"error","error":'
                b'{"type":"overloaded_error","message":"Overloaded"}}\n\n')
        return httpx.Response(200, headers={"content-type": "text/event-stream"},
                              content=body)

    llm = LLMClient(LLMConfig(api_key="t"), transport=httpx.MockTransport(handler))
    app.dependency_overrides[get_llm] = lambda: llm
    try:
        with TestClient(app) as c:
            with c.stream("POST", "/v1/chat/stream",
                          json={"message": "hi"}, headers=AUTH) as r:
                assert r.status_code == 200          # already committed
                events = parse_sse("".join(r.iter_text()))
        assert events[-1][0] == "error"
    finally:
        app.dependency_overrides.clear()


# ---------------------------------------------------------------------------
# Structured output
# ---------------------------------------------------------------------------


def test_summarize_validates_against_the_schema(upstream: Upstream) -> None:
    payload = {"headline": "It works", "bullets": ["a", "b"],
               "sentiment": "positive", "confidence": 0.9}

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/count_tokens"):
            return count_response(10)
        body = json.loads(request.content)
        schema = body["output_config"]["format"]["schema"]
        assert schema["additionalProperties"] is False
        assert set(schema["properties"]) == {"headline", "bullets", "sentiment", "confidence"}
        return message_response(json.dumps(payload))

    llm = LLMClient(LLMConfig(api_key="t"), transport=httpx.MockTransport(handler))
    app.dependency_overrides[get_llm] = lambda: llm
    try:
        with TestClient(app) as c:
            r = c.post("/v1/summarize", json={"text": "some text"}, headers=AUTH)
        assert r.status_code == 200
        assert r.json() == payload
    finally:
        app.dependency_overrides.clear()


# ---------------------------------------------------------------------------
# Background tasks and ops
# ---------------------------------------------------------------------------


def test_background_task_runs_after_the_response(client: TestClient) -> None:
    assert AUDIT == []
    client.post("/v1/chat", json={"message": "hi"}, headers=AUTH)
    # TestClient waits for background tasks before returning.
    assert len(AUDIT) == 1
    assert AUDIT[0]["cost_usd"] > 0
    assert "prompt_chars" in AUDIT[0]


def test_health_and_metrics(client: TestClient) -> None:
    assert client.get("/healthz").json() == {"status": "ok"}
    assert client.get("/readyz").json()["status"] == "ok"
    body = client.get("/metrics", headers=AUTH).json()
    assert "llm" in body and "uptime_s" in body


def test_readyz_degrades_when_upstream_is_down() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(500, json={"type": "error",
                                         "error": {"type": "api_error", "message": "down"}})

    llm = LLMClient(LLMConfig(api_key="t", max_attempts=1), transport=httpx.MockTransport(handler))
    app.dependency_overrides[get_llm] = lambda: llm
    try:
        with TestClient(app) as c:
            r = c.get("/readyz")
        assert r.status_code == 503
        assert r.json()["status"] == "degraded"
    finally:
        app.dependency_overrides.clear()


def test_404_for_unknown_conversation(client: TestClient) -> None:
    assert client.get("/v1/conversations/conv_nope", headers=AUTH).status_code == 404


def test_openapi_is_valid(client: TestClient) -> None:
    schema = client.get("/openapi.json").json()
    assert "/v1/chat" in schema["paths"]
    assert "/v1/chat/stream" in schema["paths"]
    assert "ChatResponse" in schema["components"]["schemas"]


if __name__ == "__main__":
    raise SystemExit(pytest.main([__file__, "-v"]))
