"""
LESSON 7 — STREAMING RESPONSES & SERVER-SENT EVENTS
===================================================

Run it:  uvicorn lesson_07_streaming_sse:app --reload
Try it:  curl -N http://127.0.0.1:8000/sse/chat

THE IDEA
--------
A normal response is built fully, then sent. A StreamingResponse sends a
chunked body while you are still producing it. That is how you get
token-by-token LLM output, progress bars, and big CSV exports that don't
blow up memory.

THREE WAYS TO PUSH DATA TO A BROWSER
------------------------------------
  chunked HTTP  — a plain stream. Simple, but the client must parse framing.
  SSE           — text/event-stream. One-way server->client, auto-reconnect
                  built into the browser's EventSource. The right default
                  for LLM token streaming.
  WebSocket     — two-way. Use when the client must also send mid-stream
                  (interrupt, live collaboration). See lesson 8.
"""

import asyncio
import csv
import io
import json
import time
from collections.abc import AsyncIterator, Iterator
from typing import Any

from fastapi import FastAPI, Request
from fastapi.responses import HTMLResponse, StreamingResponse

app = FastAPI(title="Streaming & SSE lesson")


# ---------------------------------------------------------------------------
# 1. The simplest stream
# ---------------------------------------------------------------------------
# The generator may yield `str` or `bytes`. An async generator is strongly
# preferred: a SYNC generator is iterated in a threadpool and each yield
# hops threads.


async def number_stream() -> AsyncIterator[str]:
    for i in range(5):
        yield f"chunk {i}\n"
        await asyncio.sleep(0.1)


@app.get("/stream/plain")
async def stream_plain():
    return StreamingResponse(number_stream(), media_type="text/plain")


# Sync generator — works, but it occupies a threadpool worker for the whole
# duration of the stream.
def sync_stream() -> Iterator[bytes]:
    for i in range(3):
        yield f"sync {i}\n".encode()
        time.sleep(0.05)


@app.get("/stream/sync")
async def stream_sync():
    return StreamingResponse(sync_stream(), media_type="text/plain")


# ---------------------------------------------------------------------------
# 2. Streaming a large file / export without loading it into memory
# ---------------------------------------------------------------------------


async def csv_rows(n: int) -> AsyncIterator[str]:
    buf = io.StringIO()
    writer = csv.writer(buf)

    def flush() -> str:
        out = buf.getvalue()
        buf.seek(0)
        buf.truncate(0)
        return out

    writer.writerow(["id", "name", "score"])
    yield flush()
    for i in range(n):
        writer.writerow([i, f"user-{i}", i * 3 % 100])
        if i % 500 == 0:
            yield flush()
            await asyncio.sleep(0)      # let the event loop breathe
    yield flush()


@app.get("/export.csv")
async def export_csv(rows: int = 2000):
    return StreamingResponse(
        csv_rows(rows),
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="export.csv"'},
    )


# ---------------------------------------------------------------------------
# 3. SERVER-SENT EVENTS: the wire format
# ---------------------------------------------------------------------------
# An SSE message is a block of `field: value` lines ending with a BLANK LINE.
#
#     event: token          <- optional event name (default: "message")
#     data: {"text":"Hi"}   <- the payload; repeat the line for multi-line data
#     id: 17                <- optional; browser echoes it as Last-Event-ID
#     retry: 3000           <- optional; reconnect delay in ms
#                           <- THE BLANK LINE IS MANDATORY
#
# Rules that bite people:
#   * `data` must not contain a raw newline — JSON-encode, or emit several
#     `data:` lines (the browser joins them with "\n").
#   * A line starting with ":" is a comment. `: keepalive\n\n` keeps idle
#     proxies from closing the connection.
#   * Send the right headers or a proxy WILL buffer your stream.


def sse(data: Any, event: str | None = None, id_: str | None = None, retry: int | None = None) -> str:
    """Format one SSE message. Always use a helper; hand-rolling drops a \\n."""
    lines = []
    if event:
        lines.append(f"event: {event}")
    if id_:
        lines.append(f"id: {id_}")
    if retry is not None:
        lines.append(f"retry: {retry}")
    payload = data if isinstance(data, str) else json.dumps(data, ensure_ascii=False)
    for line in payload.split("\n"):
        lines.append(f"data: {line}")
    return "\n".join(lines) + "\n\n"        # <- the blank line


SSE_HEADERS = {
    "Cache-Control": "no-cache, no-transform",   # no-transform stops proxy rewriting
    "Connection": "keep-alive",
    "X-Accel-Buffering": "no",                   # tells nginx: do not buffer
}


# ---------------------------------------------------------------------------
# 4. A realistic SSE endpoint (this is the LLM-streaming shape)
# ---------------------------------------------------------------------------


FAKE_TOKENS = "Streaming responses let you show text as it is generated .".split()


async def chat_events(request: Request) -> AsyncIterator[str]:
    try:
        yield sse({"model": "demo"}, event="start")

        buffer: list[str] = []
        for i, tok in enumerate(FAKE_TOKENS):
            # 5. CLIENT DISCONNECT: check it, or you keep paying an LLM
            #    provider to generate tokens nobody will read.
            if await request.is_disconnected():
                print("[sse] client gone, aborting generation")
                return

            buffer.append(tok)
            yield sse({"text": tok + " "}, event="token", id_=str(i))
            await asyncio.sleep(0.08)

        yield sse({"text": " ".join(buffer), "tokens": len(buffer)}, event="done")
    except asyncio.CancelledError:
        # Raised when the connection drops mid-await. Clean up, then re-raise.
        print("[sse] cancelled")
        raise
    finally:
        # Always runs: close DB sessions, release semaphores, record usage.
        print("[sse] generator finished")


