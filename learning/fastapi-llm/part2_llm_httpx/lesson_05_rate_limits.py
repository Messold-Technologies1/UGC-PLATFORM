"""
PART 2, LESSON 5 — RATE LIMITS AND CONCURRENCY CONTROL
======================================================

Run:  python part2_llm_httpx/lesson_05_rate_limits.py

You are limited on several axes AT ONCE, and any one of them can 429 you:

    requests per minute (RPM)
    input tokens per minute (ITPM)
    output tokens per minute (OTPM)
    concurrent requests (implicitly, via the above)
    a monthly spend cap (a 429 that does NOT clear — error_code
                         "enforced_spend_limit_reached")

Every response tells you where you stand:

    anthropic-ratelimit-requests-limit / -remaining / -reset
    anthropic-ratelimit-input-tokens-limit / -remaining / -reset
    anthropic-ratelimit-output-tokens-limit / -remaining / -reset
    retry-after                       (only on a 429)
    request-id                        (put this in every log line)

THE THREE LAYERS, IN ORDER OF VALUE
-----------------------------------
  1. CONCURRENCY CAP   — a semaphore. Stops the stampede at the source.
  2. CLIENT-SIDE LIMIT — a token bucket. Smooths bursts below your quota.
  3. RETRY ON 429      — the safety net, not the plan (lesson 4).

Reaching for (3) alone is how people end up permanently rate-limited.
"""

from __future__ import annotations

import asyncio
import os
import random
import sys
import time
from collections import deque
from dataclasses import dataclass, field
from typing import Any

import httpx

sys.path.insert(0, os.path.dirname(__file__))
from _mock_api import MockApi, mock_transport  # noqa: E402


# ---------------------------------------------------------------------------
# 1. Reading the headers
# ---------------------------------------------------------------------------


@dataclass
class RateLimitSnapshot:
    requests_remaining: int | None = None
    requests_limit: int | None = None
    input_tokens_remaining: int | None = None
    output_tokens_remaining: int | None = None
    reset_in_s: float | None = None
    request_id: str | None = None

    @classmethod
    def from_response(cls, r: httpx.Response) -> "RateLimitSnapshot":
        from datetime import datetime

        def as_int(key: str) -> int | None:
            v = r.headers.get(key)
            return int(v) if v and v.isdigit() else None

        reset = None
        raw = r.headers.get("anthropic-ratelimit-requests-reset")
        if raw:
            try:
                reset = max(0.0, datetime.fromisoformat(
                    raw.replace("Z", "+00:00")).timestamp() - time.time())
            except ValueError:
                pass

        return cls(
            requests_remaining=as_int("anthropic-ratelimit-requests-remaining"),
            requests_limit=as_int("anthropic-ratelimit-requests-limit"),
            input_tokens_remaining=as_int("anthropic-ratelimit-input-tokens-remaining"),
            output_tokens_remaining=as_int("anthropic-ratelimit-output-tokens-remaining"),
            reset_in_s=reset,
            request_id=r.headers.get("request-id"),
        )

    @property
    def pressure(self) -> float:
        """0.0 = plenty of headroom, 1.0 = at the limit."""
        if not self.requests_limit or self.requests_remaining is None:
            return 0.0
        return 1.0 - (self.requests_remaining / self.requests_limit)


# ---------------------------------------------------------------------------
# 2. LAYER 1 — a concurrency cap
# ---------------------------------------------------------------------------
# The single highest-value line of code in an LLM service. Without it, 1000
# inbound requests become 1000 concurrent upstream calls.


class ConcurrencyLimiter:
    def __init__(self, limit: int) -> None:
        self._sem = asyncio.Semaphore(limit)
        self.limit = limit
        self.in_flight = 0
        self.peak = 0
        self.waited_total = 0.0

    async def __aenter__(self) -> "ConcurrencyLimiter":
        t0 = time.perf_counter()
        await self._sem.acquire()
        self.waited_total += time.perf_counter() - t0
        self.in_flight += 1
        self.peak = max(self.peak, self.in_flight)
        return self

    async def __aexit__(self, *exc: Any) -> None:
        self.in_flight -= 1
        self._sem.release()


# ---------------------------------------------------------------------------
# 3. LAYER 2 — a token bucket (requests per minute)
# ---------------------------------------------------------------------------
# Refills continuously, so it allows a short burst then settles at the rate.


