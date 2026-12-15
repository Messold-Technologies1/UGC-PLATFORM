"""
PART 2, LESSON 11 — TESTING LLM CODE WITHOUT CALLING THE API
============================================================

Run:  cd learning/fastapi-llm && .venv/bin/python -m pytest part2_llm_httpx/lesson_11_testing_mocks.py -v

THE RULE
--------
Your unit tests must never hit a real LLM. Real calls are slow, cost money,
and are NON-DETERMINISTIC — a test that asserts on model output is a test
that fails randomly.

WHAT TO TEST (all deterministic)
    the request body you build         <- most bugs live here
    the response parsing               <- content blocks, stop_reason, usage
    retry/backoff decisions            <- which statuses retry, which don't
    streaming accumulation             <- partial_json reassembly, SSE framing
    error mapping                      <- 429 -> LLMRateLimited, etc.
    budgets and caps                   <- iteration and token limits

WHAT NOT TO UNIT-TEST
    whether the model gives a good answer. That is an EVAL: a separate,
    deliberately-run suite with a cost budget and a scored rubric — not
    something in CI on every commit.

HOW: httpx.MockTransport. You write a handler function that receives the
real httpx.Request and returns an httpx.Response. No network, no monkey-
patching, and the request is fully inspectable.
"""

from __future__ import annotations

import asyncio
import json
import os
import sys
from typing import Any

import httpx
import pytest
from pydantic import BaseModel

sys.path.insert(0, os.path.dirname(__file__))
from _mock_api import MockApi, mock_transport  # noqa: E402
from llm_client import (  # noqa: E402
    LLMClient,
    LLMConfig,
    LLMNotFound,
    LLMRateLimited,
    LLMRefusal,
    LLMTruncated,
    _iter_sse,
)


def client(handler: Any, **cfg: Any) -> LLMClient:
    return LLMClient(LLMConfig(api_key="test-key", **cfg),
                     transport=httpx.MockTransport(handler))


def ok(content: list[dict] | None = None, *, stop: str = "end_turn",
       usage: dict | None = None, **extra: Any) -> httpx.Response:
    return httpx.Response(200, headers={"request-id": "req_test"}, json={
        "id": "msg_test", "type": "message", "role": "assistant",
        "model": "claude-opus-5-5",
        "content": content if content is not None else [{"type": "text", "text": "hi"}],
        "stop_reason": stop, "stop_sequence": None,
        "usage": usage or {"input_tokens": 10, "output_tokens": 5,
                           "cache_creation_input_tokens": 0, "cache_read_input_tokens": 0},
        **extra,
    })


def err(status: int, type_: str, message: str = "boom",
        headers: dict | None = None) -> httpx.Response:
    return httpx.Response(status, headers={"request-id": "req_err", **(headers or {})},
                          json={"type": "error", "error": {"type": type_, "message": message}})


# ===========================================================================
# 1. Assert on the REQUEST BODY — where most real bugs are
# ===========================================================================


@pytest.mark.asyncio
async def test_request_body_shape() -> None:
    captured: dict[str, Any] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        captured["headers"] = dict(request.headers)
        captured["body"] = json.loads(request.content)
        captured["url"] = str(request.url)
        return ok()

    async with client(handler) as c:
        await c.complete("Hello", max_tokens=512, effort="low")

    assert captured["url"] == "https://api.anthropic.com/v1/messages"
    assert captured["headers"]["anthropic-version"] == "2026-10-21"
    assert captured["headers"]["x-api-key"] == "test-key"

    body = captured["body"]
    assert body["model"] == "claude-opus-5-5"
    assert body["max_tokens"] == 512
    assert body["messages"] == [{"role": "user", "content": "Hello"}]
    assert body["output_config"]["effort"] == "low"
    # Fields that must NOT be sent on this API version:
    assert "temperature" not in body
    assert "top_p" not in body
    assert "stream" not in body


@pytest.mark.asyncio
async def test_system_prompt_is_top_level_not_a_message() -> None:
    captured: dict[str, Any] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        captured.update(json.loads(request.content))
        return ok()

    async with client(handler) as c:
        await c.message([{"role": "user", "content": "x"}], system="Be terse.")

    assert captured["system"] == "Be terse."
    assert all(m["role"] != "system" for m in captured["messages"])


