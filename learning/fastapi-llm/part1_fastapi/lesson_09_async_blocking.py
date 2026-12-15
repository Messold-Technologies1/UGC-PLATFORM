"""
LESSON 9 — async def vs def, AND HOW TO NOT BLOCK THE EVENT LOOP
================================================================

Run it:  python lesson_09_async_blocking.py   (runs a live benchmark)

THE RULE
--------
    async def  -> runs ON the event loop.      Must never block.
    def        -> runs IN a threadpool.        May block; costs a thread.

FastAPI inspects your function and picks. Both work. The failure mode is
writing `async def` and then calling something blocking inside it — that
freezes EVERY concurrent request in the process, not just yours.

    async def bad():
        time.sleep(1)          # <- whole server stalls for 1s
        requests.get(url)      # <- same
        psycopg2_conn.execute()# <- same

    async def good():
        await asyncio.sleep(1)
        await httpx_client.get(url)
        await asyncpg_conn.fetch()

    def also_good():           # sync def: FastAPI runs it off-loop for you
        time.sleep(1)
"""

import asyncio
import time
from collections.abc import Iterator
from concurrent.futures import ProcessPoolExecutor
from typing import Annotated

import anyio
import httpx
from fastapi import Depends, FastAPI
from fastapi.concurrency import run_in_threadpool

app = FastAPI(title="Async lesson")


# ---------------------------------------------------------------------------
# 1. The four shapes
# ---------------------------------------------------------------------------


@app.get("/async-ok")
async def async_ok():
    await asyncio.sleep(0.1)              # non-blocking: good
    return {"ok": True}


@app.get("/async-bad")
async def async_bad():
    time.sleep(0.1)                       # BLOCKS the loop: bad
    return {"ok": True}


@app.get("/sync-ok")
def sync_ok():                            # note: NOT async
    time.sleep(0.1)                       # fine — this runs in a thread
    return {"ok": True}


@app.get("/async-offloaded")
async def async_offloaded():
    # Correct way to call blocking code from an async endpoint.
    await run_in_threadpool(time.sleep, 0.1)
    # anyio.to_thread.run_sync is the same thing one layer down:
    # await anyio.to_thread.run_sync(time.sleep, 0.1)
    return {"ok": True}


# ---------------------------------------------------------------------------
# 2. CPU-bound work: threads do NOT help (the GIL)
# ---------------------------------------------------------------------------
# A threadpool fixes *waiting* (I/O), not *computing*. For CPU work use a
# process pool — or better, move it out of the request entirely.


def fib(n: int) -> int:
    return n if n < 2 else fib(n - 1) + fib(n - 2)


_pool: ProcessPoolExecutor | None = None


def get_pool() -> ProcessPoolExecutor:
    global _pool
    if _pool is None:
        _pool = ProcessPoolExecutor(max_workers=2)
    return _pool


@app.get("/cpu")
async def cpu(n: int = 28):
    loop = asyncio.get_running_loop()
    result = await loop.run_in_executor(get_pool(), fib, n)
    return {"n": n, "fib": result}


# ---------------------------------------------------------------------------
# 3. Concurrency inside one request
# ---------------------------------------------------------------------------


async def fetch(client: httpx.AsyncClient, url: str) -> int:
    r = await client.get(url)
    return r.status_code


@app.get("/fanout")
async def fanout():
    urls = ["https://example.com"] * 5
    async with httpx.AsyncClient(timeout=5) as client:
        # SEQUENTIAL (5 x latency) — almost always wrong:
        #   results = [await fetch(client, u) for u in urls]

        # CONCURRENT (1 x latency):
        results = await asyncio.gather(
            *(fetch(client, u) for u in urls),
            return_exceptions=True,       # one failure doesn't kill the rest
        )
    return {"results": [str(r) for r in results]}


# asyncio.TaskGroup (3.11+): structured concurrency. If one task raises, the
# others are cancelled and you get an ExceptionGroup. Prefer it when a
# partial result is useless.
@app.get("/taskgroup")
async def taskgroup():
    out: dict[str, int] = {}

    async def work(name: str, delay: float) -> None:
        await asyncio.sleep(delay)
        out[name] = int(delay * 1000)

    async with asyncio.TaskGroup() as tg:
        tg.create_task(work("a", 0.05))
        tg.create_task(work("b", 0.08))
    return out


