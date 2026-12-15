"""
PART 2, LESSON 3 — STREAMING AND PARSING SSE BY HAND
====================================================

Run:  python part2_llm_httpx/lesson_03_streaming.py        (mock)
      python part2_llm_httpx/lesson_03_streaming.py --live (real API)

WHY STREAM
----------
1. Time-to-first-token instead of time-to-last-token. A 30s answer feels
   instant if the first word lands in 600ms.
2. Non-streaming requests must finish inside one HTTP timeout. With large
   max_tokens you WILL hit it — so streaming is mandatory above ~16k output.
3. You can abort mid-generation and stop paying.

THE EVENT SEQUENCE (memorise this)
----------------------------------
    message_start          full message shell, usage.input_tokens is final
      content_block_start  index 0, {"type":"text"} or {"type":"tool_use"}
      content_block_delta  xN  <- text_delta / input_json_delta / thinking_delta
      content_block_stop
      (repeat the block trio for each content block)
    message_delta          stop_reason + the FINAL usage.output_tokens
    message_stop
    ping                   may appear anywhere; ignore it
    error                  may appear anywhere; the stream then ends

Deltas by block type:
    text_delta        {"text": "chunk"}             -> append to text
    input_json_delta  {"partial_json": "{\\"a\\":"}   -> concat, parse at the END
    thinking_delta    {"thinking": "..."}           -> reasoning summary
    signature_delta   {"signature": "..."}          -> keep it with the block
"""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import sys
import time
from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from typing import Any

import httpx

sys.path.insert(0, os.path.dirname(__file__))
from _mock_api import MockApi, mock_transport  # noqa: E402

API_BASE = "https://api.anthropic.com"
MODEL = "claude-opus-5-5"


def make_client(*, live: bool, api: MockApi | None = None) -> httpx.AsyncClient:
    kwargs: dict[str, Any] = dict(
        base_url=API_BASE,
        headers={
            "content-type": "application/json",
            "anthropic-version": "2026-10-21",
            "x-api-key": os.environ.get("ANTHROPIC_API_KEY", "mock-key"),
        },
        # READ TIMEOUT ON A STREAM IS THE GAP BETWEEN CHUNKS, not the total.
        # 30s is generous for token deltas and catches a genuinely stalled
        # upstream. Thinking models can be quiet for a while before the first
        # token — allow for that or you will kill healthy requests.
        timeout=httpx.Timeout(connect=5.0, read=60.0, write=30.0, pool=10.0),
    )
    if not live:
        kwargs["transport"] = mock_transport(api or MockApi())
    return httpx.AsyncClient(**kwargs)


# ---------------------------------------------------------------------------
# 1. A CORRECT SSE PARSER
# ---------------------------------------------------------------------------
# Do not write `if line.startswith("data: "): json.loads(line[6:])` and call
# it done. Real rules:
#   * a message ends at a BLANK line
#   * `data:` may repeat; the values join with "\n"
#   * a line starting with ":" is a comment (keepalive) — ignore it
#   * the field separator is ": " but a bare ":" with no space is legal
#   * [DONE] sentinel: some providers send it, Anthropic does not — tolerate it


@dataclass
class SSEEvent:
    event: str = "message"
    data: str = ""
    id: str | None = None
    retry: int | None = None


async def iter_sse(response: httpx.Response) -> AsyncIterator[SSEEvent]:
    """Turn an httpx streaming response into SSE events."""
    event = SSEEvent()
    data_lines: list[str] = []

    async for raw in response.aiter_lines():
        line = raw.rstrip("\r")

        if line == "":                                  # dispatch on blank line
            if data_lines:
                event.data = "\n".join(data_lines)
                yield event
            event, data_lines = SSEEvent(), []
            continue

        if line.startswith(":"):                        # comment / keepalive
            continue

        field, _, value = line.partition(":")
        value = value[1:] if value.startswith(" ") else value

        if field == "event":
            event.event = value
        elif field == "data":
            data_lines.append(value)
        elif field == "id":
            event.id = value
        elif field == "retry" and value.isdigit():
            event.retry = int(value)

    if data_lines:                                      # stream ended unterminated
        event.data = "\n".join(data_lines)
        yield event


# ---------------------------------------------------------------------------
# 2. Minimal: just print the tokens
# ---------------------------------------------------------------------------


