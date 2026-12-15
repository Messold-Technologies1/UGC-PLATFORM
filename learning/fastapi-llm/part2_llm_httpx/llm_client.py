"""
PART 2, LESSON 10 — THE PRODUCTION CLIENT
=========================================

Everything from lessons 1-9, assembled into one reusable class. Part 3 wires
this into FastAPI unchanged.

Run:  python part2_llm_httpx/llm_client.py

WHAT IT DOES
------------
  * one pooled AsyncClient, created once, closed on shutdown
  * typed errors you can branch on
  * retries with jittered backoff, retry-after honoured, non-retryable fast-fail
  * a concurrency cap so inbound load cannot stampede the upstream
  * streaming with a correct SSE parser and full message accumulation
  * token counting, usage tracking, cost accounting
  * structured output via output_config.format
  * a tool loop with budgets
  * NEVER logs the API key or full prompts
"""

from __future__ import annotations

import asyncio
import json
import logging
import os
import random
import sys
import time
from collections.abc import AsyncIterator, Awaitable, Callable
from dataclasses import dataclass, field
from email.utils import parsedate_to_datetime
from typing import Any, TypeVar

import httpx
from pydantic import BaseModel

sys.path.insert(0, os.path.dirname(__file__))

log = logging.getLogger("llm")
T = TypeVar("T", bound=BaseModel)

API_BASE = "https://api.anthropic.com"
API_VERSION = "2026-10-21"
DEFAULT_MODEL = "claude-opus-5-5"

PRICES = {
    "claude-opus-5-5": {"in": 4.00, "out": 20.00, "cache_read": 0.20, "cache_write": 5.00},
    "claude-sonnet-5-5": {"in": 2.00, "out": 10.00, "cache_read": 0.10, "cache_write": 2.50},
    "claude-haiku-5-5": {"in": 0.10, "out": 0.50, "cache_read": 0.01, "cache_write": 0.125},
}


# ---------------------------------------------------------------------------
# Errors — one class per thing a caller might handle differently
# ---------------------------------------------------------------------------


class LLMError(Exception):
    def __init__(self, message: str, *, request_id: str | None = None,
                 status: int | None = None) -> None:
        super().__init__(message)
        self.request_id, self.status = request_id, status


class LLMBadRequest(LLMError): ...          # 400/422 — your bug, do not retry
class LLMAuthError(LLMError): ...           # 401/403 — config problem
class LLMNotFound(LLMError): ...            # 404 — bad model id
class LLMRateLimited(LLMError):             # 429
    def __init__(self, *a: Any, retry_after: float | None = None, **kw: Any) -> None:
        super().__init__(*a, **kw)
        self.retry_after = retry_after
class LLMOverloaded(LLMError): ...          # 529
class LLMServerError(LLMError): ...         # 5xx
class LLMTimeout(LLMError): ...             # network/read timeouts
class LLMStreamError(LLMError): ...         # an `error` event mid-stream
class LLMRefusal(LLMError):                 # stop_reason == "refusal"
    def __init__(self, *a: Any, category: str | None = None, **kw: Any) -> None:
        super().__init__(*a, **kw)
        self.category = category
class LLMTruncated(LLMError): ...           # stop_reason == "max_tokens"


RETRYABLE = (LLMRateLimited, LLMOverloaded, LLMServerError, LLMTimeout)


# ---------------------------------------------------------------------------
# Config and accounting
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class LLMConfig:
    api_key: str
    model: str = DEFAULT_MODEL
    base_url: str = API_BASE
    api_version: str = API_VERSION
    max_concurrency: int = 8
    max_attempts: int = 4
    base_backoff: float = 0.5
    max_backoff: float = 20.0
    retry_budget_s: float = 90.0
    connect_timeout: float = 5.0
    read_timeout: float = 120.0
    stream_read_timeout: float = 60.0
    default_effort: str = "medium"


