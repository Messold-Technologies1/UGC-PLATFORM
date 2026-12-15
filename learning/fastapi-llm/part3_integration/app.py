"""
PART 3 — THE WHOLE THING: A FASTAPI SERVICE IN FRONT OF AN LLM
==============================================================

Run it:
    cd learning/fastapi-llm
    .venv/bin/uvicorn part3_integration.app:app --reload
    # no API key needed: it runs against the bundled fake API.
    # For the real thing:  export ANTHROPIC_API_KEY=sk-ant-...  APP_USE_MOCK=false

Then open http://127.0.0.1:8000 for a working streaming chat UI,
or http://127.0.0.1:8000/docs for the API.

WHAT THIS DEMONSTRATES, END TO END
----------------------------------
  lifespan            one pooled LLM client for the whole process
  dependencies        auth, rate limit, the client, the conversation store
  Pydantic            request/response contracts that cannot leak secrets
  SSE streaming       token-by-token, with keepalives and disconnect handling
  background tasks    persisting the transcript and usage after responding
  error handling      upstream failures mapped to honest HTTP status codes
  observability       request ids, structured logs, per-request cost
  tests               the whole app, with zero network calls (test_app.py)
"""

from __future__ import annotations

import asyncio
import json
import logging
import os
import sys
import time
import uuid
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from contextvars import ContextVar
from datetime import datetime, timezone
from typing import Annotated, Any, Literal

import httpx
from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    FastAPI,
    Header,
    HTTPException,
    Request,
    Response,
    status,
)
from fastapi.responses import HTMLResponse, JSONResponse, StreamingResponse
from pydantic import BaseModel, Field
from pydantic_settings import BaseSettings, SettingsConfigDict

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "part2_llm_httpx"))
from _mock_api import MockApi, mock_transport  # noqa: E402
from llm_client import (  # noqa: E402
    LLMAuthError,
    LLMBadRequest,
    LLMClient,
    LLMConfig,
    LLMError,
    LLMNotFound,
    LLMOverloaded,
    LLMRateLimited,
    LLMRefusal,
    LLMServerError,
    LLMStreamError,
    LLMTimeout,
    LLMTruncated,
)

# ---------------------------------------------------------------------------
# Config
# ---------------------------------------------------------------------------


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="APP_", env_file=".env", extra="ignore")

    anthropic_api_key: str = ""
    use_mock: bool = True                 # APP_USE_MOCK=false to go live
    model: str = "claude-opus-5-5"
    max_concurrency: int = 8
    default_max_tokens: int = 4096
    max_input_tokens: int = 100_000
    rate_limit_per_minute: int = 30
    log_level: str = "INFO"


settings = Settings()

# ---------------------------------------------------------------------------
# Logging with a request id
# ---------------------------------------------------------------------------

request_id_ctx: ContextVar[str] = ContextVar("request_id", default="-")