@pytest.mark.asyncio
async def test_tools_force_auto_tool_choice() -> None:
    captured: dict[str, Any] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        captured.update(json.loads(request.content))
        return ok()

    tool = {"name": "t", "description": "d", "input_schema": {"type": "object"}}
    async with client(handler) as c:
        await c.message([{"role": "user", "content": "x"}], tools=[tool])

    # `any` and `tool` are 400s on current models — the client must send auto.
    assert captured["tool_choice"] == {"type": "auto"}


# ===========================================================================
# 2. Response parsing
# ===========================================================================


@pytest.mark.asyncio
async def test_text_extracted_from_mixed_blocks() -> None:
    blocks = [
        {"type": "thinking", "thinking": "hmm", "signature": "sig"},
        {"type": "text", "text": "Part one. "},
        {"type": "text", "text": "Part two."},
    ]
    async with client(lambda r: ok(blocks)) as c:
        # Note: NOT content[0] — index 0 is a thinking block here.
        assert await c.complete("x") == "Part one. Part two."


@pytest.mark.asyncio
async def test_usage_accumulates_across_calls() -> None:
    async with client(lambda r: ok(usage={"input_tokens": 100, "output_tokens": 20,
                                          "cache_read_input_tokens": 900,
                                          "cache_creation_input_tokens": 0})) as c:
        await c.complete("a")
        await c.complete("b")
        snap = c.usage.snapshot()

    assert snap["calls"] == 2
    assert snap["input_tokens"] == 200
    assert snap["cache_read_tokens"] == 1800
    assert snap["cost_usd"] > 0


@pytest.mark.asyncio
async def test_max_tokens_raises_truncated() -> None:
    async with client(lambda r: ok(stop="max_tokens")) as c:
        with pytest.raises(LLMTruncated):
            await c.complete("x")


@pytest.mark.asyncio
async def test_refusal_raises_with_category() -> None:
    resp = lambda r: ok(stop="refusal", stop_details={"type": "refusal",  # noqa: E731
                                                      "category": "cyber"})
    async with client(resp) as c:
        with pytest.raises(LLMRefusal) as e:
            await c.complete("x")
    assert e.value.category == "cyber"


# ===========================================================================
# 3. Retry behaviour — assert on CALL COUNT, not on timing
# ===========================================================================


@pytest.mark.asyncio
async def test_429_is_retried_then_succeeds() -> None:
    calls = {"n": 0}

    def handler(request: httpx.Request) -> httpx.Response:
        calls["n"] += 1
        if calls["n"] <= 2:
            return err(429, "rate_limit_error", headers={"retry-after": "0"})
        return ok()

    async with client(handler, base_backoff=0.001) as c:
        assert await c.complete("x") == "hi"
    assert calls["n"] == 3
    assert c.usage.retries == 2


@pytest.mark.asyncio
async def test_404_is_not_retried() -> None:
    calls = {"n": 0}

    def handler(request: httpx.Request) -> httpx.Response:
        calls["n"] += 1
        return err(404, "not_found_error", "model: nope")

    async with client(handler) as c:
        with pytest.raises(LLMNotFound):
            await c.complete("x")
    assert calls["n"] == 1          # the important assertion


@pytest.mark.asyncio
async def test_retries_give_up_and_raise() -> None:
    async with client(lambda r: err(529, "overloaded_error"),
                      max_attempts=3, base_backoff=0.001) as c:
        with pytest.raises(Exception):
            await c.complete("x")


@pytest.mark.asyncio
async def test_spend_cap_429_is_not_retried() -> None:
    calls = {"n": 0}

    def handler(request: httpx.Request) -> httpx.Response:
        calls["n"] += 1
        return httpx.Response(429, json={"type": "error", "error": {
            "type": "rate_limit_error", "message": "spend cap",
            "details": {"error_code": "enforced_spend_limit_reached"}}})

    async with client(handler, base_backoff=0.001) as c:
        with pytest.raises(Exception):
            await c.complete("x")
    assert calls["n"] == 1          # a spend cap will never clear by waiting


@pytest.mark.asyncio
async def test_retry_after_header_is_honoured() -> None:
    import time

    calls = {"n": 0}

    def handler(request: httpx.Request) -> httpx.Response:
        calls["n"] += 1
        if calls["n"] == 1:
            return err(429, "rate_limit_error", headers={"retry-after": "1"})
        return ok()

    async with client(handler, base_backoff=10.0) as c:   # backoff would be ~10s
        t0 = time.perf_counter()
        await c.complete("x")
        elapsed = time.perf_counter() - t0

    assert 0.9 < elapsed < 3.0        # it used retry-after: 1, not the backoff


