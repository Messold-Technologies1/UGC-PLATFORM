"""
LESSON 6 — BACKGROUND TASKS, LIFESPAN, CONFIG
=============================================

Run it:  uvicorn lesson_06_background_lifespan:app --reload

Three separate things that people conflate:

  LIFESPAN         — runs once at process start/stop. Open pools, load models.
  BACKGROUND TASKS — runs after the response is SENT, in the SAME process.
  TASK QUEUE       — runs in ANOTHER process (Celery/ARQ/Dramatiq/SQS).

BackgroundTasks is NOT a job queue. If the process dies, the work is lost.
Use it for: send an email, write an audit row, invalidate a cache, fire a
webhook. Do NOT use it for: anything that must survive a deploy, anything
that takes minutes, anything that must be retried.
"""

import asyncio
import time
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from functools import lru_cache
from typing import Annotated, Any

import httpx
from fastapi import BackgroundTasks, Depends, FastAPI, Request
from pydantic import BaseModel
from pydantic_settings import BaseSettings, SettingsConfigDict
from starlette.background import BackgroundTask
from starlette.responses import JSONResponse

# ---------------------------------------------------------------------------
# 1. Settings — typed configuration from env vars / .env
# ---------------------------------------------------------------------------
# pydantic-settings is the standard. Validated at startup, so a typo in an
# env var fails the boot instead of a request at 3am.


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_prefix="APP_",          # APP_DATABASE_URL -> database_url
        extra="ignore",
        case_sensitive=False,
    )

    app_name: str = "demo"
    debug: bool = False
    database_url: str = "sqlite:///./app.db"
    anthropic_api_key: str = ""     # APP_ANTHROPIC_API_KEY
    http_timeout_s: float = 30.0
    max_concurrency: int = 8


@lru_cache                           # build once, reuse (and easy to override in tests)
def get_settings() -> Settings:
    return Settings()


SettingsDep = Annotated[Settings, Depends(get_settings)]


# ---------------------------------------------------------------------------
# 2. Lifespan — the modern replacement for @app.on_event("startup"/"shutdown")
# ---------------------------------------------------------------------------
# Everything before `yield` runs on boot, everything after on shutdown.
# One context manager, so you get try/finally semantics for free.


class ResourceBundle:
    """Whatever your app needs exactly once."""

    def __init__(self, http: httpx.AsyncClient, sem: asyncio.Semaphore) -> None:
        self.http = http
        self.llm_semaphore = sem
        self.started_at = time.time()


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[dict[str, Any]]:
    settings = get_settings()
    print(f"[startup] {settings.app_name}")

    http = httpx.AsyncClient(
        timeout=httpx.Timeout(settings.http_timeout_s, connect=5.0),
        limits=httpx.Limits(max_connections=100, max_keepalive_connections=20),
    )
    bundle = ResourceBundle(http, asyncio.Semaphore(settings.max_concurrency))

    # Two ways to publish state. Both work; the yielded dict is merged into
    # request.state (nice and explicit); app.state is the classic way.
    app.state.bundle = bundle
    try:
        yield {"bundle": bundle}
    finally:
        print("[shutdown] closing http client")
        await http.aclose()


app = FastAPI(title="Background & lifespan lesson", lifespan=lifespan)


def get_bundle(request: Request) -> ResourceBundle:
    return request.state.bundle          # from the yielded dict


Bundle = Annotated[ResourceBundle, Depends(get_bundle)]


@app.get("/health")
async def health(bundle: Bundle, settings: SettingsDep):
    return {
        "status": "ok",
        "app": settings.app_name,
        "uptime_s": round(time.time() - bundle.started_at, 3),
    }


# ---------------------------------------------------------------------------
# 3. BackgroundTasks — fire-and-forget after the response
# ---------------------------------------------------------------------------

AUDIT_LOG: list[str] = []


def write_audit(line: str) -> None:          # sync -> runs in the threadpool
    time.sleep(0.01)
    AUDIT_LOG.append(line)


async def send_webhook(http: httpx.AsyncClient, url: str, payload: dict) -> None:
    try:
        await http.post(url, json=payload, timeout=5.0)
    except httpx.HTTPError as e:
        # A background task has no client to report to. LOG IT, or the failure
        # is silent forever.
        print(f"[background] webhook to {url} failed: {e!r}")


class SignupIn(BaseModel):
    email: str


@app.post("/signup")
async def signup(body: SignupIn, tasks: BackgroundTasks, bundle: Bundle):
    user_id = 42
    # Queued now, executed after the response is on the wire.
    tasks.add_task(write_audit, f"signup:{body.email}")
    tasks.add_task(send_webhook, bundle.http, "https://example.invalid/hook", {"id": user_id})
    return {"id": user_id}               # client gets this immediately


@app.get("/audit")
async def audit():
    return AUDIT_LOG


# BackgroundTasks also works as a DEPENDENCY, so shared logic can schedule work:
async def with_audit(request: Request, tasks: BackgroundTasks) -> None:
    tasks.add_task(write_audit, f"hit:{request.url.path}")


@app.get("/tracked", dependencies=[Depends(with_audit)])
async def tracked():
    return {"ok": True}


# Attaching a task to a Response object directly (Starlette-level):
@app.get("/manual-task")
async def manual_task():
    return JSONResponse(
        {"ok": True},
        background=BackgroundTask(write_audit, "manual"),
    )


# ---------------------------------------------------------------------------
# 4. Gotchas that bite people
# ---------------------------------------------------------------------------


@app.post("/gotcha-db")
async def gotcha_db(tasks: BackgroundTasks):
    # WRONG: a DB session from a `yield` dependency is already CLOSED by the
    # time the background task runs.
    #     tasks.add_task(use_session, db)          # <- db is closed
    # RIGHT: pass plain data, and open a fresh session inside the task.
    tasks.add_task(write_audit, "pass primitives, not live resources")
    return {"ok": True}


@app.post("/gotcha-blocking")
async def gotcha_blocking(tasks: BackgroundTasks):
    # A *sync* background task runs in the threadpool (default ~40 threads).
    # Queue hundreds of slow sync tasks and you starve every sync endpoint
    # and sync dependency in the app. For real volume, use a task queue.
    tasks.add_task(write_audit, "keep background work short")
    return {"ok": True}


# Truly long work: hand it to asyncio and track it, so it is not garbage
# collected mid-flight. Still dies with the process.
_running: set[asyncio.Task] = set()


@app.post("/long-job")
async def long_job():
    async def work() -> None:
        await asyncio.sleep(0.05)
        AUDIT_LOG.append("long job done")

    task = asyncio.create_task(work())
    _running.add(task)                    # keep a strong reference!
    task.add_done_callback(_running.discard)
    return {"accepted": True}


# ---------------------------------------------------------------------------
# 5. Legacy event hooks (you will see these in older codebases)
# ---------------------------------------------------------------------------
#   @app.on_event("startup")   / @app.on_event("shutdown")
# Deprecated in favour of lifespan. Downsides: no shared scope between the
# two, and no try/finally, so cleanup can be skipped.


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="127.0.0.1", port=8000)
