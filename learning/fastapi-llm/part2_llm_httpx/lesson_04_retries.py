"""
PART 2, LESSON 4 — RETRIES, BACKOFF, TIMEOUTS, IDEMPOTENCY
==========================================================

Run:  python part2_llm_httpx/lesson_04_retries.py

WITHOUT AN SDK, THIS IS YOUR JOB. Get it wrong in one of two ways:
  * too little  -> a 2-second 529 blip becomes a user-facing 500
  * too much    -> a retry storm that turns a brownout into an outage

THE DECISION TABLE
------------------
  status / error              retry?   why
  ---------------------------------------------------------------------
  200                         no
  400 invalid_request_error   NEVER    your body is wrong; retrying is a loop
  401 authentication_error    NEVER    the key is wrong
  402 billing_error           NEVER    needs a human
  403 permission_error        NEVER
  404 not_found_error         NEVER    bad model id or endpoint
  409 conflict_error          NEVER
  413 request_too_large       NEVER    shrink the request instead
  429 rate_limit_error        YES      honour `retry-after` exactly
      ...but error_code == "enforced_spend_limit_reached" -> NEVER
  500 api_error               YES
  504 timeout_error           YES
  529 overloaded_error        YES      back off harder than for a 429
  connect error / timeout     YES      nothing was processed
  read timeout mid-stream     CAREFUL  work may already be billed
  in-stream `error` event     NO auto  HTTP was 200; decide per case

BACKOFF
-------
    delay = min(cap, base * 2**attempt) * random_jitter
Full jitter (`random.uniform(0, delay)`) is what spreads a thundering herd.
Fixed delays synchronise every client onto the same retry instant.

`retry-after` ALWAYS WINS over your computed delay.
"""

from __future__ import annotations

import asyncio
import json
import os
import random
import sys
import time
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from email.utils import parsedate_to_datetime
from typing import Any, TypeVar

import httpx

sys.path.insert(0, os.path.dirname(__file__))
from _mock_api import MockApi, mock_transport  # noqa: E402

T = TypeVar("T")

RETRYABLE_STATUS = {408, 409, 429, 500, 502, 503, 504, 529}
NEVER_RETRY_STATUS = {400, 401, 402, 403, 404, 413, 422}
RETRYABLE_EXCEPTIONS = (
    httpx.ConnectError,
    httpx.ConnectTimeout,
    httpx.ReadTimeout,
    httpx.WriteTimeout,
    httpx.RemoteProtocolError,
    httpx.ReadError,
)


# ---------------------------------------------------------------------------
# 1. Reading `retry-after` (it has two legal formats)
# ---------------------------------------------------------------------------


def parse_retry_after(response: httpx.Response) -> float | None:
    raw = response.headers.get("retry-after")
    if not raw:
        return None
    raw = raw.strip()
    if raw.isdigit():                        # delta-seconds: "30"
        return float(raw)
    try:                                     # HTTP-date: "Wed, 21 Oct 2026 07:28:00 GMT"
        when = parsedate_to_datetime(raw)
        return max(0.0, when.timestamp() - time.time())
    except (TypeError, ValueError):
        return None


def rate_limit_reset_delay(response: httpx.Response) -> float | None:
    """Anthropic also sends RFC3339 `-reset` headers per limit bucket."""
    from datetime import datetime

    best: float | None = None
    for key in ("anthropic-ratelimit-requests-reset",
                "anthropic-ratelimit-input-tokens-reset",
                "anthropic-ratelimit-output-tokens-reset"):
        raw = response.headers.get(key)
        if not raw:
            continue
        try:
            when = datetime.fromisoformat(raw.replace("Z", "+00:00"))
        except ValueError:
            continue
        delay = max(0.0, when.timestamp() - time.time())
        best = delay if best is None else min(best, delay)
    return best


# ---------------------------------------------------------------------------
# 2. The retry policy
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class RetryPolicy:
    max_attempts: int = 4            # 1 try + 3 retries
    base_delay: float = 0.5
    max_delay: float = 30.0
    total_budget_s: float = 120.0    # hard wall-clock ceiling across attempts
    jitter: str = "full"             # "full" | "equal" | "none"
    overload_multiplier: float = 2.0  # back off harder on 529

    def backoff(self, attempt: int, *, overloaded: bool = False) -> float:
        raw = min(self.max_delay, self.base_delay * (2 ** attempt))
        if overloaded:
            raw = min(self.max_delay, raw * self.overload_multiplier)
        if self.jitter == "full":
            return random.uniform(0, raw)              # best herd-breaker
        if self.jitter == "equal":
            return raw / 2 + random.uniform(0, raw / 2)
        return raw