# ===========================================================================
# 4. Streaming
# ===========================================================================


def sse_response(*events: tuple[str, dict]) -> httpx.Response:
    body = b"".join(
        f"event: {name}\ndata: {json.dumps(payload)}\n\n".encode()
        for name, payload in events)
    return httpx.Response(200, headers={"content-type": "text/event-stream"}, content=body)


@pytest.mark.asyncio
async def test_stream_yields_text_and_final_usage() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        assert json.loads(request.content)["stream"] is True
        return sse_response(
            ("message_start", {"type": "message_start", "message": {
                "id": "m", "content": [], "usage": {"input_tokens": 7, "output_tokens": 0}}}),
            ("content_block_start", {"type": "content_block_start", "index": 0,
                                     "content_block": {"type": "text", "text": ""}}),
            ("content_block_delta", {"type": "content_block_delta", "index": 0,
                                     "delta": {"type": "text_delta", "text": "Hello "}}),
            ("content_block_delta", {"type": "content_block_delta", "index": 0,
                                     "delta": {"type": "text_delta", "text": "world"}}),
            ("content_block_stop", {"type": "content_block_stop", "index": 0}),
            ("message_delta", {"type": "message_delta", "delta": {"stop_reason": "end_turn"},
                               "usage": {"output_tokens": 2}}),
            ("message_stop", {"type": "message_stop"}),
        )

    text, final = "", None
    async with client(handler) as c:
        async for chunk in c.stream("x"):
            if chunk.kind == "text":
                text += chunk.text
            elif chunk.kind == "done":
                final = chunk.data

    assert text == "Hello world"
    assert final["stop_reason"] == "end_turn"
    assert final["usage"] == {"input_tokens": 7, "output_tokens": 2}


@pytest.mark.asyncio
async def test_streamed_tool_input_is_reassembled() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        frags = ['{"loca', 'tion": "Pa', 'ris"}']
        return sse_response(
            ("message_start", {"type": "message_start",
                               "message": {"id": "m", "content": [], "usage": {}}}),
            ("content_block_start", {"type": "content_block_start", "index": 0,
                                     "content_block": {"type": "tool_use", "id": "t1",
                                                       "name": "get_weather", "input": {}}}),
            *[("content_block_delta", {"type": "content_block_delta", "index": 0,
                                       "delta": {"type": "input_json_delta",
                                                 "partial_json": f}}) for f in frags],
            ("content_block_stop", {"type": "content_block_stop", "index": 0}),
            ("message_delta", {"type": "message_delta",
                               "delta": {"stop_reason": "tool_use"}, "usage": {}}),
            ("message_stop", {"type": "message_stop"}),
        )

    async with client(handler) as c:
        final = [ch async for ch in c.stream("x")][-1].data

    assert final["content"][0]["input"] == {"location": "Paris"}


@pytest.mark.asyncio
async def test_sse_parser_handles_comments_and_multiline_data() -> None:
    body = (b": keepalive\n\n"
            b"event: x\ndata: {\"a\":\n"
            b"data:  1}\n\n"
            b"data: plain\n\n")
    response = httpx.Response(200, content=body)
    out = [e async for e in _iter_sse(response)]
    assert out == ['{"a":\n 1}', "plain"]


@pytest.mark.asyncio
async def test_in_stream_error_raises() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return sse_response(
            ("message_start", {"type": "message_start",
                               "message": {"id": "m", "content": [], "usage": {}}}),
            ("error", {"type": "error", "error": {"type": "overloaded_error",
                                                  "message": "Overloaded"}}),
        )

    async with client(handler) as c:
        with pytest.raises(Exception, match="overloaded"):
            async for _ in c.stream("x"):
                pass


# ===========================================================================
# 5. Structured output
# ===========================================================================


class Ticket(BaseModel):
    title: str                     # the field that the schema-hardener bug ate
    priority: int
    tags: list[str]


@pytest.mark.asyncio
async def test_structured_schema_is_sent_and_title_survives() -> None:
    captured: dict[str, Any] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        captured.update(json.loads(request.content))
        return ok([{"type": "text",
                    "text": '{"title":"Bug","priority":1,"tags":["ui"]}'}])

    async with client(handler) as c:
        result = await c.structured("Make a ticket", Ticket)

    schema = captured["output_config"]["format"]["schema"]
    assert schema["additionalProperties"] is False
    assert set(schema["properties"]) == {"title", "priority", "tags"}   # regression test
    assert sorted(schema["required"]) == ["priority", "tags", "title"]
    assert result.title == "Bug" and result.priority == 1


