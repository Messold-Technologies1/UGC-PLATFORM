"""
A fake Claude Messages API, as an httpx transport.

Why this exists: every lesson in part 2 is runnable with NO API key and NO
network. Point a client at this transport and it behaves like the real
endpoint — same JSON shapes, same SSE event sequence, same error bodies,
same rate-limit headers.

It is also, directly, the technique you use to unit-test LLM code
(see lesson_11_testing_mocks.py).

    client = httpx.AsyncClient(transport=mock_transport(), base_url=API_BASE)

Set ANTHROPIC_API_KEY and pass live=True to any lesson's main() to hit the
real API instead.
"""

from __future__ import annotations

import asyncio
import json
import time
import uuid
from typing import Any

import httpx

MODEL = "claude-opus-5-5"
KNOWN_MODELS = {"claude-opus-5-5", "claude-opus-5", "claude-sonnet-5-5",
                "claude-haiku-5-5", "claude-fable-5-2"}


def _usage(inp: int = 25, out: int = 12, **extra: int) -> dict[str, int]:
    return {"input_tokens": inp, "output_tokens": out,
            "cache_creation_input_tokens": 0, "cache_read_input_tokens": 0, **extra}


def _rate_headers(remaining: int = 999) -> dict[str, str]:
    reset = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(time.time() + 60))
    return {
        "request-id": f"req_{uuid.uuid4().hex[:16]}",
        "anthropic-ratelimit-requests-limit": "1000",
        "anthropic-ratelimit-requests-remaining": str(remaining),
        "anthropic-ratelimit-requests-reset": reset,
        "anthropic-ratelimit-input-tokens-limit": "200000",
        "anthropic-ratelimit-input-tokens-remaining": "180000",
        "anthropic-ratelimit-input-tokens-reset": reset,
        "anthropic-ratelimit-output-tokens-limit": "80000",
        "anthropic-ratelimit-output-tokens-remaining": "79000",
        "anthropic-ratelimit-output-tokens-reset": reset,
    }


def _error(status: int, type_: str, message: str, headers: dict | None = None) -> httpx.Response:
    return httpx.Response(
        status,
        json={"type": "error", "error": {"type": type_, "message": message},
              "request_id": f"req_{uuid.uuid4().hex[:16]}"},
        headers={**_rate_headers(), **(headers or {})},
    )


def _sse(event: str, data: dict[str, Any]) -> bytes:
    return f"event: {event}\ndata: {json.dumps(data)}\n\n".encode()


def _stream_body(text: str, *, tool: dict | None = None, fail_midway: bool = False) -> bytes:
    """The exact event sequence the Messages API emits."""
    out = [
        _sse("message_start", {"type": "message_start", "message": {
            "id": f"msg_{uuid.uuid4().hex[:12]}", "type": "message", "role": "assistant",
            "model": MODEL, "content": [], "stop_reason": None,
            "usage": _usage(out=0)}}),
        _sse("content_block_start", {"type": "content_block_start", "index": 0,
                                     "content_block": {"type": "text", "text": ""}}),
    ]
    words = text.split(" ")
    for i, w in enumerate(words):
        if fail_midway and i == 3:
            out.append(_sse("error", {"type": "error", "error": {
                "type": "overloaded_error", "message": "Overloaded"}}))
            return b"".join(out)
        out.append(_sse("content_block_delta", {
            "type": "content_block_delta", "index": 0,
            "delta": {"type": "text_delta", "text": w + (" " if i < len(words) - 1 else "")}}))
        if i % 3 == 0:
            out.append(b": keepalive\n\n")           # SSE comment, must be ignored
            out.append(_sse("ping", {"type": "ping"}))
    out.append(_sse("content_block_stop", {"type": "content_block_stop", "index": 0}))

    stop_reason = "end_turn"
    if tool is not None:
        stop_reason = "tool_use"
        out.append(_sse("content_block_start", {
            "type": "content_block_start", "index": 1,
            "content_block": {"type": "tool_use", "id": f"toolu_{uuid.uuid4().hex[:10]}",
                              "name": tool["name"], "input": {}}}))
        blob = json.dumps(tool["input"])
        for i in range(0, len(blob), 12):            # input arrives in fragments
            out.append(_sse("content_block_delta", {
                "type": "content_block_delta", "index": 1,
                "delta": {"type": "input_json_delta", "partial_json": blob[i:i + 12]}}))
        out.append(_sse("content_block_stop", {"type": "content_block_stop", "index": 1}))

    out.append(_sse("message_delta", {"type": "message_delta",
                                      "delta": {"stop_reason": stop_reason, "stop_sequence": None},
                                      "usage": {"output_tokens": len(words)}}))
    out.append(_sse("message_stop", {"type": "message_stop"}))
    return b"".join(out)


