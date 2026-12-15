"""
LESSON 5 — ERRORS, EXCEPTION HANDLERS, MIDDLEWARE
=================================================

Run it:  uvicorn lesson_05_errors_middleware:app --reload

THE REQUEST PIPELINE (outermost first)
--------------------------------------
    ServerErrorMiddleware      <- catches everything, returns 500
      your middleware (reverse order of add_middleware)
        ExceptionMiddleware    <- runs your @app.exception_handler funcs
          router -> dependencies -> endpoint

Consequences you must know:
  * A middleware added LAST runs FIRST (it wraps the others).
  * Exception handlers do NOT catch exceptions raised inside middleware.
  * Exception handlers do NOT catch exceptions raised inside a streaming
    response body — the status line is already sent.
"""

import time
import uuid
from collections.abc import Awaitable, Callable
from typing import Annotated, Any

from fastapi import Body, FastAPI, HTTPException, Request, Response, status
from fastapi.exception_handlers import http_exception_handler
from fastapi.exceptions import RequestValidationError, ResponseValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field
from starlette.exceptions import HTTPException as StarletteHTTPException
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.middleware.trustedhost import TrustedHostMiddleware

app = FastAPI(title="Errors & middleware lesson")


# ===========================================================================
# PART A — ERRORS
# ===========================================================================

# ---------------------------------------------------------------------------
# 1. HTTPException: the everyday tool
# ---------------------------------------------------------------------------


@app.get("/items/{item_id}")
async def get_item(item_id: int):
    if item_id != 1:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Item not found",                 # -> {"detail": "Item not found"}
            headers={"X-Error-Code": "ITEM_404"},    # custom headers are allowed
        )
    return {"id": 1}


# `detail` can be any JSON-serialisable object, not just a string.
@app.get("/rich-error")
async def rich_error():
    raise HTTPException(
        400,
        detail={"code": "INVALID_STATE", "fields": ["a", "b"], "hint": "try again"},
    )


# ---------------------------------------------------------------------------
# 2. Your own exception types + a handler
# ---------------------------------------------------------------------------
# Domain code should raise domain exceptions, not HTTPException. The handler
# is the single place that maps domain -> HTTP. This keeps your service layer
# free of web concerns.


class DomainError(Exception):
    status_code = 400
    code = "domain_error"

    def __init__(self, message: str, **context: Any) -> None:
        self.message = message
        self.context = context
        super().__init__(message)


class InsufficientCredits(DomainError):
    status_code = 402
    code = "insufficient_credits"


class ResourceLocked(DomainError):
    status_code = 409
    code = "resource_locked"


@app.exception_handler(DomainError)   # subclasses are matched too
async def domain_error_handler(request: Request, exc: DomainError) -> JSONResponse:
    return JSONResponse(
        status_code=exc.status_code,
        content={
            "error": {
                "code": exc.code,
                "message": exc.message,
                "context": exc.context,
                "request_id": getattr(request.state, "request_id", None),
            }
        },
    )


@app.post("/charge")
async def charge(amount: Annotated[int, Body(embed=True)]):
    if amount > 100:
        raise InsufficientCredits("Not enough credits", required=amount, available=100)
    return {"charged": amount}


# ---------------------------------------------------------------------------
# 3. Customising the 422 validation error shape
# ---------------------------------------------------------------------------
# The default body is {"detail": [ {loc, msg, type, input}, ... ]}.
# Many APIs want something flatter.


@app.exception_handler(RequestValidationError)
async def validation_handler(request: Request, exc: RequestValidationError) -> JSONResponse:
    return JSONResponse(
        # NOTE: HTTP_422_UNPROCESSABLE_ENTITY is deprecated in current
        # Starlette — the new name is HTTP_422_UNPROCESSABLE_CONTENT.
        status_code=getattr(status, "HTTP_422_UNPROCESSABLE_CONTENT", 422),
        content={
            "error": {
                "code": "validation_error",
                "message": "Request validation failed",
                "fields": [
                    {
                        # loc[0] is the source: "body" | "query" | "path" | "header"
                        "field": ".".join(str(p) for p in e["loc"][1:]) or str(e["loc"][0]),
                        "source": str(e["loc"][0]),
                        "message": e["msg"],
                        "type": e["type"],
                    }
                    for e in exc.errors()
                ],
            }
        },
    )


class Order(BaseModel):
    quantity: int = Field(gt=0)
    email: str = Field(min_length=3)


@app.post("/orders")
async def create_order(order: Order):
    return order


# ResponseValidationError happens when YOUR code returns something that does
# not match response_model. It is a 500 — it is your bug, not the client's.
class Strict(BaseModel):
    n: int


@app.get("/broken", response_model=Strict)
async def broken():
    return {"n": "not-an-int"}        # -> ResponseValidationError -> 500