# ===========================================================================
# 6. The tool loop
# ===========================================================================


@pytest.mark.asyncio
async def test_tool_loop_sends_all_results_in_one_user_message() -> None:
    bodies: list[dict] = []

    def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content)
        bodies.append(body)
        if len(bodies) == 1:
            return ok([
                {"type": "tool_use", "id": "a", "name": "echo", "input": {"v": 1}},
                {"type": "tool_use", "id": "b", "name": "echo", "input": {"v": 2}},
            ], stop="tool_use")
        return ok([{"type": "text", "text": "done"}])

    async def echo(v: int) -> dict:
        return {"v": v}

    async with client(handler) as c:
        out = await c.run_tools("go", tools=[
            {"name": "echo", "description": "e",
             "input_schema": {"type": "object", "properties": {"v": {"type": "integer"}}}}
        ], handlers={"echo": echo})

    assert out["tool_calls"] == 2
    follow_up = bodies[1]["messages"][-1]
    assert follow_up["role"] == "user"
    assert [b["tool_use_id"] for b in follow_up["content"]] == ["a", "b"]   # one message


@pytest.mark.asyncio
async def test_failing_tool_returns_is_error_not_an_exception() -> None:
    bodies: list[dict] = []

    def handler(request: httpx.Request) -> httpx.Response:
        bodies.append(json.loads(request.content))
        if len(bodies) == 1:
            return ok([{"type": "tool_use", "id": "a", "name": "boom", "input": {}}],
                      stop="tool_use")
        return ok([{"type": "text", "text": "recovered"}])

    async def boom() -> None:
        raise ValueError("nope")

    async with client(handler) as c:
        out = await c.run_tools("go", tools=[], handlers={"boom": boom})

    result_block = bodies[1]["messages"][-1]["content"][0]
    assert result_block["is_error"] is True
    assert "ValueError" in result_block["content"]
    assert out["text"] == "recovered"


@pytest.mark.asyncio
async def test_iteration_cap_is_enforced() -> None:
    calls = {"n": 0}

    def handler(request: httpx.Request) -> httpx.Response:
        calls["n"] += 1
        return ok([{"type": "tool_use", "id": f"t{calls['n']}", "name": "echo",
                    "input": {"v": 1}}], stop="tool_use")       # never stops

    async def echo(v: int) -> dict:
        return {"v": v}

    async with client(handler) as c:
        out = await c.run_tools("go", tools=[], handlers={"echo": echo},
                                max_iterations=3)

    assert out["stopped"] == "max_iterations"
    assert calls["n"] == 3          # the cap is what saved you money


# ===========================================================================
# 7. Concurrency cap
# ===========================================================================


@pytest.mark.asyncio
async def test_concurrency_cap_is_respected() -> None:
    live = {"now": 0, "peak": 0}

    async def handler(request: httpx.Request) -> httpx.Response:
        live["now"] += 1
        live["peak"] = max(live["peak"], live["now"])
        await asyncio.sleep(0.02)
        live["now"] -= 1
        return ok()

    async with client(handler, max_concurrency=3) as c:
        await asyncio.gather(*(c.complete("x") for _ in range(12)))

    assert live["peak"] <= 3


# ===========================================================================
# 8. The bundled fake API, for integration-ish tests
# ===========================================================================


@pytest.mark.asyncio
async def test_against_the_fake_api() -> None:
    api = MockApi()
    async with LLMClient(LLMConfig(api_key="k"), transport=mock_transport(api)) as c:
        text = await c.complete("hello")
        assert text
        assert api.calls == 1
        assert api.requests[0]["model"] == "claude-opus-5-5"


# ===========================================================================
# 9. Recording real responses as fixtures (do this once, by hand)
# ===========================================================================
# Hit the API once with a script, save response.json() to tests/fixtures/*.json,
# and replay it from MockTransport forever after. You get realistic shapes
# without a per-test bill. Re-record when the API version changes.
#
#     def handler(request):
#         return httpx.Response(200, json=json.loads(
#             Path("tests/fixtures/tool_use.json").read_text()))


if __name__ == "__main__":
    raise SystemExit(pytest.main([__file__, "-v"]))
