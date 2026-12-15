"""
LESSON 12 — PROJECT STRUCTURE, OPENAPI, OBSERVABILITY, DEPLOYMENT
=================================================================

Run it:  uvicorn lesson_12_structure_openapi:app --reload

PROJECT LAYOUT THAT SCALES
--------------------------
    app/
      main.py            # FastAPI(), middleware, include_router, lifespan
      config.py          # Settings (pydantic-settings) + get_settings()
      deps.py            # shared Annotated dependency aliases
      api/
        v1/
          __init__.py    # api_router = APIRouter(); includes the rest
          chat.py        # router + endpoints only (thin)
          users.py
      schemas/           # Pydantic models: *In / *Out / *Update
        chat.py
      services/          # business logic. NO fastapi imports in here.
        llm.py
      db/
        session.py       # engine, session factory, get_db dependency
        models.py        # ORM models
      core/
        errors.py        # exception types + handlers
        logging.py
        security.py
    tests/
      conftest.py        # fixtures: app, client, overrides

Rules that keep it clean:
  * Endpoints parse input, call a service, shape output. Nothing else.
  * `services/` never imports fastapi — so it is testable and reusable.
  * One module per resource, one router per module.
  * Schemas are separate from ORM models. Always.
  * Circular imports: put shared Annotated aliases in deps.py.
"""

import logging
import sys
import time
import uuid
from contextvars import ContextVar
from typing import Annotated, Any, Generic, TypeVar

from fastapi import APIRouter, Depends, FastAPI, Query, Request
from fastapi.openapi.utils import get_openapi
from pydantic import BaseModel, Field

# ---------------------------------------------------------------------------
# 1. Structured logging with a request id
# ---------------------------------------------------------------------------
# A ContextVar carries the request id into every log line, including from deep
# inside service code that knows nothing about HTTP.

request_id_ctx: ContextVar[str] = ContextVar("request_id", default="-")


