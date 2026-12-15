"""
LESSON 8 — WEBSOCKETS
=====================

Run it:  uvicorn lesson_08_websockets:app --reload   then open http://127.0.0.1:8000

SSE vs WEBSOCKET
----------------
SSE        one-way (server->client), plain HTTP, auto-reconnect, trivial to
           proxy and curl. Use it for LLM token streaming.
WebSocket  two-way, one TCP connection, binary-capable, no auto-reconnect.
           Use it when the client must talk mid-stream: "stop generating",
           live cursors, collaborative editing, a chat room.

A WebSocket endpoint is NOT a path operation: no response_model, no
HTTPException, no normal middleware response handling. It has its own
lifecycle: accept -> receive/send loop -> close.
"""

import asyncio
import json
from typing import Annotated

from fastapi import (
    Cookie,
    Depends,
    FastAPI,
    Query,
    WebSocket,
    WebSocketDisconnect,
    WebSocketException,
    status,
)
from fastapi.responses import HTMLResponse

app = FastAPI(title="WebSocket lesson")


# ---------------------------------------------------------------------------
# 1. The minimal echo socket
# ---------------------------------------------------------------------------


@app.websocket("/ws/echo")
async def ws_echo(websocket: WebSocket):
    await websocket.accept()                 # you MUST accept before anything
    try:
        while True:
            msg = await websocket.receive_text()
            await websocket.send_text(f"echo: {msg}")
    except WebSocketDisconnect:
        # Raised when the peer closes. Normal; do cleanup here.
        print("[ws] client disconnected")


# ---------------------------------------------------------------------------
# 2. JSON, bytes, and the generic receive
# ---------------------------------------------------------------------------


@app.websocket("/ws/json")
async def ws_json(websocket: WebSocket):
    await websocket.accept()
    try:
        while True:
            data = await websocket.receive_json()        # raises on bad JSON
            await websocket.send_json({"you_sent": data, "ok": True})
    except WebSocketDisconnect:
        pass
    except json.JSONDecodeError:
        await websocket.close(code=status.WS_1003_UNSUPPORTED_DATA, reason="not JSON")


@app.websocket("/ws/any")
async def ws_any(websocket: WebSocket):
    await websocket.accept()
    try:
        while True:
            # receive() gives the raw ASGI event, so you can branch on type.
            event = await websocket.receive()
            if event["type"] == "websocket.disconnect":
                break
            if (text := event.get("text")) is not None:
                await websocket.send_text(text.upper())
            elif (blob := event.get("bytes")) is not None:
                await websocket.send_bytes(blob[::-1])
    except WebSocketDisconnect:
        pass


# ---------------------------------------------------------------------------
# 3. Dependencies and auth on a WebSocket
# ---------------------------------------------------------------------------
# Depends() works. HTTPException does NOT — raise WebSocketException, or
# close with a 4xxx code. Note browsers cannot set custom headers on a
# WebSocket handshake, so tokens usually arrive as a query param or cookie.


async def ws_user(
    token: Annotated[str | None, Query()] = None,
    session: Annotated[str | None, Cookie()] = None,
) -> str:
    value = token or session
    if value not in {"good-token", "good-session"}:
        raise WebSocketException(code=status.WS_1008_POLICY_VIOLATION, reason="bad token")
    return "user-1"


@app.websocket("/ws/secure")
async def ws_secure(websocket: WebSocket, user: Annotated[str, Depends(ws_user)]):
    await websocket.accept()
    await websocket.send_json({"hello": user})
    await websocket.close()


# ---------------------------------------------------------------------------
# 4. A broadcast hub (chat rooms)
# ---------------------------------------------------------------------------
# NOTE: this lives in ONE process's memory. With several uvicorn workers,
# users on different workers won't see each other — you need Redis pub/sub
# or similar to fan out.