class NonRetryableError(Exception):
    def __init__(self, status: int, payload: dict[str, Any], request_id: str | None) -> None:
        self.status, self.payload, self.request_id = status, payload, request_id
        err = payload.get("error", {})
        super().__init__(f"{status} {err.get('type')}: {err.get('message')} "
                         f"(request-id={request_id})")


class RetriesExhausted(Exception):
    pass


# ---------------------------------------------------------------------------
# 3. The retry loop
# ---------------------------------------------------------------------------


async def post_with_retry(
    client: httpx.AsyncClient,
    url: str,
    body: dict[str, Any],
    *,
    policy: RetryPolicy = RetryPolicy(),
    extra_headers: dict[str, str] | None = None,
    on_retry: Callable[[int, float, str], None] | None = None,
) -> httpx.Response:
    deadline = time.monotonic() + policy.total_budget_s
    last_detail = "no attempt made"

    for attempt in range(policy.max_attempts):
        if time.monotonic() >= deadline:
            raise RetriesExhausted(f"budget exhausted after {attempt} attempts: {last_detail}")

        try:
            response = await client.post(url, json=body, headers=extra_headers)
        except RETRYABLE_EXCEPTIONS as exc:
            last_detail = f"{type(exc).__name__}: {exc}"
            delay = policy.backoff(attempt)
        else:
            if response.status_code < 400:
                return response

            payload = _safe_json(response)
            request_id = response.headers.get("request-id")
            code = (payload.get("error", {}).get("details") or {}).get("error_code")

            # A 429 for a SPEND CAP is not a rate limit — it will not clear.
            if code == "enforced_spend_limit_reached":
                raise NonRetryableError(response.status_code, payload, request_id)

            if response.status_code in NEVER_RETRY_STATUS or \
                    response.status_code not in RETRYABLE_STATUS:
                raise NonRetryableError(response.status_code, payload, request_id)

            server_hint = parse_retry_after(response)
            if server_hint is None and response.status_code == 429:
                server_hint = rate_limit_reset_delay(response)
            delay = server_hint if server_hint is not None else policy.backoff(
                attempt, overloaded=response.status_code == 529)
            last_detail = (f"HTTP {response.status_code} "
                           f"{payload.get('error', {}).get('type')} (request-id={request_id})")

        if attempt == policy.max_attempts - 1:
            break
        delay = min(delay, max(0.0, deadline - time.monotonic()))
        if on_retry:
            on_retry(attempt + 1, delay, last_detail)
        await asyncio.sleep(delay)

    raise RetriesExhausted(f"{policy.max_attempts} attempts failed; last: {last_detail}")


def _safe_json(response: httpx.Response) -> dict[str, Any]:
    try:
        return response.json()
    except (json.JSONDecodeError, ValueError):
        return {"error": {"type": "unknown", "message": response.text[:500]}}


# ---------------------------------------------------------------------------
# 4. Idempotency
# ---------------------------------------------------------------------------
# A retry after a TIMEOUT is dangerous: the server may have completed the work
# and you will be billed twice (and may double-send an email, charge a card,
# or insert a duplicate row).
#
# For the Messages API itself, a duplicate call costs money but is otherwise
# harmless. For YOUR OWN endpoints that wrap it, take an Idempotency-Key from
# the client and cache the result.

_IDEMPOTENCY_CACHE: dict[str, dict[str, Any]] = {}


async def idempotent_call(
    client: httpx.AsyncClient, key: str, body: dict[str, Any]
) -> dict[str, Any]:
    if key in _IDEMPOTENCY_CACHE:
        return _IDEMPOTENCY_CACHE[key]            # use Redis with a TTL in prod
    r = await post_with_retry(client, "/v1/messages", body)
    result = r.json()
    _IDEMPOTENCY_CACHE[key] = result
    return result


# ---------------------------------------------------------------------------
# 5. Circuit breaker — stop hammering a dead upstream
# ---------------------------------------------------------------------------
# Retries help with a blip. They make a sustained outage worse. A breaker
# fails fast after N consecutive failures and probes occasionally.


class CircuitBreaker:
    def __init__(self, threshold: int = 5, recovery_s: float = 30.0) -> None:
        self.threshold, self.recovery_s = threshold, recovery_s
        self.failures = 0
        self.opened_at: float | None = None

    @property
    def state(self) -> str:
        if self.opened_at is None:
            return "closed"
        return "half-open" if time.monotonic() - self.opened_at >= self.recovery_s else "open"

    async def call(self, fn: Callable[[], Awaitable[T]]) -> T:
        if self.state == "open":
            raise RuntimeError("circuit open: upstream is down, failing fast")
        try:
            result = await fn()
        except Exception:
            self.failures += 1
            if self.failures >= self.threshold:
                self.opened_at = time.monotonic()
            raise
        self.failures, self.opened_at = 0, None      # success closes it
        return result