@dataclass
class Usage:
    input_tokens: int = 0
    output_tokens: int = 0
    cache_read: int = 0
    cache_write: int = 0
    calls: int = 0
    errors: int = 0
    retries: int = 0

    def add(self, usage: dict[str, int]) -> None:
        self.calls += 1
        self.input_tokens += usage.get("input_tokens", 0)
        self.output_tokens += usage.get("output_tokens", 0)
        self.cache_read += usage.get("cache_read_input_tokens", 0)
        self.cache_write += usage.get("cache_creation_input_tokens", 0)

    def cost_usd(self, model: str = DEFAULT_MODEL) -> float:
        p = PRICES.get(model, PRICES[DEFAULT_MODEL])
        return (self.input_tokens * p["in"] + self.output_tokens * p["out"]
                + self.cache_read * p["cache_read"]
                + self.cache_write * p["cache_write"]) / 1_000_000

    def snapshot(self, model: str = DEFAULT_MODEL) -> dict[str, Any]:
        return {"calls": self.calls, "errors": self.errors, "retries": self.retries,
                "input_tokens": self.input_tokens, "output_tokens": self.output_tokens,
                "cache_read_tokens": self.cache_read, "cache_write_tokens": self.cache_write,
                "cost_usd": round(self.cost_usd(model), 6)}


@dataclass
class StreamChunk:
    kind: str                      # "text" | "thinking" | "tool_start" | "done" | "error"
    text: str = ""
    data: dict[str, Any] = field(default_factory=dict)


# ---------------------------------------------------------------------------
# The client
# ---------------------------------------------------------------------------