# ---------------------------------------------------------------------------
# 4. Timeouts and cancellation
# ---------------------------------------------------------------------------


@app.get("/with-timeout")
async def with_timeout(seconds: float = 0.2):
    try:
        async with asyncio.timeout(0.1):      # 3.11+; else asyncio.wait_for
            await asyncio.sleep(seconds)
        return {"finished": True}
    except TimeoutError:
        return {"finished": False, "reason": "timeout"}


# When the client disconnects, the task running your endpoint is CANCELLED:
# an asyncio.CancelledError is raised at the current await point. Use
# try/finally for cleanup, and re-raise CancelledError — never swallow it.
@app.get("/cancellable")
async def cancellable():
    try:
        await asyncio.sleep(5)
        return {"done": True}
    except asyncio.CancelledError:
        print("[cancel] client went away; releasing resources")
        raise
    finally:
        print("[cancel] cleanup always runs")


# ---------------------------------------------------------------------------
# 5. Limiting concurrency (essential in front of an LLM API)
# ---------------------------------------------------------------------------
# Without a limit, 500 inbound requests become 500 concurrent upstream calls
# and you get rate-limited into the ground.

LLM_SEMAPHORE = asyncio.Semaphore(4)


async def call_upstream(i: int) -> int:
    async with LLM_SEMAPHORE:          # at most 4 at a time
        await asyncio.sleep(0.05)
        return i


@app.get("/limited")
async def limited():
    started = time.perf_counter()
    results = await asyncio.gather(*(call_upstream(i) for i in range(12)))
    return {"count": len(results), "elapsed_s": round(time.perf_counter() - started, 3)}


# ---------------------------------------------------------------------------
# 6. Sync dependencies and sync generators also use the threadpool
# ---------------------------------------------------------------------------
# Every sync `def` dependency, sync `yield` dependency, and sync endpoint
# shares ONE threadpool (AnyIO's, default 40 threads). Fill it and the whole
# app queues. Count your sync pieces.


def sync_dep() -> Iterator[str]:
    time.sleep(0.01)
    yield "sync dependency ran in a thread"


@app.get("/sync-dep")
async def use_sync_dep(v: Annotated[str, Depends(sync_dep)]):
    return {"v": v}


# Raise the threadpool size at startup if you really need to:
#   import anyio
#   limiter = anyio.to_thread.current_default_thread_limiter()
#   limiter.total_tokens = 100


# ---------------------------------------------------------------------------
# 7. Prove it to yourself
# ---------------------------------------------------------------------------


async def benchmark() -> None:
    import httpx
    from httpx import ASGITransport

    transport = ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test", timeout=30) as c:
        for path in ("/async-ok", "/async-bad", "/sync-ok", "/async-offloaded"):
            t0 = time.perf_counter()
            await asyncio.gather(*(c.get(path) for _ in range(10)))
            print(f"{path:<20} 10 concurrent requests took {time.perf_counter() - t0:.3f}s")

        print()
        print("/async-ok ~0.1s  -> real concurrency")
        print("/async-bad ~1.0s -> serialised: the event loop was blocked 10x")
        print("/sync-ok  ~0.1s  -> threadpool handled them in parallel")

        t0 = time.perf_counter()
        r = await c.get("/limited")
        print("\n/limited:", r.json(), f"(wall {time.perf_counter() - t0:.3f}s; 12 tasks / 4 slots = 3 waves)")

        print("/taskgroup:", (await c.get("/taskgroup")).json())
        print("/with-timeout:", (await c.get("/with-timeout?seconds=0.5")).json())
        print("/sync-dep:", (await c.get("/sync-dep")).json())
        limiter = anyio.to_thread.current_default_thread_limiter()
        print(f"\ndefault threadpool size: {limiter.total_tokens}")


if __name__ == "__main__":
    asyncio.run(benchmark())