class TokenBucket:
    def __init__(self, rate_per_minute: float, burst: int | None = None) -> None:
        self.rate = rate_per_minute / 60.0          # tokens per second
        self.capacity = float(burst if burst is not None else max(1, rate_per_minute // 6))
        self.tokens = self.capacity
        self.updated = time.monotonic()
        self._lock = asyncio.Lock()

    async def acquire(self, cost: float = 1.0) -> float:
        """Block until `cost` tokens are available. Returns seconds waited."""
        waited = 0.0
        while True:
            async with self._lock:
                now = time.monotonic()
                self.tokens = min(self.capacity, self.tokens + (now - self.updated) * self.rate)
                self.updated = now
                if self.tokens >= cost:
                    self.tokens -= cost
                    return waited
                deficit = (cost - self.tokens) / self.rate
            await asyncio.sleep(min(deficit, 1.0))
            waited += min(deficit, 1.0)


# ---------------------------------------------------------------------------
# 4. A token-aware limiter (ITPM/OTPM, not just RPM)
# ---------------------------------------------------------------------------
# Token limits are what actually bite on long prompts. You must RESERVE an
# estimate before the call and RECONCILE with real usage after.


class TokenRateLimiter:
    """Sliding 60s window over input+output tokens."""

    def __init__(self, input_tpm: int, output_tpm: int) -> None:
        self.input_tpm, self.output_tpm = input_tpm, output_tpm
        self._events: deque[tuple[float, int, int]] = deque()   # (ts, in, out)
        self._lock = asyncio.Lock()

    def _prune(self, now: float) -> None:
        while self._events and now - self._events[0][0] > 60.0:
            self._events.popleft()

    async def reserve(self, est_input: int, est_output: int) -> float:
        waited = 0.0
        while True:
            async with self._lock:
                now = time.monotonic()
                self._prune(now)
                used_in = sum(e[1] for e in self._events)
                used_out = sum(e[2] for e in self._events)
                if used_in + est_input <= self.input_tpm and \
                        used_out + est_output <= self.output_tpm:
                    self._events.append((now, est_input, est_output))
                    return waited
                sleep_for = 60.0 - (now - self._events[0][0]) if self._events else 1.0
            await asyncio.sleep(min(max(sleep_for, 0.01), 5.0))
            waited += min(max(sleep_for, 0.01), 5.0)

    async def reconcile(self, est_input: int, est_output: int,
                        actual_input: int, actual_output: int) -> None:
        """Replace the estimate with the truth from usage."""
        async with self._lock:
            for i, (ts, ei, eo) in enumerate(self._events):
                if ei == est_input and eo == est_output:
                    self._events[i] = (ts, actual_input, actual_output)
                    return


# ---------------------------------------------------------------------------
# 5. LAYER 3 — adaptive throttling from the response headers
# ---------------------------------------------------------------------------
# AIMD: additive increase, multiplicative decrease. The same algorithm TCP
# uses for congestion control, and it works here for the same reason.


class AdaptiveLimiter:
    def __init__(self, start: int = 4, floor: int = 1, ceiling: int = 32) -> None:
        self.limit, self.floor, self.ceiling = float(start), floor, ceiling
        self._sem = asyncio.Semaphore(start)
        self._granted = start

    def observe(self, snapshot: RateLimitSnapshot | None, *, got_429: bool) -> None:
        if got_429:
            self.limit = max(self.floor, self.limit / 2)          # halve, fast
        elif snapshot and snapshot.pressure > 0.8:
            self.limit = max(self.floor, self.limit * 0.9)        # ease off
        else:
            self.limit = min(self.ceiling, self.limit + 0.5)      # creep up
        self._resize()

    def _resize(self) -> None:
        target = max(self.floor, int(self.limit))
        while self._granted < target:
            self._sem.release()
            self._granted += 1
        self._granted = min(self._granted, target)

    async def __aenter__(self):
        await self._sem.acquire()
        return self

    async def __aexit__(self, *exc: Any) -> None:
        self._sem.release()


# ---------------------------------------------------------------------------
# 6. Putting the layers together
# ---------------------------------------------------------------------------


@dataclass
class ThrottledClient:
    client: httpx.AsyncClient
    concurrency: ConcurrencyLimiter
    rpm: TokenBucket
    tokens: TokenRateLimiter
    stats: dict[str, Any] = field(default_factory=lambda: {"calls": 0, "429s": 0,
                                                           "wait_s": 0.0})

    async def send(self, body: dict[str, Any], est_input: int = 1000,
                   est_output: int = 500) -> dict[str, Any]:
        waited = await self.rpm.acquire()
        waited += await self.tokens.reserve(est_input, est_output)
        self.stats["wait_s"] += waited

        async with self.concurrency:
            r = await self.client.post("/v1/messages", json=body)
            self.stats["calls"] += 1
            snap = RateLimitSnapshot.from_response(r)
            if r.status_code == 429:
                self.stats["429s"] += 1
            r.raise_for_status()
            msg = r.json()
            await self.tokens.reconcile(est_input, est_output,
                                        msg["usage"]["input_tokens"],
                                        msg["usage"]["output_tokens"])
            msg["_rate"] = snap
            return msg


# ---------------------------------------------------------------------------
# 7. Batching work with bounded concurrency
# ---------------------------------------------------------------------------
# The right way to process 10k items: a worker pool, not gather() over 10k.


async def process_all(
    items: list[str], worker_count: int, handler: Any
) -> list[Any]:
    queue: asyncio.Queue[tuple[int, str]] = asyncio.Queue()
    for pair in enumerate(items):
        queue.put_nowait(pair)
    results: list[Any] = [None] * len(items)

    async def worker() -> None:
        while True:
            try:
                idx, item = queue.get_nowait()
            except asyncio.QueueEmpty:
                return
            try:
                results[idx] = await handler(item)
            except Exception as e:                   # never let one item kill the pool
                results[idx] = {"error": repr(e)}
            finally:
                queue.task_done()

    await asyncio.gather(*(worker() for _ in range(worker_count)))
    return results


# For large, latency-insensitive jobs there is a cheaper route entirely:
# the Message Batches API (POST /v1/messages/batches) runs asynchronously at
# 50% of the token price and has its own, much higher limits.


# ---------------------------------------------------------------------------
# 8. Demo
# ---------------------------------------------------------------------------


async def main() -> None:
    api = MockApi(latency=0.05)   # pretend each call takes 50ms
    client = httpx.AsyncClient(
        base_url="https://api.anthropic.com",
        headers={"content-type": "application/json", "anthropic-version": "2026-10-21",
                 "x-api-key": "mock-key"},
        transport=mock_transport(api), timeout=httpx.Timeout(10.0))

    body = {"model": "claude-opus-5-5", "max_tokens": 128,
            "messages": [{"role": "user", "content": "hi"}]}

    async with client:
        print("--- reading the headers ---")
        r = await client.post("/v1/messages", json=body)
        snap = RateLimitSnapshot.from_response(r)
        print(f"  requests {snap.requests_remaining}/{snap.requests_limit} "
              f"pressure={snap.pressure:.0%} reset_in={snap.reset_in_s:.0f}s "
              f"request_id={snap.request_id}")

        print("\n--- concurrency cap: 20 tasks, 4 slots ---")
        limiter = ConcurrencyLimiter(4)

        async def one(i: int) -> int:
            async with limiter:
                await asyncio.sleep(0.05)
                return i

        t0 = time.perf_counter()
        await asyncio.gather(*(one(i) for i in range(20)))
        print(f"  peak in-flight: {limiter.peak} (cap {limiter.limit}) "
              f"wall {time.perf_counter() - t0:.2f}s = 5 waves of 0.05s")

        print("\n--- token bucket: 120 rpm, burst 5 ---")
        bucket = TokenBucket(rate_per_minute=120, burst=5)
        t0 = time.perf_counter()
        for i in range(8):
            w = await bucket.acquire()
            print(f"  req {i + 1}: waited {w:.2f}s  (t+{time.perf_counter() - t0:.2f}s)")

        print("\n--- adaptive AIMD ---")
        ad = AdaptiveLimiter(start=8)
        for label, kwargs in [("healthy x3", {"got_429": False}),
                              ("429!", {"got_429": True}),
                              ("429!", {"got_429": True}),
                              ("healthy x3", {"got_429": False})]:
            for _ in range(3 if "x3" in label else 1):
                ad.observe(RateLimitSnapshot(requests_limit=100, requests_remaining=90),
                           **kwargs)
            print(f"  after {label:<12} concurrency -> {ad.limit:.1f}")

        print("\n--- layered client, 12 requests ---")
        throttled = ThrottledClient(
            client=client,
            concurrency=ConcurrencyLimiter(3),
            # Deliberately generous so the CONCURRENCY cap is the binding
            # constraint here; lower the rpm and the bucket serialises them
            # instead (and peak concurrency drops to 1).
            rpm=TokenBucket(rate_per_minute=6000, burst=12),
            tokens=TokenRateLimiter(input_tpm=100_000, output_tpm=40_000),
        )
        t0 = time.perf_counter()
        await asyncio.gather(*(throttled.send(body) for _ in range(12)))
        print(f"  {throttled.stats} peak={throttled.concurrency.peak} "
              f"wall={time.perf_counter() - t0:.2f}s")

        print("\n--- worker pool over 15 items, 4 workers ---")
        async def handle(item: str) -> str:
            await asyncio.sleep(random.uniform(0.01, 0.04))
            return item.upper()

        out = await process_all([f"item{i}" for i in range(15)], 4, handle)
        print(f"  results: {out[:4]} ... ({len(out)} total, order preserved)")


if __name__ == "__main__":
    asyncio.run(main())
