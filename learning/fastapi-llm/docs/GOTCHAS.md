# Gotchas, ranked by how much time they cost

Each one is demonstrated in a lesson. The file is named so you can go and see it fail.

---

## Tier 1 — these take down production

### 1. Blocking the event loop inside `async def`
`time.sleep`, `requests.get`, `psycopg2`, `open().read()` of a big file, a CPU loop.
It freezes **every** concurrent request in the process, not just yours.

Measured in `lesson_09_async_blocking.py`: 10 concurrent requests took **0.104 s**
with `await asyncio.sleep(0.1)` and **1.012 s** with `time.sleep(0.1)`.

Fix: `await` an async library, or drop `async` so FastAPI uses the threadpool, or
`await run_in_threadpool(blocking_fn, ...)`.

### 2. A new `httpx.AsyncClient` per request
A fresh TCP + TLS handshake on every call, and no connection limit at all.
Measured in `lesson_01_httpx_basics.py`: **331 ms** first call, **33 ms** pooled.

Fix: one client built in `lifespan`, handed out by a dependency.

### 3. No concurrency cap in front of the LLM call
1000 inbound requests become 1000 concurrent upstream calls, you get 429'd,
your retries make it worse, and the outage becomes self-sustaining.

Fix: `asyncio.Semaphore` first, retries second. `lesson_05_rate_limits.py`.

### 4. Retrying things that will never succeed
A retry loop on a 400 is an infinite loop with a bill attached. A 429 whose
`error_code` is `enforced_spend_limit_reached` will not clear by waiting either.

Fix: the decision table at the top of `lesson_04_retries.py`.

### 5. Default httpx timeouts
httpx defaults to **5 s on everything**. An LLM call is not a 5 s call, so the
API looks broken when it is fine. And `timeout=None` means a hung upstream
holds your connection forever.

Fix: `httpx.Timeout(connect=5, read=120, write=30, pool=10)`. On a stream,
`read` is the gap *between chunks*, not the total.

---

## Tier 2 — silent data and correctness bugs

### 6. Reading `content[0].text`
With thinking enabled, index 0 is a `thinking` block. With tools, it may be a
`tool_use` block. Your "the model returned nothing" bug is this.

Fix: `"".join(b["text"] for b in content if b["type"] == "text")`.

### 7. Not checking `stop_reason` before using the content
`max_tokens` means you are holding a truncated answer — and truncated JSON.
`refusal` means there is no answer at all. Both look like success (HTTP 200).

### 8. Appending only the text to the conversation
```python
messages.append({"role": "assistant", "content": text})          # WRONG
messages.append({"role": "assistant", "content": msg["content"]}) # right
```
The first form drops `tool_use` and `thinking` blocks. The next request is then
invalid, or silently loses reasoning. `lesson_08_tool_loop.py`.

### 9. `json.loads` on a `partial_json` fragment
Streamed tool inputs arrive in pieces (`{"loca`, `tion": "Pa`, `ris"}`).
Concatenate across `content_block_delta`, parse once at `content_block_stop`.

### 10. Splitting parallel tool results across messages
All `tool_result` blocks for one assistant turn go in **one** user message.
Splitting them teaches the model to stop making parallel calls.

### 11. A schema "hardener" that walks `properties` as if it were a schema
`properties` is a *map* of field names to schemas. Recursing into it and popping
`"title"` deletes a field genuinely named `title` — and the model then never
returns it. This bug was written, hit, and fixed in this very course; the
regression test is `test_structured_schema_is_sent_and_title_survives`.

### 12. One Pydantic model for both request and response
Eventually you return the ORM object with the password hash on it.

Fix: `UserCreate` / `UserInDB` / `UserPublic`, and `response_model` on every route.

### 13. Passing a live resource into a `BackgroundTasks` task
The DB session from a `yield` dependency is **already closed** when the task runs.
Pass primitives; open what you need inside the task.

### 14. Silent background-task failures
A background task has nobody to report to. If you do not `try/except/log`, the
failure is invisible forever.

---

## Tier 3 — these waste a morning

### 15. Expecting a non-200 after a stream has started
The status line is sent with the first byte. You cannot turn a started
`StreamingResponse` into a 500.

