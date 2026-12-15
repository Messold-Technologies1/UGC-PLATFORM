"""
PART 2, LESSON 1 — httpx, PROPERLY
==================================

Run it:  python part2_llm_httpx/lesson_01_httpx_basics.py

httpx is `requests` with async, HTTP/2 and real timeouts. Before touching an
LLM API you need to know four things cold: Client reuse, timeouts, limits,
and how to read a response without surprises.
"""

import asyncio
import time

import httpx

BASE = "https://example.com"


# ---------------------------------------------------------------------------
# 1. NEVER use the module-level helpers in a server
# ---------------------------------------------------------------------------
# httpx.get(...) creates a Client, does one request, throws the Client away:
# a fresh TCP + TLS handshake every single call (~100-300ms of pure waste on
# a remote API), and no connection limit at all.


def the_wrong_way() -> None:
    httpx.get(BASE)          # fine in a script, wrong in a service


def the_right_way() -> None:
    with httpx.Client(base_url=BASE) as client:   # pools connections
        client.get("/")
        client.get("/")                            # reuses the same socket


# ---------------------------------------------------------------------------
# 2. Client vs AsyncClient
# ---------------------------------------------------------------------------
# Inside FastAPI you want AsyncClient, created once in lifespan, shared via a
# dependency. One client per process, not one per request.


async def async_basics() -> None:
    async with httpx.AsyncClient(
        base_url="https://api.anthropic.com",
        headers={"anthropic-version": "2026-10-21"},   # sent on every request
        timeout=httpx.Timeout(60.0, connect=5.0),
        limits=httpx.Limits(max_connections=100, max_keepalive_connections=20,
                            keepalive_expiry=30.0),
        follow_redirects=False,       # APIs should not redirect; surface it
        http2=False,                  # True needs `pip install httpx[http2]`
        trust_env=True,               # honour HTTPS_PROXY / SSL_CERT_FILE
    ) as client:
        print("client configured:", client.base_url, dict(client.headers))


# ---------------------------------------------------------------------------
# 3. TIMEOUTS — the single most important setting
# ---------------------------------------------------------------------------
# httpx's default is 5s on everything. An LLM call routinely takes longer,
# so an unconfigured client will look like "the API is broken".
#
# Four independent clocks:
#   connect  how long to establish the TCP+TLS connection
#   read     how long to wait for the NEXT CHUNK of the response
#   write    how long to wait while sending the request body
#   pool     how long to wait for a free connection from the pool
#
# `read` is per-chunk, not total. While streaming, a stream that keeps
# producing tokens never trips it, even after 10 minutes.


def timeout_recipes() -> dict[str, httpx.Timeout]:
    return {
        # Non-streaming LLM call: the whole answer arrives in one read.
        "nonstreaming": httpx.Timeout(connect=5.0, read=120.0, write=30.0, pool=10.0),
        # Streaming: read is the max GAP BETWEEN CHUNKS. Keep it tight-ish —
        # it is your "the model stalled" detector.
        "streaming": httpx.Timeout(connect=5.0, read=30.0, write=30.0, pool=10.0),
        # Health check / token count: fail fast.
        "quick": httpx.Timeout(5.0),
        "none": httpx.Timeout(None),   # never do this in a service
    }


# A per-request override beats the client default:
async def per_request_timeout(client: httpx.AsyncClient) -> None:
    await client.get("/slow", timeout=httpx.Timeout(10.0))


# For a TOTAL budget across retries and streaming, use an outer deadline —
# httpx has no "total" timeout.
async def with_total_deadline(client: httpx.AsyncClient, seconds: float) -> httpx.Response | None:
    try:
        async with asyncio.timeout(seconds):
            return await client.get("/")
    except TimeoutError:
        return None


# ---------------------------------------------------------------------------
# 4. LIMITS — your backpressure valve
# ---------------------------------------------------------------------------
# max_connections caps concurrent sockets. Beyond it, requests WAIT (up to
# the pool timeout) instead of stampeding the upstream. Set it at or below
# your provider's concurrency budget.


# ---------------------------------------------------------------------------
# 5. Making requests
# ---------------------------------------------------------------------------


async def request_shapes(client: httpx.AsyncClient) -> None:
    await client.get("/items", params={"q": "cats", "tag": ["a", "b"]})
    await client.post("/items", json={"name": "x"})          # sets content-type
    await client.post("/form", data={"a": "1"})              # form-encoded
    await client.post("/raw", content=b"bytes")              # raw body
    await client.post("/file", files={"f": ("a.txt", b"hi")})

    # Build-then-send, when you need to inspect or sign the request first:
    req = client.build_request("POST", "/items", json={"n": 1})
    req.headers["X-Signature"] = "..."
    await client.send(req)

    # Request-scoped extras:
    await client.get("/x", headers={"X-One-Off": "1"}, extensions={"timeout": {"read": 5}})


# ---------------------------------------------------------------------------
# 6. Reading responses
# ---------------------------------------------------------------------------