class RequestIdFilter(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        record.request_id = request_id_ctx.get()
        return True


def configure_logging(level: str = "INFO") -> None:
    handler = logging.StreamHandler(sys.stdout)
    handler.setFormatter(
        logging.Formatter("%(asctime)s %(levelname)-5s [%(request_id)s] %(name)s: %(message)s")
    )
    handler.addFilter(RequestIdFilter())
    root = logging.getLogger()
    root.handlers = [handler]
    root.setLevel(level)
    # Uvicorn's access log duplicates your own middleware log — pick one.
    logging.getLogger("uvicorn.access").disabled = True
    # httpx logs every outbound request at INFO — noisy in a service that
    # calls an LLM API on every request. Turn it down.
    logging.getLogger("httpx").setLevel(logging.WARNING)


configure_logging()
log = logging.getLogger("app")


# ---------------------------------------------------------------------------
# 2. The app
# ---------------------------------------------------------------------------

app = FastAPI(
    title="Structure & OpenAPI lesson",
    version="1.4.0",
    summary="How to document and operate a FastAPI service",
    description="""
Longer **markdown** description shown at the top of /docs.

* bullet points work
* so do links
""",
    terms_of_service="https://example.com/terms",
    contact={"name": "Platform team", "email": "platform@example.com"},
    license_info={"name": "MIT", "url": "https://opensource.org/licenses/MIT"},
    openapi_tags=[                       # controls tag order + descriptions
        {"name": "chat", "description": "Conversation endpoints"},
        {"name": "ops", "description": "Health and metrics",
         "externalDocs": {"description": "Runbook", "url": "https://example.com/runbook"}},
    ],
    docs_url="/docs",                    # None disables Swagger UI
    redoc_url="/redoc",                  # None disables ReDoc
    openapi_url="/openapi.json",         # None hides the schema entirely
    servers=[
        {"url": "https://api.example.com", "description": "production"},
        {"url": "http://localhost:8000", "description": "local"},
    ],
    root_path="",                        # set when behind a path-stripping proxy
)


@app.middleware("http")
async def request_context(request: Request, call_next):
    rid = request.headers.get("x-request-id") or uuid.uuid4().hex[:12]
    token = request_id_ctx.set(rid)
    start = time.perf_counter()
    try:
        response = await call_next(request)
        took = (time.perf_counter() - start) * 1000
        # NOTE: log INSIDE the try, before resetting the ContextVar — reset it
        # first and every log line prints "-" instead of the request id.
        log.info("%s %s -> %s in %.1fms", request.method, request.url.path,
                 response.status_code, took)
        response.headers["X-Request-ID"] = rid
        return response
    except Exception:
        log.exception("unhandled error %s %s", request.method, request.url.path)
        raise
    finally:
        request_id_ctx.reset(token)


# ---------------------------------------------------------------------------
# 3. Generic pagination (a reusable envelope)
# ---------------------------------------------------------------------------

T = TypeVar("T")


class Page(BaseModel, Generic[T]):
    items: list[T]
    total: int
    page: int
    per_page: int
    pages: int

    @classmethod
    def build(cls, items: list[T], total: int, page: int, per_page: int) -> "Page[T]":
        return cls(
            items=items, total=total, page=page, per_page=per_page,
            pages=max(1, -(-total // per_page)),      # ceil division
        )


class PageParams(BaseModel):
    page: int = Field(1, ge=1)
    per_page: int = Field(20, ge=1, le=100)

    @property
    def offset(self) -> int:
        return (self.page - 1) * self.per_page


def page_params(
    page: Annotated[int, Query(ge=1)] = 1,
    per_page: Annotated[int, Query(ge=1, le=100)] = 20,
) -> PageParams:
    return PageParams(page=page, per_page=per_page)


Paging = Annotated[PageParams, Depends(page_params)]


class Message(BaseModel):
    id: int
    text: str


chat = APIRouter(prefix="/api/v1/chat", tags=["chat"])

_FAKE = [Message(id=i, text=f"message {i}") for i in range(1, 58)]


@chat.get("/messages", response_model=Page[Message])
async def list_messages(paging: Paging):
    window = _FAKE[paging.offset : paging.offset + paging.per_page]
    return Page.build(window, len(_FAKE), paging.page, paging.per_page)


# Cursor pagination — correct for feeds that change while you page.
class Cursor(BaseModel):
    items: list[Message]
    next_cursor: str | None


@chat.get("/messages/cursor", response_model=Cursor)
async def cursor_messages(after: int | None = None, limit: Annotated[int, Query(le=100)] = 20):
    rows = [m for m in _FAKE if after is None or m.id > after][:limit]
    return Cursor(items=rows, next_cursor=str(rows[-1].id) if rows else None)


app.include_router(chat)


# ---------------------------------------------------------------------------
# 4. Ops endpoints
# ---------------------------------------------------------------------------

ops = APIRouter(tags=["ops"])


@ops.get("/healthz", include_in_schema=False)
async def liveness():
    """Is the process alive? Must never touch a dependency."""
    return {"status": "ok"}


@ops.get("/readyz", include_in_schema=False)
async def readiness():
    """Can it serve traffic? Check DB, cache, upstream here."""
    checks = {"db": "ok", "llm": "ok"}
    healthy = all(v == "ok" for v in checks.values())
    return {"status": "ok" if healthy else "degraded", "checks": checks}


@ops.get("/version")
async def version():
    return {"version": app.version, "commit": "deadbeef"}


app.include_router(ops)


# ---------------------------------------------------------------------------
# 5. Customising the OpenAPI document
# ---------------------------------------------------------------------------
# Build it once, cache it on app.openapi_schema, mutate what you need.


def custom_openapi() -> dict[str, Any]:
    if app.openapi_schema:
        return app.openapi_schema

    schema = get_openapi(
        title=app.title,
        version=app.version,
        description=app.description,
        routes=app.routes,
        tags=app.openapi_tags,
        servers=app.servers,
    )
    schema["info"]["x-logo"] = {"url": "https://example.com/logo.png"}

    # Declare a security scheme and apply it globally
    schema.setdefault("components", {})["securitySchemes"] = {
        "BearerAuth": {"type": "http", "scheme": "bearer", "bearerFormat": "JWT"}
    }
    schema["security"] = [{"BearerAuth": []}]

    # Document a header that every response carries
    for path in schema["paths"].values():
        for operation in path.values():
            if isinstance(operation, dict) and "responses" in operation:
                for resp in operation["responses"].values():
                    resp.setdefault("headers", {})["X-Request-ID"] = {
                        "description": "Correlation id",
                        "schema": {"type": "string"},
                    }

    app.openapi_schema = schema
    return schema


app.openapi = custom_openapi            # type: ignore[method-assign]


# ---------------------------------------------------------------------------
# 6. API versioning
# ---------------------------------------------------------------------------
# Simplest and most honest: a prefix per version, each with its own router
# tree and its own schemas. Deprecate loudly with `deprecated=True` and a
# Sunset header, then delete.

v1 = APIRouter(prefix="/api/v1", tags=["v1"])
v2 = APIRouter(prefix="/api/v2", tags=["v2"])


@v1.get("/widgets", deprecated=True)
async def widgets_v1(response_: Request):
    return {"widgets": ["old shape"]}


@v2.get("/widgets")
async def widgets_v2():
    return {"data": [{"id": 1}], "meta": {"version": 2}}


app.include_router(v1)
app.include_router(v2)


# ---------------------------------------------------------------------------
# 7. Running it in production
# ---------------------------------------------------------------------------
#
#   uvicorn app.main:app --host 0.0.0.0 --port 8000 --workers 4
#   # or, with the uvicorn worker under gunicorn for process supervision:
#   gunicorn app.main:app -k uvicorn.workers.UvicornWorker -w 4 -b 0.0.0.0:8000
#
# WORKERS: start at (2 x cores) + 1 for ordinary I/O-bound apps, then measure.
# Workers do NOT share memory — in-process caches, rate limiters and
# WebSocket hubs are per-worker. Use Redis for anything shared.
#
# BEHIND A PROXY
#   --proxy-headers --forwarded-allow-ips="*"   (trust X-Forwarded-For)
#   root_path="/api"  when the proxy strips a prefix, so /docs links work.
#
# TIMEOUTS
#   --timeout-keep-alive 75     (> your load balancer's idle timeout)
#   Long LLM streams: make sure the LB/CDN idle timeout exceeds your longest
#   stream, and send SSE keepalive comments.
#
# GRACEFUL SHUTDOWN
#   SIGTERM -> uvicorn stops accepting, waits for in-flight requests, then
#   runs the lifespan shutdown. Set terminationGracePeriodSeconds above your
#   longest request.
#
# CONTAINER
#   Non-root user, pinned deps, `--no-cache-dir`, healthcheck hitting /healthz.


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="127.0.0.1", port=8000, log_config=None)