class _RidFilter(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        record.rid = request_id_ctx.get()
        return True


handler = logging.StreamHandler(sys.stdout)
handler.setFormatter(logging.Formatter("%(asctime)s %(levelname)-5s [%(rid)s] %(name)s %(message)s"))
handler.addFilter(_RidFilter())
logging.getLogger().handlers = [handler]
logging.getLogger().setLevel(settings.log_level)
logging.getLogger("httpx").setLevel(logging.WARNING)
log = logging.getLogger("chat")


# ---------------------------------------------------------------------------
# Schemas  (separate In / Out models — never one model for both)
# ---------------------------------------------------------------------------


class ChatRequest(BaseModel):
    message: Annotated[str, Field(min_length=1, max_length=50_000,
                                  description="The user's message")]
    conversation_id: str | None = Field(None, description="Omit to start a new conversation")
    system: str | None = Field(None, max_length=20_000)
    max_tokens: Annotated[int, Field(ge=1, le=64_000)] = settings.default_max_tokens
    effort: Literal["low", "medium", "high", "xhigh", "max"] = "medium"
    thinking: bool = False


class UsageOut(BaseModel):
    input_tokens: int
    output_tokens: int
    cache_read_tokens: int = 0
    cost_usd: float


class ChatResponse(BaseModel):
    conversation_id: str
    message: str
    stop_reason: str | None
    usage: UsageOut
    latency_ms: int


class ErrorOut(BaseModel):
    error: dict[str, Any]


class SummaryRequest(BaseModel):
    text: Annotated[str, Field(min_length=1, max_length=100_000)]


class Summary(BaseModel):
    """Structured output contract — this schema is sent to the model."""

    headline: Annotated[str, Field(max_length=120, description="One-line summary")]
    bullets: Annotated[list[str], Field(max_length=5, description="Key points")]
    sentiment: Literal["positive", "neutral", "negative"]
    confidence: Annotated[float, Field(ge=0, le=1)]


# ---------------------------------------------------------------------------
# A conversation store (swap for Redis/Postgres; the interface is the seam)
# ---------------------------------------------------------------------------


class ConversationStore:
    def __init__(self, max_turns: int = 40) -> None:
        self._data: dict[str, list[dict[str, Any]]] = {}
        self.max_turns = max_turns

    def get(self, cid: str) -> list[dict[str, Any]]:
        return list(self._data.get(cid, []))

    def append(self, cid: str, *messages: dict[str, Any]) -> None:
        turns = self._data.setdefault(cid, [])
        turns.extend(messages)
        if len(turns) > self.max_turns:
            # Drop whole user+assistant pairs so roles keep alternating.
            del turns[: len(turns) - self.max_turns]

    def new_id(self) -> str:
        return f"conv_{uuid.uuid4().hex[:12]}"


# ---------------------------------------------------------------------------
# Lifespan — build the expensive things exactly once
# ---------------------------------------------------------------------------


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[dict[str, Any]]:
    transport = None
    if settings.use_mock:
        log.warning("running against the BUNDLED FAKE API (set APP_USE_MOCK=false to go live)")
        transport = mock_transport(MockApi(latency=0.02))
    elif not settings.anthropic_api_key:
        raise RuntimeError("APP_ANTHROPIC_API_KEY is required when APP_USE_MOCK=false")

    llm = LLMClient(
        LLMConfig(
            api_key=settings.anthropic_api_key or "mock-key",
            model=settings.model,
            max_concurrency=settings.max_concurrency,
        ),
        transport=transport,
    )
    store = ConversationStore()
    log.info("started model=%s mock=%s concurrency=%d",
             settings.model, settings.use_mock, settings.max_concurrency)
    try:
        yield {"llm": llm, "store": store, "started_at": time.time()}
    finally:
        log.info("shutting down; lifetime usage=%s", llm.usage.snapshot(settings.model))
        await llm.aclose()


app = FastAPI(
    title="Chat service",
    version="1.0.0",
    description="FastAPI in front of the Claude Messages API, called with raw httpx.",
    lifespan=lifespan,
    responses={500: {"model": ErrorOut}},
)


# ---------------------------------------------------------------------------
# Middleware
# ---------------------------------------------------------------------------


@app.middleware("http")
async def observability(request: Request, call_next):
    rid = request.headers.get("x-request-id") or uuid.uuid4().hex[:12]
    token = request_id_ctx.set(rid)
    started = time.perf_counter()
    try:
        response = await call_next(request)
        took = (time.perf_counter() - started) * 1000
        log.info("%s %s -> %d in %.0fms", request.method, request.url.path,
                 response.status_code, took)
        response.headers["X-Request-ID"] = rid
        response.headers["X-Response-Time-Ms"] = f"{took:.0f}"
        return response
    except Exception:
        log.exception("unhandled error on %s %s", request.method, request.url.path)
        raise
    finally:
        request_id_ctx.reset(token)


# ---------------------------------------------------------------------------
# Dependencies
# ---------------------------------------------------------------------------


def get_llm(request: Request) -> LLMClient:
    return request.state.llm


def get_store(request: Request) -> ConversationStore:
    return request.state.store


LLM = Annotated[LLMClient, Depends(get_llm)]
Store = Annotated[ConversationStore, Depends(get_store)]


async def current_user(x_api_key: Annotated[str | None, Header()] = None) -> str:
    # Toy auth. Lesson 10 of part 1 has the real patterns.
    if not x_api_key:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "X-API-Key header is required")
    return f"user-{x_api_key[:6]}"


User = Annotated[str, Depends(current_user)]


class _Window:
    def __init__(self, limit: int) -> None:
        self.limit = limit
        self.hits: dict[str, list[float]] = {}

    def check(self, key: str) -> tuple[bool, int, float]:
        now = time.monotonic()
        bucket = [t for t in self.hits.get(key, []) if now - t < 60]
        allowed = len(bucket) < self.limit
        if allowed:
            bucket.append(now)
        self.hits[key] = bucket
        reset = 60 - (now - bucket[0]) if bucket else 60.0
        return allowed, max(0, self.limit - len(bucket)), reset


_window = _Window(settings.rate_limit_per_minute)


async def rate_limit(user: User, response: Response) -> None:
    ok, remaining, reset = _window.check(user)
    response.headers["X-RateLimit-Remaining"] = str(remaining)
    if not ok:
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "Rate limit exceeded",
                            headers={"Retry-After": f"{reset:.0f}"})