async def stream_text(client: httpx.AsyncClient, prompt: str) -> AsyncIterator[str]:
    body = {
        "model": MODEL,
        "max_tokens": 64_000,          # streaming -> be generous
        "stream": True,
        "messages": [{"role": "user", "content": prompt}],
        "output_config": {"effort": "medium"},
    }
    async with client.stream("POST", "/v1/messages", json=body) as r:
        if r.status_code >= 400:
            # MUST read the body before touching .text on a stream.
            await r.aread()
            raise httpx.HTTPStatusError(r.text, request=r.request, response=r)

        async for ev in iter_sse(r):
            if ev.data in ("[DONE]", ""):
                continue
            payload = json.loads(ev.data)
            kind = payload.get("type")

            if kind == "content_block_delta":
                delta = payload["delta"]
                if delta["type"] == "text_delta":
                    yield delta["text"]
            elif kind == "error":
                # An in-stream error is NOT retried by anything. Handle it.
                err = payload["error"]
                raise RuntimeError(f"stream error {err['type']}: {err['message']}")
            elif kind == "message_stop":
                return


# ---------------------------------------------------------------------------
# 3. Full accumulator: rebuild the complete Message from the stream
# ---------------------------------------------------------------------------
# This is what an SDK's `.get_final_message()` does. You need it whenever the
# stream may contain tool calls or thinking blocks.


@dataclass
class StreamAccumulator:
    message: dict[str, Any] = field(default_factory=dict)
    blocks: dict[int, dict[str, Any]] = field(default_factory=dict)
    json_buf: dict[int, list[str]] = field(default_factory=dict)
    stop_reason: str | None = None
    usage: dict[str, int] = field(default_factory=dict)
    first_token_at: float | None = None
    error: dict[str, Any] | None = None

    def handle(self, payload: dict[str, Any]) -> None:
        kind = payload.get("type")

        if kind == "message_start":
            self.message = payload["message"]
            self.usage = dict(self.message.get("usage", {}))

        elif kind == "content_block_start":
            idx = payload["index"]
            self.blocks[idx] = dict(payload["content_block"])
            if self.blocks[idx]["type"] == "tool_use":
                self.json_buf[idx] = []

        elif kind == "content_block_delta":
            idx, delta = payload["index"], payload["delta"]
            block = self.blocks.setdefault(idx, {"type": "text", "text": ""})
            dt = delta["type"]
            if dt == "text_delta":
                if self.first_token_at is None:
                    self.first_token_at = time.perf_counter()
                block["text"] = block.get("text", "") + delta["text"]
            elif dt == "input_json_delta":
                # NEVER json.loads a partial_json fragment. Concatenate first.
                self.json_buf.setdefault(idx, []).append(delta["partial_json"])
            elif dt == "thinking_delta":
                block["thinking"] = block.get("thinking", "") + delta["thinking"]
            elif dt == "signature_delta":
                block["signature"] = delta["signature"]

        elif kind == "content_block_stop":
            idx = payload["index"]
            if idx in self.json_buf:
                blob = "".join(self.json_buf[idx])
                try:
                    self.blocks[idx]["input"] = json.loads(blob) if blob else {}
                except json.JSONDecodeError:
                    # Truncated tool input (hit max_tokens, or eager streaming).
                    # Treat it like an invalid tool call; do NOT execute it.
                    self.blocks[idx]["input"] = {}
                    self.blocks[idx]["_invalid_json"] = blob

        elif kind == "message_delta":
            self.stop_reason = payload["delta"].get("stop_reason")
            self.usage.update(payload.get("usage", {}))   # final output_tokens

        elif kind == "error":
            self.error = payload["error"]

        # "ping", "message_stop" need no handling

    def finalize(self) -> dict[str, Any]:
        msg = dict(self.message)
        msg["content"] = [self.blocks[i] for i in sorted(self.blocks)]
        msg["stop_reason"] = self.stop_reason
        msg["usage"] = self.usage
        return msg

    @property
    def text(self) -> str:
        return "".join(b.get("text", "") for b in self.blocks.values() if b["type"] == "text")