def _embedded_schema(text: str) -> dict | None:
    """Pull the last {...} block out of a prompt and parse it as a schema."""
    start = text.find('{"')
    if start == -1:
        start = text.find("{")
    if start == -1:
        return None
    depth = 0
    for i, ch in enumerate(text[start:], start):
        depth += (ch == "{") - (ch == "}")
        if depth == 0:
            try:
                parsed = json.loads(text[start:i + 1])
            except json.JSONDecodeError:
                return None
            return parsed if isinstance(parsed, dict) and "properties" in parsed else None
    return None


def fake_from_schema(schema: dict, root: dict | None = None) -> Any:
    """Generate a value that actually satisfies a JSON Schema.

    Handles $ref/$defs, enums, numeric bounds, string lengths, arrays and
    nested objects — enough that a mocked response validates against the
    same Pydantic model the real one would.
    """
    root = root if root is not None else schema

    if "$ref" in schema:
        name = schema["$ref"].rsplit("/", 1)[-1]
        return fake_from_schema(root.get("$defs", {}).get(name, {}), root)
    for key in ("anyOf", "oneOf", "allOf"):
        if key in schema:
            options = [o for o in schema[key] if o.get("type") != "null"] or schema[key]
            return fake_from_schema(options[0], root)
    if "enum" in schema:
        return schema["enum"][0]
    if "const" in schema:
        return schema["const"]

    t = schema.get("type")
    if t == "object" or ("properties" in schema and t is None):
        props = schema.get("properties", {})
        required = schema.get("required", list(props))
        return {k: fake_from_schema(v, root) for k, v in props.items() if k in required}
    if t == "array":
        item = schema.get("items", {"type": "string"})
        return [fake_from_schema(item, root)] * max(1, schema.get("minItems", 1))
    if t == "boolean":
        return True
    if t in ("number", "integer"):
        lo = schema.get("minimum", schema.get("exclusiveMinimum", 0))
        hi = schema.get("maximum", schema.get("exclusiveMaximum", lo + 1))
        val = (lo + hi) / 2
        return int(val) if t == "integer" else round(val, 3)
    text = "demo"
    if "maxLength" in schema:
        text = text[: schema["maxLength"]]
    return text