# ---------------------------------------------------------------------------
# Mapping upstream errors to honest HTTP status codes
# ---------------------------------------------------------------------------
# The client's problem and the upstream's problem are different failures.
# A 429 from Anthropic is NOT the caller's fault — it is capacity, so 503.


UPSTREAM_STATUS: list[tuple[type[LLMError], int, str]] = [
    (LLMRefusal,     422, "content_declined"),
    (LLMTruncated,   502, "response_truncated"),
    (LLMBadRequest,  500, "upstream_bad_request"),   # our bug, not the caller's
    (LLMAuthError,   500, "upstream_auth_misconfigured"),
    (LLMNotFound,    500, "upstream_model_unavailable"),
    (LLMRateLimited, 503, "upstream_rate_limited"),
    (LLMOverloaded,  503, "upstream_overloaded"),
    (LLMServerError, 502, "upstream_error"),
    (LLMTimeout,     504, "upstream_timeout"),
    (LLMStreamError, 502, "upstream_stream_error"),
]


@app.exception_handler(LLMError)
async def llm_error_handler(request: Request, exc: LLMError) -> JSONResponse:
    http_status, code = 502, "upstream_error"
    for kind, status_code, slug in UPSTREAM_STATUS:
        if isinstance(exc, kind):
            http_status, code = status_code, slug
            break

    log.error("llm failure %s: %s (upstream request-id=%s)",
              code, exc, getattr(exc, "request_id", None))

    headers: dict[str, str] = {}
    if isinstance(exc, (LLMRateLimited, LLMOverloaded)):
        headers["Retry-After"] = str(int(getattr(exc, "retry_after", None) or 5))

    return JSONResponse(
        status_code=http_status,
        content={"error": {
            "code": code,
            # Never forward the upstream message verbatim to an end user; it
            # can contain internals. Log it, return something stable.
            "message": "The language model is temporarily unavailable."
                       if http_status >= 500 else str(exc),
            "request_id": request_id_ctx.get(),
        }},
        headers=headers,
    )


# ---------------------------------------------------------------------------
# Routes
# ---------------------------------------------------------------------------

api = APIRouter(prefix="/v1", tags=["chat"], dependencies=[Depends(rate_limit)])


@api.post("/chat", response_model=ChatResponse,
          responses={401: {"model": ErrorOut}, 503: {"model": ErrorOut}})
async def chat(
    body: ChatRequest, user: User, llm: LLM, store: Store, tasks: BackgroundTasks
) -> ChatResponse:
    """Non-streaming chat. Use this when you need the whole answer at once."""
    started = time.perf_counter()
    cid = body.conversation_id or store.new_id()
    history = store.get(cid)
    messages = [*history, {"role": "user", "content": body.message}]

    # Guard the context window BEFORE sending, so an over-long request fails
    # as a clean 413 instead of an upstream 400.
    n = await llm.count_tokens(messages, system=body.system)
    if n > settings.max_input_tokens:
        raise HTTPException(
            # HTTP_413_REQUEST_ENTITY_TOO_LARGE is the deprecated spelling in
            # current Starlette; the new name is HTTP_413_CONTENT_TOO_LARGE.
            getattr(status, "HTTP_413_CONTENT_TOO_LARGE", 413),
            f"Conversation is {n} tokens, limit is {settings.max_input_tokens}. "
            "Start a new conversation.",
        )

    before = llm.usage.input_tokens, llm.usage.output_tokens, llm.usage.cache_read
    msg = await llm.message(
        messages, system=body.system, max_tokens=body.max_tokens,
        effort=body.effort, thinking=body.thinking,
        metadata={"user_id": user},
    )
    after = llm.usage.input_tokens, llm.usage.output_tokens, llm.usage.cache_read
    text = "".join(b.get("text", "") for b in msg["content"] if b.get("type") == "text")

    # Append the RAW content list so tool_use/thinking blocks survive.
    store.append(cid, {"role": "user", "content": body.message},
                 {"role": "assistant", "content": msg["content"]})

    # Anything that need not block the response goes to a background task.
    tasks.add_task(persist_turn, cid, user, body.message, text, msg["usage"])

    delta = {"input_tokens": after[0] - before[0], "output_tokens": after[1] - before[1],
             "cache_read_tokens": after[2] - before[2]}
    return ChatResponse(
        conversation_id=cid,
        message=text,
        stop_reason=msg.get("stop_reason"),
        usage=UsageOut(**delta, cost_usd=round(_cost(delta), 6)),
        latency_ms=int((time.perf_counter() - started) * 1000),
    )


