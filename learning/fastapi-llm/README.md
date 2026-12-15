# FastAPI + LLM APIs with raw httpx — a complete, runnable course

Every file here runs. Every example was executed and verified before it was written down.
**You do not need an API key** — Part 2 and Part 3 ship with a faithful fake of the
Claude Messages API (same JSON shapes, same SSE events, same error bodies, same
rate-limit headers), so you can run everything offline for free.

---

## Setup

```bash
cd learning/fastapi-llm
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
```

Run any lesson:

```bash
.venv/bin/python part2_llm_httpx/lesson_02_first_call.py
```

Run any FastAPI lesson as a live server:

```bash
.venv/bin/uvicorn part1_fastapi.lesson_07_streaming_sse:app --reload
```

Run every test:

```bash
.venv/bin/python -m pytest -q
```

Run **everything** — every lesson, every app, every test — and check it is all green:

```bash
./verify.sh
```

Run the full app (streaming chat UI at <http://127.0.0.1:8000>):

```bash
.venv/bin/uvicorn part3_integration.app:app --reload
```

To point Part 2 and Part 3 at the real API instead of the fake one:

```bash
export ANTHROPIC_API_KEY=sk-ant-...        # or run: ant auth login
export APP_USE_MOCK=false                  # Part 3 only
.venv/bin/python part2_llm_httpx/lesson_02_first_call.py --live
```

---

## The learning path

Do them in order. Each lesson is a single file: a long docstring explaining the
concept, then heavily commented code that demonstrates it, then a `main()` you can run.

### Part 1 — FastAPI

| # | File | What you learn |
|---|------|----------------|
| 1 | `part1_fastapi/lesson_01_routing.py` | Path operations, path/query params, converters, enums, route order, `APIRouter`, prefixes, nesting, versioning, OpenAPI metadata, mounting sub-apps |
| 2 | `part1_fastapi/lesson_02_pydantic.py` | Pydantic v2 end to end: `Field` constraints, validators, `model_validator`, computed fields, aliases, serialisation control, the In/Out model split, `TypeAdapter`, strict mode, JSON Schema |
| 3 | `part1_fastapi/lesson_03_request_response.py` | Request bodies, nesting/`embed`, headers, cookies, forms, file uploads, `response_model` and its filters, every response class, `jsonable_encoder`, documenting extra responses |
| 4 | `part1_fastapi/lesson_04_dependencies.py` | DI from first principles: `Annotated` aliases, sub-dependencies, `yield` teardown, class and parameterised dependencies, router/app-level guards, per-request caching, shared singletons, security schemes, test overrides |
| 5 | `part1_fastapi/lesson_05_errors_middleware.py` | `HTTPException`, domain exceptions and handlers, reshaping the 422 body, `ResponseValidationError`, the catch-all, function and class middleware, CORS/GZip/TrustedHost, middleware vs dependency |
| 6 | `part1_fastapi/lesson_06_background_lifespan.py` | `pydantic-settings`, `lifespan`, `app.state`, `BackgroundTasks` (and what it is *not*), the DB-session and threadpool traps, long-running `asyncio` tasks |
| 7 | `part1_fastapi/lesson_07_streaming_sse.py` | `StreamingResponse`, streaming large exports, the **SSE wire format**, disconnect detection, keepalives, in-stream errors, `Last-Event-ID` resume, NDJSON, the proxy/CDN deployment checklist |
| 8 | `part1_fastapi/lesson_08_websockets.py` | The WebSocket lifecycle, JSON/bytes, DI and auth on sockets, a broadcast hub, and **streaming with mid-generation interruption** |
| 9 | `part1_fastapi/lesson_09_async_blocking.py` | `async def` vs `def`, a live benchmark proving the cost of blocking the event loop, threadpool vs process pool, `gather`/`TaskGroup`, timeouts, cancellation, semaphores |
| 10 | `part1_fastapi/lesson_10_security.py` | Password hashing, API keys, Basic, JWT minting/verification, OAuth2 password flow, scopes via `Security`, refresh tokens, cookies + CSRF, a rate limiter, a checklist |
| 11 | `part1_fastapi/lesson_11_testing.py` | `TestClient`, async `ASGITransport`, fixtures, `dependency_overrides`, testing streams, parametrisation, the five mistakes people make. **This file is a passing pytest suite.** |
| 12 | `part1_fastapi/lesson_12_structure_openapi.py` | Project layout that scales, request-id logging, generic pagination (offset + cursor), health/readiness, customising the OpenAPI document, versioning, and how to actually run it in production |

### Part 2 — Calling an LLM API directly with httpx

| # | File | What you learn |
|---|------|----------------|
| — | `part2_llm_httpx/_mock_api.py` | The bundled fake Messages API. Read it once; it is also the testing technique. |
| 1 | `lesson_01_httpx_basics.py` | Client reuse (with a measured 10× handshake saving), the four timeouts, pool limits, the exception tree, streaming, event hooks, custom auth |
| 2 | `lesson_02_first_call.py` | The one endpoint, required headers, the full request body field by field, the response shape, `stop_reason` handling, multi-turn conversations, cost accounting |
| 3 | `lesson_03_streaming.py` | A **correct** SSE parser, the complete event sequence, a full stream accumulator (what `get_final_message()` does), reassembling streamed tool inputs, aborting, in-stream errors |
| 4 | `lesson_04_retries.py` | The retry decision table, exponential backoff with full jitter, `retry-after`, total budgets, idempotency, a circuit breaker, and why retrying a *started* stream is wrong |
| 5 | `lesson_05_rate_limits.py` | Reading the rate-limit headers, concurrency caps, token buckets, a token-aware (ITPM/OTPM) limiter, adaptive AIMD throttling, worker pools |
| 6 | `lesson_06_tokens.py` | Why not `tiktoken`, the `count_tokens` endpoint, budgets, trimming and summarising history, chunking, usage tracking and cache hit rate |
| 7 | `lesson_07_structured_output.py` | `output_config.format` (constrained decoding), strict tools, the parse-and-repair loop, schema design rules that measurably change accuracy |
| 8 | `lesson_08_tool_loop.py` | The agent loop in five lines, tool definitions from Pydantic, safe execution, errors as `tool_result`, budgets and caps, human-in-the-loop approval, tool-surface design |
| 9 | `lesson_09_caching_thinking.py` | Prompt caching as a prefix match, breakpoint placement, the silent invalidators, a CI-ready prefix-stability check, adaptive thinking and `effort` |
| 10 | `llm_client.py` | **Everything above, assembled into one production client.** Part 3 uses it unchanged. |
| 11 | `lesson_11_testing_mocks.py` | Testing LLM code with `httpx.MockTransport` — request bodies, parsing, retries, streaming, budgets. **22 passing tests.** |

### Part 3 — The two halves together

| File | What it is |
|------|------------|
| `part3_integration/app.py` | A complete service: lifespan-managed client, auth, rate limiting, context-window guard, non-streaming chat, **SSE streaming chat with disconnect handling**, structured summarisation, upstream-error mapping, background persistence, health/metrics, and a working browser chat UI |
| `part3_integration/test_app.py` | **30 passing tests** over the whole app, with zero network calls |

---

## Reference

- `docs/CHEATSHEET.md` — every API surface on one page, for when you know the concept and want the syntax
- `docs/GOTCHAS.md` — the mistakes, ranked by how much time they cost

---

## The eight things that actually matter

If you take nothing else from this course:

1. **One `AsyncClient` per process**, built in `lifespan`, handed out by a dependency.
   Per-request clients throw away connection pooling — measured at 331 ms vs 33 ms.
2. **Set your timeouts.** httpx defaults to 5 s on everything, and an LLM call is not a 5 s call.
   On a stream, `read` is the gap *between chunks*, not the total.
3. **Never block the event loop.** `time.sleep(0.1)` in an `async def` turned
   10 concurrent requests from 0.10 s into 1.01 s in lesson 9's benchmark.
4. **Cap concurrency with a semaphore** before you reach for retries. Retries
   are the safety net; the cap is the plan.
5. **Retry only what is retryable** — 429/5xx/timeouts, with jittered backoff
   and `retry-after` honoured. Retrying a 400 is an infinite loop with a bill.
6. **Check `stop_reason` before you read `content`**, and filter content blocks
   by type — `content[0]` is not always the text.
7. **Once a stream's first byte is sent, the status code is locked at 200.**
   Do everything that can fail *before* returning the `StreamingResponse`.
8. **Separate your input and output models.** `response_model` is the one thing
   standing between you and shipping a password hash to a client.
