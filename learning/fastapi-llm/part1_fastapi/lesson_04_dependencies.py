"""
LESSON 4 — DEPENDENCY INJECTION
===============================

Run it:  uvicorn lesson_04_dependencies:app --reload

WHAT IT IS
----------
A dependency is just a callable. You declare `x: Annotated[T, Depends(fn)]`
and FastAPI:

  1. inspects `fn`'s own signature (it can have path/query/body params, and
     its own dependencies — recursively),
  2. resolves and calls it BEFORE your endpoint,
  3. passes the return value in as `x`.

That's it. No container, no registry, no decorators on the provider.

WHY IT MATTERS
--------------
It is simultaneously: shared setup, auth, validation, resource lifecycle
(open/close), and — crucially — the *seam* where tests swap real things for
fakes (`app.dependency_overrides`).
"""

from collections.abc import AsyncIterator, Iterator
from contextlib import asynccontextmanager
from typing import Annotated, Any

import httpx
from fastapi import APIRouter, Depends, FastAPI, Header, HTTPException, Query, Request, status
from fastapi.security import APIKeyHeader, HTTPAuthorizationCredentials, HTTPBearer, OAuth2PasswordBearer
from pydantic import BaseModel

app = FastAPI(title="Dependency injection lesson")


# ---------------------------------------------------------------------------
# 1. The simplest dependency: a function returning a value
# ---------------------------------------------------------------------------


def pagination_params(
    page: Annotated[int, Query(ge=1)] = 1,
    per_page: Annotated[int, Query(ge=1, le=100)] = 20,
) -> dict[str, int]:
    return {"limit": per_page, "offset": (page - 1) * per_page}


# Name the alias once, reuse it everywhere. This is the idiomatic style.
Pagination = Annotated[dict[str, int], Depends(pagination_params)]


@app.get("/items")
async def list_items(page: Pagination):
    return {"query": page}


@app.get("/users")
async def list_users(page: Pagination):      # same contract, zero duplication
    return {"query": page}


# Dependencies may be sync or async. A sync one runs in a threadpool, so a
# blocking call inside it will NOT block the event loop — but it does consume
# a worker thread.
async def async_dep() -> str:
    return "from async dep"


@app.get("/async-dep")
async def use_async_dep(v: Annotated[str, Depends(async_dep)]):
    return {"v": v}


# ---------------------------------------------------------------------------
# 2. Sub-dependencies (a dependency tree)
# ---------------------------------------------------------------------------


def get_api_key(x_api_key: Annotated[str | None, Header()] = None) -> str:
    if not x_api_key:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Missing X-API-Key")
    return x_api_key


class CurrentUser(BaseModel):
    id: int
    name: str
    scopes: list[str] = []


def get_current_user(api_key: Annotated[str, Depends(get_api_key)]) -> CurrentUser:
    # In real life: look the key up. Here: a toy mapping.
    if api_key == "admin-key":
        return CurrentUser(id=1, name="admin", scopes=["read", "write", "admin"])
    if api_key == "user-key":
        return CurrentUser(id=2, name="user", scopes=["read"])
    raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid API key")


User = Annotated[CurrentUser, Depends(get_current_user)]


def require_admin(user: User) -> CurrentUser:
    if "admin" not in user.scopes:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Admin only")
    return user


Admin = Annotated[CurrentUser, Depends(require_admin)]


@app.get("/me")
async def me(user: User):
    return user


@app.get("/admin/panel")
async def admin_panel(admin: Admin):
    return {"welcome": admin.name}


# ---------------------------------------------------------------------------
# 3. Dependencies with `yield` — setup and teardown
# ---------------------------------------------------------------------------
# Everything before `yield` runs before the endpoint; everything after runs
# after the response is produced. This is where DB sessions, transactions,
# file handles and locks belong.


class FakeSession:
    def __init__(self) -> None:
        self.closed = False
        self.log: list[str] = []

    def execute(self, sql: str) -> str:
        self.log.append(sql)
        return f"result of {sql}"

    def commit(self) -> None:
        self.log.append("COMMIT")

    def rollback(self) -> None:
        self.log.append("ROLLBACK")

    def close(self) -> None:
        self.closed = True


def get_db() -> Iterator[FakeSession]:
    db = FakeSession()
    try:
        yield db
        db.commit()        # happens only if the endpoint did not raise
    except Exception:
        db.rollback()      # you CAN catch exceptions raised in the endpoint
        raise
    finally:
        db.close()         # always runs


DB = Annotated[FakeSession, Depends(get_db)]


@app.get("/db-read")
async def db_read(db: DB):
    return {"row": db.execute("SELECT 1")}


# Async version — this is what you use with async SQLAlchemy / asyncpg.
async def get_async_db() -> AsyncIterator[FakeSession]:
    db = FakeSession()
    try:
        yield db
    finally:
        db.close()


# ---------------------------------------------------------------------------
# 4. Classes as dependencies
# ---------------------------------------------------------------------------
# `Depends(SomeClass)` calls the class: __init__'s signature is the dependency
# signature, and you get an instance. Good when the dependency has state.


class SearchFilters:
    def __init__(
        self,
        q: str | None = None,
        tag: Annotated[list[str], Query()] = [],
        limit: Annotated[int, Query(le=100)] = 10,
    ) -> None:
        self.q = q
        self.tag = tag
        self.limit = limit

    def as_dict(self) -> dict[str, Any]:
        return {"q": self.q, "tag": self.tag, "limit": self.limit}