class MockApi:
    """Stateful so lessons can exercise 429 -> success, overload -> success, etc."""

    def __init__(self, latency: float = 0.0) -> None:
        self.latency = latency       # simulated upstream latency, seconds
        self.calls = 0
        self.fail_times = 0          # how many leading calls fail
        self.fail_status = 429
        self.fail_midstream = False
        self.requests: list[dict[str, Any]] = []
        self.json_attempts = 0

    def handler(self, request: httpx.Request) -> httpx.Response:
        self.calls += 1
        path = request.url.path

        if request.headers.get("x-api-key") in (None, ""):
            return _error(401, "authentication_error", "invalid x-api-key")
        if request.headers.get("anthropic-version") is None:
            return _error(400, "invalid_request_error", "missing anthropic-version")

        body = json.loads(request.content or b"{}")
        self.requests.append(body)

        if path.endswith("/count_tokens"):
            # Tools and the system prompt are billed input too.
            chars = len(
                json.dumps(body.get("messages", []))
                + json.dumps(body.get("system", ""))
                + json.dumps(body.get("tools", []))
            )
            return httpx.Response(200, json={"input_tokens": max(1, chars // 4)},
                                  headers=_rate_headers())

        if not path.endswith("/messages"):
            return _error(404, "not_found_error", f"unknown path {path}")

        if "model" not in body or "max_tokens" not in body:
            return _error(400, "invalid_request_error", "model and max_tokens are required")
        if body["model"] not in KNOWN_MODELS:
            # The real API returns 404 for a model that does not exist AND for
            # one your org cannot use — it does not distinguish.
            return _error(404, "not_found_error", f"model: {body['model']}")
        if "temperature" in body or "top_p" in body or "top_k" in body:
            return _error(400, "invalid_request_error",
                          "temperature/top_p/top_k are not supported on this API version")

        # Simulated transient failures
        if self.calls <= self.fail_times:
            if self.fail_status == 429:
                return _error(429, "rate_limit_error", "Number of requests has exceeded your limit",
                              headers={"retry-after": "1"})
            if self.fail_status == 529:
                return _error(529, "overloaded_error", "Overloaded")
            return _error(self.fail_status, "api_error", "Internal server error")

        tool_call = self._maybe_tool_call(body)
        reply = self._reply_text(body)

        if body.get("stream"):
            return httpx.Response(
                200,
                headers={"content-type": "text/event-stream", **_rate_headers()},
                content=_stream_body(reply, tool=tool_call, fail_midway=self.fail_midstream),
            )

        content: list[dict[str, Any]] = [{"type": "text", "text": reply}]
        stop_reason = "end_turn"
        if tool_call is not None:
            content.append({"type": "tool_use", "id": f"toolu_{uuid.uuid4().hex[:10]}",
                            "name": tool_call["name"], "input": tool_call["input"]})
            stop_reason = "tool_use"

        return httpx.Response(200, headers=_rate_headers(), json={
            "id": f"msg_{uuid.uuid4().hex[:12]}", "type": "message", "role": "assistant",
            "model": body["model"], "content": content,
            "stop_reason": stop_reason, "stop_sequence": None,
            "usage": _usage(out=len(reply.split())),
        })

    # -- canned behaviour -------------------------------------------------
    def _reply_text(self, body: dict) -> str:
        fmt = (body.get("output_config") or {}).get("format") or {}
        if fmt.get("type") == "json_schema":
            return json.dumps(fake_from_schema(fmt["schema"]))
        last = body["messages"][-1]
        text = last["content"] if isinstance(last["content"], str) else json.dumps(last["content"])
        if "tool_result" in text:
            return "The weather in Paris is 18 degrees and sunny."

        # "Respond with ONLY JSON matching this schema" -> emulate a model that
        # gets it wrong once (wrapped in prose) and right after being corrected,
        # so the repair loop in lesson 7 can be seen working.
        whole = json.dumps(body["messages"])
        if "schema" in whole.lower() and "{" in whole:
            # The schema was stated in the FIRST message; a correction turn
            # won't repeat it, so scan the whole conversation.
            schema = next(
                (sch for m in body["messages"]
                 if (sch := _embedded_schema(
                     m["content"] if isinstance(m["content"], str) else json.dumps(m["content"])))),
                None,
            )
            if schema:
                good = json.dumps(fake_from_schema(schema))
                self.json_attempts += 1
                if self.json_attempts == 1:
                    return f"Sure! Here is the analysis:\n```json\n{good[:-1]},\n```"
                return good

        return "This is a mocked reply from the fake Messages API endpoint."

    def _maybe_tool_call(self, body: dict) -> dict | None:
        tools = [t for t in body.get("tools", []) if "input_schema" in t]
        if not tools:
            return None
        last = body["messages"][-1]
        blob = last["content"] if isinstance(last["content"], str) else json.dumps(last["content"])
        if "tool_result" in blob:          # already answered -> stop calling
            return None
        t = tools[0]
        args = fake_from_schema(t["input_schema"])
        for key in ("location", "city"):      # make the weather demo read well
            if key in args:
                args[key] = "Paris"
        return {"name": t["name"], "input": args}


    async def ahandler(self, request: httpx.Request) -> httpx.Response:
        """Async handler, so lessons can simulate upstream latency."""
        if self.latency:
            await asyncio.sleep(self.latency)
        return self.handler(request)


def mock_transport(api: MockApi | None = None) -> httpx.MockTransport:
    api = api or MockApi()
    # httpx.MockTransport accepts an async handler for AsyncClient.
    return httpx.MockTransport(api.ahandler if api.latency else api.handler)