class LLMClient:
    def __init__(self, config: LLMConfig, *, transport: httpx.AsyncBaseTransport | None = None):
        self.config = config
        self.usage = Usage()
        self._sem = asyncio.Semaphore(config.max_concurrency)
        self._client = httpx.AsyncClient(
            base_url=config.base_url,
            headers={
                "content-type": "application/json",
                "anthropic-version": config.api_version,
                "x-api-key": config.api_key,
            },
            timeout=httpx.Timeout(connect=config.connect_timeout, read=config.read_timeout,
                                  write=30.0, pool=10.0),
            limits=httpx.Limits(max_connections=config.max_concurrency * 2,
                                max_keepalive_connections=config.max_concurrency),
            transport=transport,
        )

    async def aclose(self) -> None:
        await self._client.aclose()

    async def __aenter__(self) -> "LLMClient":
        return self

    async def __aexit__(self, *exc: Any) -> None:
        await self.aclose()

    # -- body building ----------------------------------------------------
    def build_body(
        self, messages: list[dict[str, Any]], *,
        system: Any = None, tools: list[dict] | None = None,
        max_tokens: int = 16_000, effort: str | None = None,
        output_schema: dict | None = None, thinking: bool = False,
        stream: bool = False, model: str | None = None,
        stop_sequences: list[str] | None = None, metadata: dict | None = None,
    ) -> dict[str, Any]:
        output_config: dict[str, Any] = {"effort": effort or self.config.default_effort}
        if output_schema is not None:
            output_config["format"] = {"type": "json_schema", "schema": output_schema}
        body: dict[str, Any] = {
            "model": model or self.config.model,
            "max_tokens": max_tokens,
            "messages": messages,
            "output_config": output_config,
        }
        if system is not None:
            body["system"] = system
        if tools:
            body["tools"] = tools
            body["tool_choice"] = {"type": "auto"}
        if thinking:
            body["thinking"] = {"type": "adaptive", "display": "summarized"}
        if stream:
            body["stream"] = True
        if stop_sequences:
            body["stop_sequences"] = stop_sequences
        if metadata:
            body["metadata"] = metadata
        return body

    # -- error mapping ----------------------------------------------------
    @staticmethod
    def _raise_for(response: httpx.Response, payload: dict[str, Any]) -> None:
        rid = response.headers.get("request-id")
        err = payload.get("error", {})
        msg = f"{err.get('type', 'error')}: {err.get('message', response.text[:200])}"
        code = (err.get("details") or {}).get("error_code")
        status = response.status_code

        if status == 429:
            if code == "enforced_spend_limit_reached":
                raise LLMBadRequest(f"spend cap reached — {msg}", request_id=rid, status=status)
            raise LLMRateLimited(msg, request_id=rid, status=status,
                                 retry_after=_retry_after(response))
        if status == 529:
            raise LLMOverloaded(msg, request_id=rid, status=status)
        if status in (401, 403):
            raise LLMAuthError(msg, request_id=rid, status=status)
        if status == 404:
            raise LLMNotFound(msg, request_id=rid, status=status)
        if status >= 500:
            raise LLMServerError(msg, request_id=rid, status=status)
        raise LLMBadRequest(msg, request_id=rid, status=status)

    def _backoff(self, attempt: int) -> float:
        raw = min(self.config.max_backoff, self.config.base_backoff * 2 ** attempt)
        return random.uniform(0, raw)                    # full jitter

    # -- the core request -------------------------------------------------
    async def _request(self, path: str, body: dict[str, Any]) -> dict[str, Any]:
        deadline = time.monotonic() + self.config.retry_budget_s

        for attempt in range(self.config.max_attempts):
            try:
                async with self._sem:
                    response = await self._client.post(path, json=body)
                if response.status_code >= 400:
                    self._raise_for(response, _safe_json(response))
                return response.json()

            except (httpx.TimeoutException, httpx.ConnectError,
                    httpx.RemoteProtocolError, httpx.ReadError) as e:
                error: LLMError = LLMTimeout(f"{type(e).__name__}: {e}")
            except LLMError as e:
                error = e

            self.usage.errors += 1
            last = attempt == self.config.max_attempts - 1
            if not isinstance(error, RETRYABLE) or last or time.monotonic() >= deadline:
                raise error

            hint = getattr(error, "retry_after", None)
            delay = hint if hint is not None else self._backoff(attempt)
            delay = min(delay, max(0.0, deadline - time.monotonic()))
            self.usage.retries += 1
            log.warning("llm retry %d/%d in %.2fs: %s (request-id=%s)",
                        attempt + 1, self.config.max_attempts - 1, delay,
                        error, error.request_id)
            await asyncio.sleep(delay)

        raise LLMServerError("retries exhausted")        # unreachable

    # -- public API -------------------------------------------------------
    async def complete(self, prompt: str | list[dict[str, Any]], **kw: Any) -> str:
        """One-shot: prompt in, text out."""
        msg = await self.message(prompt, **kw)
        return _text_of(msg)

    async def message(self, prompt: str | list[dict[str, Any]], **kw: Any) -> dict[str, Any]:
        messages = ([{"role": "user", "content": prompt}] if isinstance(prompt, str)
                    else prompt)
        body = self.build_body(messages, **kw)
        msg = await self._request("/v1/messages", body)
        self.usage.add(msg.get("usage", {}))
        _check_stop(msg)
        return msg

    async def structured(self, prompt: str, schema_model: type[T], **kw: Any) -> T:
        schema = _harden_schema(schema_model.model_json_schema())
        kw.setdefault("effort", "low")
        msg = await self.message(prompt, output_schema=schema, **kw)
        return schema_model.model_validate_json(_text_of(msg))

    async def count_tokens(self, messages: list[dict[str, Any]], *,
                           system: Any = None, tools: list[dict] | None = None,
                           model: str | None = None) -> int:
        body: dict[str, Any] = {"model": model or self.config.model, "messages": messages}
        if system is not None:
            body["system"] = system
        if tools:
            body["tools"] = tools
        return (await self._request("/v1/messages/count_tokens", body))["input_tokens"]

    # -- streaming --------------------------------------------------------
    async def stream(self, prompt: str | list[dict[str, Any]],
                     **kw: Any) -> AsyncIterator[StreamChunk]:
        messages = ([{"role": "user", "content": prompt}] if isinstance(prompt, str)
                    else prompt)
        kw.setdefault("max_tokens", 64_000)
        body = self.build_body(messages, stream=True, **kw)
        blocks: dict[int, dict[str, Any]] = {}
        json_buf: dict[int, list[str]] = {}
        usage: dict[str, int] = {}
        stop_reason: str | None = None

        async with self._sem:
            async with self._client.stream(
                "POST", "/v1/messages", json=body,
                timeout=httpx.Timeout(connect=self.config.connect_timeout,
                                      read=self.config.stream_read_timeout,
                                      write=30.0, pool=10.0),
            ) as response:
                if response.status_code >= 400:
                    await response.aread()
                    self._raise_for(response, _safe_json(response))

                async for event in _iter_sse(response):
                    if not event or event == "[DONE]":
                        continue
                    payload = json.loads(event)
                    kind = payload.get("type")

                    if kind == "message_start":
                        usage = dict(payload["message"].get("usage", {}))
                    elif kind == "content_block_start":
                        idx = payload["index"]
                        blocks[idx] = dict(payload["content_block"])
                        if blocks[idx]["type"] == "tool_use":
                            json_buf[idx] = []
                            yield StreamChunk("tool_start", data=blocks[idx])
                    elif kind == "content_block_delta":
                        idx, delta = payload["index"], payload["delta"]
                        block = blocks.setdefault(idx, {"type": "text", "text": ""})
                        if delta["type"] == "text_delta":
                            block["text"] = block.get("text", "") + delta["text"]
                            yield StreamChunk("text", text=delta["text"])
                        elif delta["type"] == "thinking_delta":
                            block["thinking"] = block.get("thinking", "") + delta["thinking"]
                            yield StreamChunk("thinking", text=delta["thinking"])
                        elif delta["type"] == "input_json_delta":
                            json_buf.setdefault(idx, []).append(delta["partial_json"])
                        elif delta["type"] == "signature_delta":
                            block["signature"] = delta["signature"]
                    elif kind == "content_block_stop":
                        idx = payload["index"]
                        if idx in json_buf:
                            raw = "".join(json_buf[idx])
                            try:
                                blocks[idx]["input"] = json.loads(raw) if raw else {}
                            except json.JSONDecodeError:
                                blocks[idx]["input"] = {}
                                blocks[idx]["_invalid_json"] = raw
                    elif kind == "message_delta":
                        stop_reason = payload["delta"].get("stop_reason")
                        usage.update(payload.get("usage", {}))
                    elif kind == "error":
                        err = payload["error"]
                        yield StreamChunk("error", data=err)
                        raise LLMStreamError(f"{err.get('type')}: {err.get('message')}")

        self.usage.add(usage)
        message = {"content": [blocks[i] for i in sorted(blocks)],
                   "stop_reason": stop_reason, "usage": usage}
        yield StreamChunk("done", data=message)

    # -- tool loop --------------------------------------------------------
    async def run_tools(
        self,
        prompt: str,
        tools: list[dict[str, Any]],
        handlers: dict[str, Callable[..., Awaitable[Any]]],
        *, system: Any = None, max_iterations: int = 8, max_tool_calls: int = 20,
        on_event: Callable[[str, Any], None] | None = None, **kw: Any,
    ) -> dict[str, Any]:
        messages: list[dict[str, Any]] = [{"role": "user", "content": prompt}]
        emit = on_event or (lambda *_: None)
        calls = 0

        for iteration in range(1, max_iterations + 1):
            msg = await self.message(messages, tools=tools, system=system, **kw)
            messages.append({"role": "assistant", "content": msg["content"]})
            emit("assistant", msg)

            if msg.get("stop_reason") != "tool_use":
                return {"text": _text_of(msg), "messages": messages,
                        "iterations": iteration, "tool_calls": calls}

            blocks = [b for b in msg["content"] if b["type"] == "tool_use"]
            if calls + len(blocks) > max_tool_calls:
                messages.append({"role": "user", "content": [
                    {"type": "tool_result", "tool_use_id": b["id"], "is_error": True,
                     "content": "Tool budget exhausted; answer with what you have."}
                    for b in blocks]})
                continue

            results = await asyncio.gather(
                *(_invoke(b, handlers, emit) for b in blocks))
            calls += len(results)
            messages.append({"role": "user", "content": results})

        return {"text": "", "messages": messages, "iterations": max_iterations,
                "tool_calls": calls, "stopped": "max_iterations"}