@app.exception_handler(ResponseValidationError)
async def response_validation_handler(request: Request, exc: ResponseValidationError):
    # Log loudly; never leak internals to the client.
    print(f"[BUG] response_model mismatch on {request.url.path}: {exc.errors()}")
    return JSONResponse(status_code=500, content={"error": {"code": "internal_error"}})


# ---------------------------------------------------------------------------
# 4. Overriding the built-in HTTPException handler
# ---------------------------------------------------------------------------
# Register on starlette's HTTPException to catch both FastAPI's and
# Starlette's own (e.g. the automatic 404 for an unmatched route).


@app.exception_handler(StarletteHTTPException)
async def unified_http_handler(request: Request, exc: StarletteHTTPException) -> Response:
    if request.url.path.startswith("/legacy"):
        return await http_exception_handler(request, exc)   # reuse the default
    return JSONResponse(
        status_code=exc.status_code,
        content={"error": {"code": f"http_{exc.status_code}", "message": exc.detail}},
        headers=getattr(exc, "headers", None),
    )


# ---------------------------------------------------------------------------
# 5. The catch-all
# ---------------------------------------------------------------------------
# NOTE: @app.exception_handler(Exception) only runs via Starlette's
# ServerErrorMiddleware, which RE-RAISES after responding so your logging /
# APM still sees the traceback. In TestClient you must pass
# raise_server_exceptions=False to observe the 500 instead of the exception.


@app.exception_handler(Exception)
async def unhandled_handler(request: Request, exc: Exception) -> JSONResponse:
    rid = getattr(request.state, "request_id", None)
    print(f"[ERROR] unhandled {type(exc).__name__} on {request.url.path} rid={rid}: {exc}")
    return JSONResponse(
        status_code=500,
        content={"error": {"code": "internal_error", "request_id": rid}},
    )


@app.get("/boom")
async def boom():
    raise RuntimeError("something went wrong deep inside")


# ===========================================================================
# PART B — MIDDLEWARE
# ===========================================================================

# ---------------------------------------------------------------------------
# 6. Function middleware (@app.middleware("http"))
# ---------------------------------------------------------------------------
# Easiest form. Runs around every request. `call_next` returns the Response.


@app.middleware("http")
async def add_timing_header(request: Request, call_next: Callable[[Request], Awaitable[Response]]):
    start = time.perf_counter()
    response = await call_next(request)
    response.headers["X-Process-Time-Ms"] = f"{(time.perf_counter() - start) * 1000:.2f}"
    return response


@app.middleware("http")
async def add_request_id(request: Request, call_next):
    rid = request.headers.get("x-request-id") or str(uuid.uuid4())
    request.state.request_id = rid      # readable in endpoints and handlers
    response = await call_next(request)
    response.headers["X-Request-ID"] = rid
    return response


# ---------------------------------------------------------------------------
# 7. Class middleware (BaseHTTPMiddleware) — reusable, configurable
# ---------------------------------------------------------------------------


class MaxBodySizeMiddleware(BaseHTTPMiddleware):
    def __init__(self, app, max_bytes: int = 1_000_000) -> None:
        super().__init__(app)
        self.max_bytes = max_bytes

    async def dispatch(self, request: Request, call_next):
        cl = request.headers.get("content-length")
        if cl and int(cl) > self.max_bytes:
            return JSONResponse(
                status_code=413,
                content={"error": {"code": "payload_too_large", "limit": self.max_bytes}},
            )
        return await call_next(request)


app.add_middleware(MaxBodySizeMiddleware, max_bytes=50_000)


# ---------------------------------------------------------------------------
# 8. Built-in middleware
# ---------------------------------------------------------------------------
# ORDER: add_middleware pushes onto a stack, so the LAST added runs FIRST.
# Put CORS last (= outermost) so even error responses get CORS headers.

app.add_middleware(GZipMiddleware, minimum_size=1000, compresslevel=5)
app.add_middleware(TrustedHostMiddleware, allowed_hosts=["*"])  # set real hosts in prod

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000"],   # NEVER ["*"] with credentials
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
    allow_headers=["Authorization", "Content-Type", "X-Request-ID"],
    expose_headers=["X-Request-ID", "X-Process-Time-Ms"],  # what JS may read
    max_age=600,                                           # cache preflight
)


@app.get("/ok")
async def ok(request: Request):
    return {"ok": True, "request_id": request.state.request_id}


@app.get("/big")
async def big():
    return {"data": "x" * 5000}     # large enough for gzip to kick in


# ---------------------------------------------------------------------------
# 9. Middleware vs dependency — which to use
# ---------------------------------------------------------------------------
# MIDDLEWARE when you need to touch EVERY request/response, including 404s and
# routes you don't own: timing, request ids, CORS, compression, body limits.
#
# DEPENDENCY when it is about a specific set of routes and you want the value
# injected, the result cached per request, OpenAPI docs, and test overrides:
# auth, DB sessions, pagination, feature flags.
#
# Middleware cannot: see which endpoint matched before call_next, inject
# values into the endpoint signature, or be overridden in tests.


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="127.0.0.1", port=8000)