@api.post("/chat/stream", responses={200: {"content": {"text/event-stream": {}}}})
async def chat_stream(
    body: ChatRequest, user: User, llm: LLM, store: Store, request: Request
) -> StreamingResponse:
    """Token-by-token chat over Server-Sent Events."""
    cid = body.conversation_id or store.new_id()
    history = store.get(cid)
    messages = [*history, {"role": "user", "content": body.message}]

    # Do everything that can fail BEFORE returning the StreamingResponse —
    # once the first byte is out, the status code is locked at 200.
    n = await llm.count_tokens(messages, system=body.system)
    if n > settings.max_input_tokens:
        raise HTTPException(413, f"Conversation too long ({n} tokens)")

    async def events() -> AsyncIterator[str]:
        pieces: list[str] = []
        final: dict[str, Any] | None = None
        try:
            yield _sse({"conversation_id": cid, "model": settings.model}, "start")

            async for chunk in llm.stream(
                messages, system=body.system, max_tokens=body.max_tokens,
                effort=body.effort, thinking=body.thinking,
                metadata={"user_id": user},
            ):
                # Stop generating the moment the client goes away. Without
                # this you keep paying for tokens nobody will ever see.
                if await request.is_disconnected():
                    log.info("client disconnected; aborting generation for %s", cid)
                    return

                if chunk.kind == "text":
                    pieces.append(chunk.text)
                    yield _sse({"text": chunk.text}, "token")
                elif chunk.kind == "thinking":
                    yield _sse({"text": chunk.text}, "thinking")
                elif chunk.kind == "tool_start":
                    yield _sse({"name": chunk.data.get("name")}, "tool")
                elif chunk.kind == "done":
                    final = chunk.data

            if final is not None:
                store.append(cid, {"role": "user", "content": body.message},
                             {"role": "assistant", "content": final["content"]})
                usage = final.get("usage", {})
                yield _sse({
                    "conversation_id": cid,
                    "stop_reason": final.get("stop_reason"),
                    "usage": {"input_tokens": usage.get("input_tokens", 0),
                              "output_tokens": usage.get("output_tokens", 0),
                              "cost_usd": round(_cost(usage), 6)},
                }, "done")

        except LLMError as e:
            # The HTTP status is already 200. The ONLY honest option is an
            # in-band error event; the client must handle it.
            log.error("stream failed for %s: %s", cid, e)
            yield _sse({"code": "upstream_error", "message": str(e)[:200]}, "error")
        except asyncio.CancelledError:
            log.info("stream cancelled for %s", cid)
            raise
        finally:
            log.info("stream closed for %s after %d chars", cid, sum(map(len, pieces)))

    return StreamingResponse(
        events(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache, no-transform",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",          # nginx: do not buffer this
        },
    )


@api.post("/summarize", response_model=Summary)
async def summarize(body: SummaryRequest, user: User, llm: LLM) -> Summary:
    """Structured output: the response is guaranteed to match `Summary`."""
    return await llm.structured(
        f"Summarise the following text.\n\n<text>\n{body.text}\n</text>",
        Summary,
        max_tokens=1024,
        effort="low",
    )


@api.get("/conversations/{cid}")
async def get_conversation(cid: str, user: User, store: Store) -> dict[str, Any]:
    turns = store.get(cid)
    if not turns:
        raise HTTPException(404, "Conversation not found")
    return {"conversation_id": cid, "turns": len(turns), "messages": turns}


app.include_router(api)


# ---------------------------------------------------------------------------
# Ops
# ---------------------------------------------------------------------------


@app.get("/healthz", tags=["ops"], include_in_schema=False)
async def healthz() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/readyz", tags=["ops"], include_in_schema=False)
async def readyz(llm: LLM) -> dict[str, Any]:
    try:
        async with asyncio.timeout(5):
            await llm.count_tokens([{"role": "user", "content": "ping"}])
    except (LLMError, TimeoutError) as e:
        return JSONResponse({"status": "degraded", "reason": type(e).__name__},
                            status_code=503)
    return {"status": "ok"}


@app.get("/metrics", tags=["ops"])
async def metrics(request: Request, llm: LLM) -> dict[str, Any]:
    return {
        "uptime_s": round(time.time() - request.state.started_at, 1),
        "llm": llm.usage.snapshot(settings.model),
    }


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def _sse(data: Any, event: str | None = None) -> str:
    lines = [f"event: {event}"] if event else []
    payload = data if isinstance(data, str) else json.dumps(data, ensure_ascii=False)
    lines += [f"data: {line}" for line in payload.split("\n")]
    return "\n".join(lines) + "\n\n"