async def stream_message(
    client: httpx.AsyncClient, body: dict[str, Any],
    on_text: Any = None,
) -> dict[str, Any]:
    """Stream a request and return the assembled Message, like a non-streaming call."""
    body = {**body, "stream": True}
    acc = StreamAccumulator()
    started = time.perf_counter()

    async with client.stream("POST", "/v1/messages", json=body) as r:
        if r.status_code >= 400:
            await r.aread()
            raise httpx.HTTPStatusError(
                f"{r.status_code}: {r.text}", request=r.request, response=r)

        async for ev in iter_sse(r):
            if not ev.data or ev.data == "[DONE]":
                continue
            payload = json.loads(ev.data)
            acc.handle(payload)
            if on_text and payload.get("type") == "content_block_delta" \
                    and payload["delta"]["type"] == "text_delta":
                on_text(payload["delta"]["text"])

    if acc.error:
        raise RuntimeError(f"stream error: {acc.error}")

    msg = acc.finalize()
    msg["_metrics"] = {
        "ttft_s": round((acc.first_token_at or started) - started, 3),
        "total_s": round(time.perf_counter() - started, 3),
    }
    return msg


# ---------------------------------------------------------------------------
# 4. Aborting a stream (stop paying immediately)
# ---------------------------------------------------------------------------
# Breaking out of the `async for` and leaving the `async with` closes the
# connection, which tells the server to stop generating.


async def stream_until(client: httpx.AsyncClient, prompt: str, max_chars: int) -> str:
    out: list[str] = []
    async for chunk in stream_text(client, prompt):
        out.append(chunk)
        if sum(map(len, out)) >= max_chars:
            break                       # closes the connection on exit
    return "".join(out)


# ---------------------------------------------------------------------------
# 5. Streaming gotchas
# ---------------------------------------------------------------------------
# * An `error` event arrives with HTTP 200 already sent. No retry layer sees
#   it. Handle it explicitly, as above.
# * A stream that dies mid-flight (RemoteProtocolError / ReadTimeout) leaves
#   you with PARTIAL text and no usage. Decide: discard, or keep and mark it.
# * Retrying a failed stream restarts from zero and bills you again. Only
#   retry if nothing was emitted yet, or you are happy to pay twice.
# * usage.input_tokens is final in `message_start`; output_tokens is only
#   correct after `message_delta`.
# * Do not `json.loads` a `partial_json` fragment.
# * Do not assume index 0 is text — with thinking on it is a thinking block.


# ---------------------------------------------------------------------------
# 6. Demo
# ---------------------------------------------------------------------------


async def main(live: bool) -> None:
    async with make_client(live=live) as client:
        print("--- 1. token-by-token ---")
        async for chunk in stream_text(client, "Write one sentence about streaming."):
            print(chunk, end="", flush=True)
        print("\n")

        print("--- 2. full accumulation ---")
        msg = await stream_message(client, {
            "model": MODEL, "max_tokens": 1024,
            "messages": [{"role": "user", "content": "Hello"}],
        })
        print("text:", msg["content"][0]["text"][:80])
        print("stop_reason:", msg["stop_reason"], "| usage:", msg["usage"])
        print("metrics:", msg["_metrics"])

        print("\n--- 3. streamed tool call: fragments reassembled ---")
        msg = await stream_message(client, {
            "model": MODEL, "max_tokens": 1024,
            "messages": [{"role": "user", "content": "Weather in Paris?"}],
            "tools": [{"name": "get_weather", "description": "Get weather",
                       "input_schema": {"type": "object",
                                        "properties": {"location": {"type": "string"}},
                                        "required": ["location"]}}],
        })
        print("stop_reason:", msg["stop_reason"])
        for b in msg["content"]:
            print(" block:", b["type"], b.get("input") or (b.get("text") or "")[:40])

        print("\n--- 4. early abort ---")
        partial = await stream_until(client, "Write a long essay.", max_chars=20)
        print(f"stopped after {len(partial)} chars: {partial!r}")

        print("\n--- 5. in-stream error ---")
        api = MockApi(); api.fail_midstream = True
        async with make_client(live=False, api=api) as c2:
            try:
                await stream_message(c2, {"model": MODEL, "max_tokens": 100,
                                          "messages": [{"role": "user", "content": "hi"}]})
            except RuntimeError as e:
                print("caught:", e)


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--live", action="store_true")
    asyncio.run(main(p.parse_args().live))