@app.get("/sse/chat")
async def sse_chat(request: Request):
    return StreamingResponse(chat_events(request), media_type="text/event-stream", headers=SSE_HEADERS)


# ---------------------------------------------------------------------------
# 6. Keepalive comments for long gaps
# ---------------------------------------------------------------------------
# If your generator can be silent for >30-60s (a slow LLM "thinking" phase),
# emit a comment so load balancers don't kill the connection.


async def slow_events(request: Request) -> AsyncIterator[str]:
    last = time.monotonic()
    for i in range(3):
        while time.monotonic() - last < 0.3:
            await asyncio.sleep(0.1)
            yield ": keepalive\n\n"          # comment frame — clients ignore it
        last = time.monotonic()
        yield sse({"i": i}, event="tick")


@app.get("/sse/slow")
async def sse_slow(request: Request):
    return StreamingResponse(slow_events(request), media_type="text/event-stream", headers=SSE_HEADERS)


# ---------------------------------------------------------------------------
# 7. Errors inside a stream
# ---------------------------------------------------------------------------
# Once the first byte is out, the status code is FIXED at 200. You cannot
# turn it into a 500. The only honest option is an in-band error event, and
# your client must handle it.


async def failing_events() -> AsyncIterator[str]:
    yield sse({"text": "starting"}, event="token")
    await asyncio.sleep(0.05)
    try:
        raise RuntimeError("upstream exploded")
    except Exception as e:
        yield sse({"code": "upstream_error", "message": str(e)}, event="error")
        return                      # end the stream cleanly


@app.get("/sse/failing")
async def sse_failing():
    return StreamingResponse(failing_events(), media_type="text/event-stream", headers=SSE_HEADERS)


# TIP: do the work that can fail *before* returning the StreamingResponse —
# authenticate, validate, make the first upstream call. Then a failure is
# still a normal 4xx/5xx JSON response.


# ---------------------------------------------------------------------------
# 8. Resuming with Last-Event-ID
# ---------------------------------------------------------------------------
# Browsers auto-reconnect and send back the last `id:` they saw. If you give
# ids, you can resume instead of restarting.


@app.get("/sse/resumable")
async def sse_resumable(request: Request):
    start = int(request.headers.get("last-event-id", "-1")) + 1

    async def gen() -> AsyncIterator[str]:
        for i in range(start, start + 5):
            yield sse({"n": i}, event="item", id_=str(i), retry=2000)
            await asyncio.sleep(0.05)

    return StreamingResponse(gen(), media_type="text/event-stream", headers=SSE_HEADERS)


# ---------------------------------------------------------------------------
# 9. NDJSON — the other good streaming format
# ---------------------------------------------------------------------------
# One JSON object per line. Simpler than SSE and trivial to consume from
# Python/Go/curl. No browser auto-reconnect, no event names.


async def ndjson_events() -> AsyncIterator[str]:
    for i in range(4):
        yield json.dumps({"i": i}) + "\n"
        await asyncio.sleep(0.05)


@app.get("/stream/ndjson")
async def stream_ndjson():
    return StreamingResponse(ndjson_events(), media_type="application/x-ndjson")


# ---------------------------------------------------------------------------
# 10. A browser client, so you can see it work
# ---------------------------------------------------------------------------


@app.get("/", response_class=HTMLResponse)
async def index():
    return """
<!doctype html><meta charset="utf-8"><title>SSE demo</title>
<style>body{font:16px system-ui;margin:2rem;max-width:40rem}pre{background:#f4f4f5;padding:1rem}</style>
<h1>SSE demo</h1><button onclick="go()">Stream</button><pre id="out"></pre>
<script>
function go() {
  const out = document.getElementById('out'); out.textContent = '';
  const es = new EventSource('/sse/chat');
  es.addEventListener('start', e => out.textContent += '[start] ' + e.data + '\\n');
  es.addEventListener('token', e => out.textContent += JSON.parse(e.data).text);
  es.addEventListener('error', e => { out.textContent += '\\n[error]\\n'; es.close(); });
  es.addEventListener('done',  e => { out.textContent += '\\n[done]\\n'; es.close(); });
}
</script>"""


# ---------------------------------------------------------------------------
# 11. Deployment checklist for streaming (people lose days to this)
# ---------------------------------------------------------------------------
# * nginx:   proxy_buffering off;  proxy_read_timeout 3600s;  (or X-Accel-Buffering: no)
# * Cloudflare / CDNs buffer text/* by default — check the dashboard.
# * GZipMiddleware will buffer small chunks; exclude streaming routes or
#   accept the latency.
# * Serverless platforms often cap response duration — check before shipping
#   a 2-minute LLM stream.
# * HTTP/1.1 browsers allow only ~6 connections per origin; each open SSE
#   stream burns one. HTTP/2 removes the limit.


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="127.0.0.1", port=8000)