# Shorthand: `Depends()` with no argument infers the callable from the type.
@app.get("/search")
async def search(filters: Annotated[SearchFilters, Depends()]):
    return filters.as_dict()


# A *parameterised* dependency: an instance whose __call__ is the dependency.
# This is how you write "configurable" dependencies.
class RequireScope:
    def __init__(self, scope: str) -> None:
        self.scope = scope

    def __call__(self, user: User) -> CurrentUser:
        if self.scope not in user.scopes:
            raise HTTPException(403, f"Missing scope: {self.scope}")
        return user


@app.post("/posts")
async def write_post(user: Annotated[CurrentUser, Depends(RequireScope("write"))]):
    return {"author": user.name}


# ---------------------------------------------------------------------------
# 5. Dependencies that return nothing (pure side effects / guards)
# ---------------------------------------------------------------------------
# Use the `dependencies=[...]` argument when you only care that it RUNS.
# Works at route, router and app level.


async def verify_content_type(request: Request) -> None:
    if request.method in {"POST", "PUT", "PATCH"}:
        ct = request.headers.get("content-type", "")
        if not ct.startswith(("application/json", "multipart/", "application/x-www-form")):
            raise HTTPException(415, "Unsupported Media Type")


async def audit_log(request: Request) -> None:
    print(f"[audit] {request.method} {request.url.path}")


@app.post("/guarded", dependencies=[Depends(verify_content_type), Depends(audit_log)])
async def guarded(payload: dict[str, Any]):
    return {"ok": True}


# Router-level: applies to every route in the router.
secure_router = APIRouter(
    prefix="/secure",
    tags=["secure"],
    dependencies=[Depends(get_current_user)],   # auth for the whole router
)


@secure_router.get("/data")
async def secure_data():
    return {"secret": 42}


app.include_router(secure_router)

# App-level: applies to EVERY route (declare at FastAPI(...) construction):
#     app = FastAPI(dependencies=[Depends(audit_log)])


# ---------------------------------------------------------------------------
# 6. Caching: a dependency is resolved ONCE per request
# ---------------------------------------------------------------------------
# If three things depend on get_current_user, it runs once. Opt out with
# use_cache=False when you genuinely want a fresh value each time.

_counter = {"n": 0}


def counted() -> int:
    _counter["n"] += 1
    return _counter["n"]


@app.get("/cache-demo")
async def cache_demo(
    a: Annotated[int, Depends(counted)],
    b: Annotated[int, Depends(counted)],                   # same -> cached
    c: Annotated[int, Depends(counted, use_cache=False)],  # fresh call
):
    return {"a": a, "b": b, "c": c}   # a == b, c is different


# ---------------------------------------------------------------------------
# 7. Dependencies for shared singletons (the right place for an httpx client)
# ---------------------------------------------------------------------------
# Never create an httpx.AsyncClient per request — you lose connection pooling
# and burn a TCP+TLS handshake every time. Create it once at startup, store it
# on app.state, and hand it out with a dependency.


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    app.state.http = httpx.AsyncClient(timeout=10.0)
    yield
    await app.state.http.aclose()


app.router.lifespan_context = lifespan   # normally: FastAPI(lifespan=lifespan)


def get_http(request: Request) -> httpx.AsyncClient:
    return request.app.state.http


Http = Annotated[httpx.AsyncClient, Depends(get_http)]


@app.get("/client-id")
async def client_id(http: Http):
    return {"client_is_shared": id(http)}   # same id on every request


# ---------------------------------------------------------------------------
# 8. Built-in security dependencies
# ---------------------------------------------------------------------------
# These are dependencies that ALSO register the right securityScheme in
# OpenAPI, so /docs gets an "Authorize" button.

api_key_scheme = APIKeyHeader(name="X-API-Key", auto_error=False)
bearer_scheme = HTTPBearer(auto_error=False)
oauth2_scheme = OAuth2PasswordBearer(tokenUrl="token", auto_error=False)


@app.get("/auth/api-key")
async def auth_api_key(key: Annotated[str | None, Depends(api_key_scheme)]):
    return {"key": key}


@app.get("/auth/bearer")
async def auth_bearer(
    creds: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer_scheme)],
):
    return {"scheme": creds.scheme if creds else None, "token": creds.credentials if creds else None}


@app.get("/auth/oauth2")
async def auth_oauth2(token: Annotated[str | None, Depends(oauth2_scheme)]):
    return {"token": token}


# ---------------------------------------------------------------------------
# 9. Overriding dependencies — why tests are easy
# ---------------------------------------------------------------------------
# app.dependency_overrides maps ORIGINAL CALLABLE -> replacement. See
# lesson_11_testing.py for the full story.
#
#     app.dependency_overrides[get_db] = lambda: FakeSession()
#     ...run tests...
#     app.dependency_overrides.clear()


# ---------------------------------------------------------------------------
# 10. Gotchas worth memorising
# ---------------------------------------------------------------------------
# * A dependency CAN raise HTTPException — that is the normal way to do auth.
# * Teardown code after `yield` runs AFTER the response is generated but
#   BEFORE it is sent for StreamingResponse bodies — so a DB session closed in
#   a dependency is already gone by the time a streaming generator runs.
#   Stream from inside the dependency's scope, or open your own session.
# * Dependency exceptions raised AFTER `yield` cannot change the response —
#   it is already on the wire.
# * `Depends()` in a default value (`db: Session = Depends(get_db)`) is the
#   old style; `Annotated` is the current recommendation and composes better.


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="127.0.0.1", port=8000)