def read_response(r: httpx.Response) -> None:
    r.status_code
    r.headers["content-type"]
    r.text              # decoded body
    r.content           # raw bytes
    r.json()            # raises json.JSONDecodeError on a non-JSON body
    r.elapsed           # timedelta (not set on a streamed response)
    r.request.url       # what was actually sent

    # raise_for_status() raises httpx.HTTPStatusError on 4xx/5xx.
    # IMPORTANT: the exception carries .response, so you can still read the
    # error body — which is where APIs put the useful message.
    try:
        r.raise_for_status()
    except httpx.HTTPStatusError as e:
        print(e.response.status_code, e.response.text[:200])


# ---------------------------------------------------------------------------
# 7. The exception tree (match on these, never on strings)
# ---------------------------------------------------------------------------
#   httpx.HTTPError
#     ├── httpx.RequestError            # no response was received
#     │     ├── httpx.TimeoutException
#     │     │     ├── ConnectTimeout, ReadTimeout, WriteTimeout, PoolTimeout
#     │     ├── httpx.ConnectError      # DNS / refused / TLS
#     │     ├── httpx.ReadError, WriteError, RemoteProtocolError
#     │     └── httpx.ProxyError
#     └── httpx.HTTPStatusError         # a response arrived, status was 4xx/5xx
#
# Retry rule of thumb: RequestError is usually safe to retry. HTTPStatusError
# depends entirely on the status (429/5xx yes; 400/401/404 never).


async def classify(client: httpx.AsyncClient, url: str) -> str:
    try:
        r = await client.get(url)
        r.raise_for_status()
        return "ok"
    except httpx.ConnectTimeout:
        return "retry: connect timeout"
    except httpx.ReadTimeout:
        return "retry: read timeout (upstream stalled)"
    except httpx.PoolTimeout:
        return "backpressure: your own pool is full"
    except httpx.ConnectError:
        return "retry: dns/tls/refused"
    except httpx.HTTPStatusError as e:
        code = e.response.status_code
        return "retry" if code == 429 or code >= 500 else "do not retry"
    except httpx.RequestError as e:
        return f"transport: {type(e).__name__}"


# ---------------------------------------------------------------------------
# 8. Streaming a response
# ---------------------------------------------------------------------------
# `client.stream()` is a context manager. The body is NOT downloaded until
# you iterate. Never call r.json()/r.text on a streamed response before
# calling r.aread().


async def stream_demo(client: httpx.AsyncClient) -> None:
    async with client.stream("GET", "/big") as r:
        r.raise_for_status()               # headers are available immediately
        async for chunk in r.aiter_bytes():      # or aiter_text / aiter_lines
            print(len(chunk))

    # Reading the body of a FAILED streamed request:
    async with client.stream("POST", "/x", json={}) as r:
        if r.status_code >= 400:
            await r.aread()                # must read before .text works
            print(r.text)


# ---------------------------------------------------------------------------
# 9. Hooks — logging, metrics and auth in one place
# ---------------------------------------------------------------------------


async def log_request(request: httpx.Request) -> None:
    request.extensions["start"] = time.perf_counter()
    # NEVER log request.headers wholesale — it contains your API key.
    print(f"-> {request.method} {request.url}")


async def log_response(response: httpx.Response) -> None:
    start = response.request.extensions.get("start", time.perf_counter())
    print(f"<- {response.status_code} in {(time.perf_counter() - start) * 1000:.0f}ms "
          f"req-id={response.headers.get('request-id', '-')}")


def client_with_hooks() -> httpx.AsyncClient:
    return httpx.AsyncClient(event_hooks={"request": [log_request], "response": [log_response]})


# A custom auth flow keeps the key out of every call site:
class BearerAuth(httpx.Auth):
    def __init__(self, token: str) -> None:
        self.token = token

    def auth_flow(self, request: httpx.Request):
        request.headers["Authorization"] = f"Bearer {self.token}"
        yield request


# ---------------------------------------------------------------------------
# 10. Built-in transport retries (connection-level only!)
# ---------------------------------------------------------------------------
# `retries=` retries CONNECTION failures. It does NOT retry a 429 or a 500 —
# those are successful connections. You still need application-level retry
# logic (lesson 4).

def client_with_transport_retries() -> httpx.AsyncClient:
    return httpx.AsyncClient(transport=httpx.AsyncHTTPTransport(retries=2))


# ---------------------------------------------------------------------------
# 11. Live demo
# ---------------------------------------------------------------------------


async def main() -> None:
    print("--- timeouts ---")
    for name, t in timeout_recipes().items():
        print(f"  {name:<13} connect={t.connect} read={t.read} write={t.write} pool={t.pool}")

    print("\n--- connection reuse ---")
    async with httpx.AsyncClient(timeout=10) as c:
        t0 = time.perf_counter()
        await c.get("https://example.com")
        first = time.perf_counter() - t0
        t0 = time.perf_counter()
        await c.get("https://example.com")
        second = time.perf_counter() - t0
        print(f"  first (handshake): {first * 1000:.0f}ms   second (pooled): {second * 1000:.0f}ms")

    print("\n--- error classification ---")
    async with httpx.AsyncClient(timeout=httpx.Timeout(5.0, connect=2.0)) as c:
        print("  404        ->", await classify(c, "https://example.com/definitely-missing-xyz"))
        print("  bad host   ->", await classify(c, "https://no-such-host.invalid/"))

    print("\n--- hooks ---")
    async with client_with_hooks() as c:
        await c.get("https://example.com", timeout=10)


if __name__ == "__main__":
    asyncio.run(main())