# ---------------------------------------------------------------------------
# 6. Streaming + retries
# ---------------------------------------------------------------------------
# Rule: retry the stream only if ZERO bytes of content were emitted. Once a
# token is out, a retry means paying twice and the user seeing a restart.


async def stream_with_retry(
    client: httpx.AsyncClient, body: dict[str, Any], policy: RetryPolicy = RetryPolicy()
):
    for attempt in range(policy.max_attempts):
        emitted = False
        try:
            async with client.stream("POST", "/v1/messages",
                                     json={**body, "stream": True}) as r:
                if r.status_code >= 400:
                    await r.aread()
                    status = r.status_code
                    if status in NEVER_RETRY_STATUS or status not in RETRYABLE_STATUS:
                        raise NonRetryableError(status, _safe_json(r),
                                                r.headers.get("request-id"))
                    hint = parse_retry_after(r)
                    await asyncio.sleep(hint if hint is not None else policy.backoff(attempt))
                    continue
                async for line in r.aiter_lines():
                    emitted = True
                    yield line
                return
        except RETRYABLE_EXCEPTIONS:
            if emitted:
                raise          # partial output already delivered — do not restart
            if attempt == policy.max_attempts - 1:
                raise
            await asyncio.sleep(policy.backoff(attempt))


# ---------------------------------------------------------------------------
# 7. Demo
# ---------------------------------------------------------------------------


def client_for(api: MockApi) -> httpx.AsyncClient:
    return httpx.AsyncClient(
        base_url="https://api.anthropic.com",
        headers={"content-type": "application/json", "anthropic-version": "2026-10-21",
                 "x-api-key": "mock-key"},
        transport=mock_transport(api),
        timeout=httpx.Timeout(10.0),
    )


BODY = {"model": "claude-opus-5-5", "max_tokens": 256,
        "messages": [{"role": "user", "content": "hi"}]}


async def main() -> None:
    log = lambda n, d, why: print(f"    retry #{n} in {d:.2f}s — {why}")  # noqa: E731

    print("--- backoff curves (base=0.5, cap=30) ---")
    for jitter in ("none", "equal", "full"):
        pol = RetryPolicy(jitter=jitter)
        print(f"  {jitter:<6}", [f"{pol.backoff(i):.2f}" for i in range(6)])

    print("\n--- 429 twice, then success (retry-after honoured) ---")
    api = MockApi(); api.fail_times = 2; api.fail_status = 429
    async with client_for(api) as c:
        t0 = time.perf_counter()
        r = await post_with_retry(c, "/v1/messages", BODY, on_retry=log,
                                  policy=RetryPolicy(base_delay=0.05))
        print(f"  ok after {api.calls} calls in {time.perf_counter() - t0:.2f}s")

    print("\n--- 529 overloaded, exponential backoff ---")
    api = MockApi(); api.fail_times = 2; api.fail_status = 529
    async with client_for(api) as c:
        r = await post_with_retry(c, "/v1/messages", BODY, on_retry=log,
                                  policy=RetryPolicy(base_delay=0.05))
        print(f"  ok after {api.calls} calls")

    print("\n--- 400: never retried ---")
    api = MockApi()
    async with client_for(api) as c:
        try:
            await post_with_retry(c, "/v1/messages", {**BODY, "temperature": 0.5})
        except NonRetryableError as e:
            print(f"  raised immediately after {api.calls} call: {e}")

    print("\n--- retries exhausted ---")
    api = MockApi(); api.fail_times = 99; api.fail_status = 529
    async with client_for(api) as c:
        try:
            await post_with_retry(c, "/v1/messages", BODY,
                                  policy=RetryPolicy(max_attempts=3, base_delay=0.01))
        except RetriesExhausted as e:
            print(f"  {e}  (made {api.calls} calls)")

    print("\n--- circuit breaker ---")
    api = MockApi(); api.fail_times = 99; api.fail_status = 500
    breaker = CircuitBreaker(threshold=2, recovery_s=0.2)
    async with client_for(api) as c:
        for i in range(4):
            try:
                await breaker.call(lambda: post_with_retry(
                    c, "/v1/messages", BODY, policy=RetryPolicy(max_attempts=1)))
            except Exception as e:
                print(f"  call {i + 1}: {breaker.state:<9} {type(e).__name__}")
        print(f"  upstream calls made: {api.calls} (the breaker stopped the rest)")
        await asyncio.sleep(0.25)
        print(f"  after recovery window: {breaker.state}")

    print("\n--- idempotency ---")
    api = MockApi()
    async with client_for(api) as c:
        a = await idempotent_call(c, "key-1", BODY)
        b = await idempotent_call(c, "key-1", BODY)
        print(f"  same id: {a['id'] == b['id']}, upstream calls: {api.calls}")


if __name__ == "__main__":
    asyncio.run(main())