_PRICE = {"in": 4.00, "out": 20.00, "cache_read": 0.20}


def _cost(usage: dict[str, int]) -> float:
    return (usage.get("input_tokens", 0) * _PRICE["in"]
            + usage.get("output_tokens", 0) * _PRICE["out"]
            + usage.get("cache_read_tokens", usage.get("cache_read_input_tokens", 0))
            * _PRICE["cache_read"]) / 1_000_000


AUDIT: list[dict[str, Any]] = []


async def persist_turn(cid: str, user: str, prompt: str, reply: str,
                       usage: dict[str, int]) -> None:
    """Background task: runs AFTER the response is sent.

    Note what is NOT passed in: a DB session or an open client. Those are torn
    down with the request. Pass primitives and open what you need here.
    """
    try:
        await asyncio.sleep(0)                   # stand-in for a real DB write
        AUDIT.append({
            "at": datetime.now(timezone.utc).isoformat(),
            "conversation_id": cid, "user": user,
            "prompt_chars": len(prompt), "reply_chars": len(reply),
            "usage": usage, "cost_usd": round(_cost(usage), 6),
        })
    except Exception:
        # A background task has nobody to report to. Log, or it is silent.
        log.exception("failed to persist turn for %s", cid)


# ---------------------------------------------------------------------------
# A browser client so you can actually watch it stream
# ---------------------------------------------------------------------------


@app.get("/", response_class=HTMLResponse, include_in_schema=False)
async def index() -> str:
    return """<!doctype html><meta charset="utf-8"><title>Chat</title>
<style>
 body{font:16px/1.5 system-ui;margin:0;display:flex;flex-direction:column;height:100vh}
 header{padding:.75rem 1rem;border-bottom:1px solid #e4e4e7;font-weight:600}
 #log{flex:1;overflow:auto;padding:1rem;max-width:46rem;width:100%;margin:0 auto}
 .msg{margin:0 0 1rem;white-space:pre-wrap}
 .user{font-weight:600}
 .meta{color:#71717a;font-size:.8rem}
 form{display:flex;gap:.5rem;padding:1rem;border-top:1px solid #e4e4e7;
      max-width:46rem;width:100%;margin:0 auto;box-sizing:border-box}
 input{flex:1;padding:.6rem;border:1px solid #d4d4d8;border-radius:.4rem;font:inherit}
 button{padding:.6rem 1rem;border:0;border-radius:.4rem;background:#18181b;color:#fff;font:inherit}
</style>
<header>Streaming chat — FastAPI + raw httpx</header>
<div id="log"></div>
<form onsubmit="send(event)">
  <input id="q" placeholder="Ask something..." autocomplete="off" autofocus>
  <button>Send</button>
</form>
<script>
let conversationId = null;
const log = document.getElementById('log');

function add(cls, text) {
  const el = document.createElement('div');
  el.className = 'msg ' + cls; el.textContent = text;
  log.appendChild(el); log.scrollTop = log.scrollHeight; return el;
}

async function send(e) {
  e.preventDefault();
  const input = document.getElementById('q');
  const text = input.value.trim(); if (!text) return;
  input.value = '';
  add('user', text);
  const out = add('assistant', '');

  // EventSource only does GET, so POST + fetch + manual SSE parsing.
  const res = await fetch('/v1/chat/stream', {
    method: 'POST',
    headers: {'Content-Type': 'application/json', 'X-API-Key': 'demo-key'},
    body: JSON.stringify({message: text, conversation_id: conversationId}),
  });
  if (!res.ok) { out.textContent = '[error ' + res.status + '] ' + await res.text(); return; }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  while (true) {
    const {done, value} = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, {stream: true});
    const frames = buffer.split('\\n\\n');
    buffer = frames.pop();                       // keep the incomplete tail
    for (const frame of frames) {
      let event = 'message', data = [];
      for (const line of frame.split('\\n')) {
        if (line.startsWith(':')) continue;      // keepalive comment
        if (line.startsWith('event:')) event = line.slice(6).trim();
        else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''));
      }
      if (!data.length) continue;
      const payload = JSON.parse(data.join('\\n'));
      if (event === 'start') conversationId = payload.conversation_id;
      else if (event === 'token') out.textContent += payload.text;
      else if (event === 'tool') add('meta', '[calling ' + payload.name + ']');
      else if (event === 'error') add('meta', '[error] ' + payload.message);
      else if (event === 'done')
        add('meta', `${payload.usage.output_tokens} output tokens · $${payload.usage.cost_usd}`);
    }
  }
}
</script>"""


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="127.0.0.1", port=8000, log_config=None)