Fix: authenticate, validate and make the first upstream call **before**
returning the `StreamingResponse`. Then an in-band `event: error`.

### 16. Route order
```python
@app.get("/orders/{order_id}")   # declared first -> swallows /orders/summary
@app.get("/orders/summary")
```

### 17. `TestClient(app)` without `with`
Lifespan never runs, so `app.state.x` is missing and the error is confusing.

### 18. A proxy buffering your stream
nginx buffers by default, and so do several CDNs. Your stream arrives all at once
at the end. Fix: `proxy_buffering off;` or the `X-Accel-Buffering: no` header,
plus `Cache-Control: no-cache, no-transform`.

### 19. `GZipMiddleware` on a streaming route
It buffers to reach `minimum_size`, which is exactly what you were avoiding.

### 20. A cache hit rate of zero
Something in the prefix changes every request. The usual culprits:
`datetime.now()` in the system prompt, a request/trace id in the prefix,
`json.dumps` without `sort_keys`, a tool list built from a set, or switching
model/`effort` mid-conversation. `lesson_09_caching_thinking.py` has a
fingerprint checker you can assert on in CI.

### 21. Using `tiktoken` to count Claude tokens
It is OpenAI's tokenizer. It undercounts by ~15–20% on prose and much more on
code — always in the dangerous direction.
Fix: `POST /v1/messages/count_tokens`, with the same model you will infer with.

### 22. Sending parameters the current API rejects
`temperature`, `top_p`, `top_k`, `budget_tokens`, a `{"role":"system"}` message,
or a trailing assistant "prefill" turn all return **400** on
`anthropic-version: 2026-10-21`. `tool_choice: {"type":"any"}` and
`{"type":"tool", ...}` are 400s too — use `auto` and name the tool in the prompt.

### 23. Forgetting that the API is stateless
You resend the whole history every turn, and you pay for all of it every turn.
Budget it, trim it, and cache the stable prefix.

### 24. In-memory state with multiple workers
Rate limiters, caches and WebSocket hubs live in **one** process. With
`--workers 4` your rate limit is effectively 4× what you set, and two chat users
on different workers cannot see each other. Use Redis.

### 25. Logging too much
Never log the API key, the `Authorization` header, full prompts, or full
request bodies. Log the `request-id`, token counts, latency and cost.

### 26. `httpx` INFO logs
httpx logs every outbound request at INFO. In a service that calls an LLM on
every request, that doubles your log volume.
Fix: `logging.getLogger("httpx").setLevel(logging.WARNING)`.

### 27. Resetting a `ContextVar` before you log
```python
finally:
    request_id_ctx.reset(token)     # if this runs before log.info(...)
log.info(...)                       # every line prints "-"
```
Log inside the `try`, reset in the `finally`. (Also a bug written and fixed here.)

### 28. Deprecated Starlette constants
`HTTP_422_UNPROCESSABLE_ENTITY` → `HTTP_422_UNPROCESSABLE_CONTENT`.
`HTTP_413_REQUEST_ENTITY_TOO_LARGE` → `HTTP_413_CONTENT_TOO_LARGE`.
`ORJSONResponse` is deprecated — with a return type or `response_model`,
FastAPI already serialises straight to JSON bytes, which is faster.

---

## The upstream-error mapping question

A 429 from your LLM provider is **not** your caller's fault. Mapping it straight
through to a 429 tells the caller to slow down when the real answer is "we are
out of capacity".

| Upstream | Return to your caller | Why |
|---|---|---|
| 429 rate limited | **503** + `Retry-After` | capacity, not caller abuse |
| 529 overloaded | **503** + `Retry-After` | same |
| 500 / stream error | **502** | upstream broke |
| timeout | **504** | upstream was slow |
| 400 bad request | **500** | *your* body was wrong |
| 401 / 403 | **500** | *your* key is misconfigured |
| 404 model | **500** | *your* model id is wrong |
| `stop_reason: refusal` | **422** | the content was declined |
| `stop_reason: max_tokens` | **502** | you got a truncated answer |

Implemented in `part3_integration/app.py`, tested in `test_app.py`.