# ---------------------------------------------------------------------------
# helpers
# ---------------------------------------------------------------------------


async def _invoke(block: dict[str, Any], handlers: dict[str, Callable[..., Awaitable[Any]]],
                  emit: Callable[[str, Any], None]) -> dict[str, Any]:
    emit("tool_call", block)
    handler = handlers.get(block.get("name", ""))
    try:
        if handler is None:
            raise KeyError(f"unknown tool {block.get('name')!r}")
        value = await handler(**(block.get("input") or {}))
        result = {"type": "tool_result", "tool_use_id": block["id"],
                  "content": value if isinstance(value, str) else json.dumps(value)}
    except Exception as e:
        log.exception("tool %s failed", block.get("name"))
        result = {"type": "tool_result", "tool_use_id": block["id"],
                  "content": f"{type(e).__name__}: {e}", "is_error": True}
    emit("tool_result", result)
    return result


async def _iter_sse(response: httpx.Response) -> AsyncIterator[str]:
    data: list[str] = []
    async for raw in response.aiter_lines():
        line = raw.rstrip("\r")
        if line == "":
            if data:
                yield "\n".join(data)
            data = []
            continue
        if line.startswith(":"):
            continue
        field_name, _, value = line.partition(":")
        if field_name == "data":
            data.append(value[1:] if value.startswith(" ") else value)
    if data:
        yield "\n".join(data)


def _text_of(msg: dict[str, Any]) -> str:
    return "".join(b.get("text", "") for b in msg.get("content", [])
                   if b.get("type") == "text")


def _check_stop(msg: dict[str, Any]) -> None:
    reason = msg.get("stop_reason")
    if reason == "refusal":
        raise LLMRefusal("model declined the request",
                         category=(msg.get("stop_details") or {}).get("category"))
    if reason == "max_tokens":
        raise LLMTruncated("output hit max_tokens")