class Hub:
    def __init__(self) -> None:
        self.rooms: dict[str, set[WebSocket]] = {}
        self._lock = asyncio.Lock()

    async def join(self, room: str, ws: WebSocket) -> None:
        async with self._lock:
            self.rooms.setdefault(room, set()).add(ws)

    async def leave(self, room: str, ws: WebSocket) -> None:
        async with self._lock:
            self.rooms.get(room, set()).discard(ws)

    async def broadcast(self, room: str, message: dict) -> None:
        async with self._lock:
            peers = list(self.rooms.get(room, ()))
        dead = []
        for peer in peers:
            try:
                await peer.send_json(message)
            except (WebSocketDisconnect, RuntimeError):
                dead.append(peer)
        for peer in dead:
            await self.leave(room, peer)


hub = Hub()


@app.websocket("/ws/room/{room}")
async def ws_room(websocket: WebSocket, room: str, name: str = "anon"):
    await websocket.accept()
    await hub.join(room, websocket)
    await hub.broadcast(room, {"system": f"{name} joined"})
    try:
        while True:
            text = await websocket.receive_text()
            await hub.broadcast(room, {"from": name, "text": text})
    except WebSocketDisconnect:
        pass
    finally:
        await hub.leave(room, websocket)
        await hub.broadcast(room, {"system": f"{name} left"})


# ---------------------------------------------------------------------------
# 5. Streaming + interruption (the real reason to pick WS over SSE for LLMs)
# ---------------------------------------------------------------------------
# One task generates, another listens for a "stop" message and cancels it.


@app.websocket("/ws/generate")
async def ws_generate(websocket: WebSocket):
    await websocket.accept()
    gen_task: asyncio.Task | None = None

    async def generate(prompt: str) -> None:
        try:
            for i, word in enumerate(f"answer to {prompt}".split() * 6):
                await websocket.send_json({"type": "token", "text": word + " ", "i": i})
                await asyncio.sleep(0.1)
            await websocket.send_json({"type": "done"})
        except asyncio.CancelledError:
            await websocket.send_json({"type": "cancelled"})
            raise

    try:
        while True:
            msg = await websocket.receive_json()
            if msg.get("action") == "start":
                if gen_task and not gen_task.done():
                    gen_task.cancel()
                gen_task = asyncio.create_task(generate(msg.get("prompt", "")))
            elif msg.get("action") == "stop":
                if gen_task and not gen_task.done():
                    gen_task.cancel()          # <- this is what SSE cannot do
    except WebSocketDisconnect:
        if gen_task and not gen_task.done():
            gen_task.cancel()


# ---------------------------------------------------------------------------
# 6. Closing properly
# ---------------------------------------------------------------------------
# Standard codes: 1000 normal, 1001 going away, 1008 policy violation,
# 1011 internal error, 1013 try again later. 4000-4999 are yours.


@app.websocket("/ws/close-demo")
async def ws_close_demo(websocket: WebSocket):
    await websocket.accept()
    await websocket.send_text("bye")
    await websocket.close(code=4001, reason="demo over")


@app.get("/", response_class=HTMLResponse)
async def index():
    return """
<!doctype html><meta charset="utf-8"><title>WS demo</title>
<style>body{font:16px system-ui;margin:2rem}pre{background:#f4f4f5;padding:1rem;min-height:6rem}</style>
<h1>WebSocket demo</h1>
<button onclick="start()">Generate</button> <button onclick="stop()">Stop</button>
<pre id="out"></pre>
<script>
const ws = new WebSocket(`ws://${location.host}/ws/generate`);
const out = document.getElementById('out');
ws.onmessage = e => { const m = JSON.parse(e.data);
  if (m.type === 'token') out.textContent += m.text; else out.textContent += `\\n[${m.type}]\\n`; };
function start(){ out.textContent=''; ws.send(JSON.stringify({action:'start', prompt:'your question'})); }
function stop(){ ws.send(JSON.stringify({action:'stop'})); }
</script>"""


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="127.0.0.1", port=8000)