def _retry_after(response: httpx.Response) -> float | None:
    raw = response.headers.get("retry-after")
    if not raw:
        return None
    raw = raw.strip()
    if raw.isdigit():
        return float(raw)
    try:
        return max(0.0, parsedate_to_datetime(raw).timestamp() - time.time())
    except (TypeError, ValueError):
        return None


def _safe_json(response: httpx.Response) -> dict[str, Any]:
    try:
        return response.json()
    except (json.JSONDecodeError, ValueError):
        return {"error": {"type": "unknown", "message": response.text[:500]}}


def _harden_schema(schema: dict[str, Any]) -> dict[str, Any]:
    """Tighten a Pydantic JSON Schema for the API.

    * objects get additionalProperties:false and an explicit `required`
    * cosmetic `title` keys are dropped (they are prompt tokens you pay for)

CAREFUL: `properties` is a MAP of names to schemas, not a schema. Walking it
as if it were one deletes a field genuinely called "title". Recurse into its
VALUES, never into the map itself.
"""
    _walk_schema(schema)
    return schema


def _walk_schema(node: Any) -> None:
    if isinstance(node, list):
        for item in node:
            _walk_schema(item)
        return
    if not isinstance(node, dict):
        return

    if node.get("type") == "object" and isinstance(node.get("properties"), dict):
        node["additionalProperties"] = False
        node.setdefault("required", list(node["properties"]))
    node.pop("title", None)

    for key, value in node.items():
        if key in ("properties", "$defs", "definitions", "patternProperties"):
            if isinstance(value, dict):
                for sub in value.values():          # values, not the map
                    _walk_schema(sub)
        elif key in ("required", "enum", "examples", "const"):
            continue                                 # data, not schema
        else:
            _walk_schema(value)


def client_from_env(**overrides: Any) -> LLMClient:
    key = os.environ.get("ANTHROPIC_API_KEY")
    if not key:
        raise RuntimeError("ANTHROPIC_API_KEY is not set")
    return LLMClient(LLMConfig(api_key=key, **overrides))


# ---------------------------------------------------------------------------
# Demo
# ---------------------------------------------------------------------------


if __name__ == "__main__":
    from _mock_api import MockApi, mock_transport

    class Summary(BaseModel):
        title: str
        bullets: list[str]
        urgency: int

    async def demo() -> None:
        logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
        api = MockApi(latency=0.01)
        client = LLMClient(LLMConfig(api_key="mock-key", max_concurrency=4),
                           transport=mock_transport(api))

        async with client:
            print("--- complete ---")
            print(" ", await client.complete("Say hi", max_tokens=100))

            print("\n--- structured ---")
            print(" ", await client.structured("Summarise this ticket", Summary))

            print("\n--- count_tokens ---")
            print(" ", await client.count_tokens([{"role": "user", "content": "hello"}]))

            print("\n--- stream ---")
            async for chunk in client.stream("Tell me something"):
                if chunk.kind == "text":
                    print(chunk.text, end="", flush=True)
                elif chunk.kind == "done":
                    print(f"\n  [stop={chunk.data['stop_reason']} "
                          f"usage={chunk.data['usage']}]")

            print("\n--- tool loop ---")
            async def weather(location: str, **_: Any) -> dict[str, Any]:
                return {"location": location, "temp_c": 18}

            out = await client.run_tools(
                "Weather in Paris?",
                tools=[{"name": "get_weather", "description": "Current weather",
                        "strict": True,
                        "input_schema": {"type": "object",
                                         "properties": {"location": {"type": "string"}},
                                         "required": ["location"],
                                         "additionalProperties": False}}],
                handlers={"get_weather": weather},
                on_event=lambda k, v: (
                    print(f"  {k}: {json.dumps(v)[:80]}") if k.startswith("tool") else None),
            )
            print(" ", out["text"])

            print("\n--- retries on 429 ---")
            api.fail_times, api.calls = 2, 0
            print(" ", (await client.complete("retry me", max_tokens=50))[:50])

            print("\n--- non-retryable fails fast ---")
            api.fail_times = 0
            try:
                await client.message([{"role": "user", "content": "x"}],
                                     model="claude-does-not-exist")
            except LLMNotFound as e:
                print("  LLMNotFound:", str(e)[:70])

            print("\n--- usage ---")
            print(" ", client.usage.snapshot())

    asyncio.run(demo())
