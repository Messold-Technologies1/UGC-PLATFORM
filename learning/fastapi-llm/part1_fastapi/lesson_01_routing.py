"""
LESSON 1 — ROUTING
==================

Run it:
    uvicorn lesson_01_routing:app --reload
    python lesson_01_routing.py          # same thing, this file runs uvicorn itself

Then open http://127.0.0.1:8000/docs

MENTAL MODEL
------------
FastAPI is a thin, typed layer over Starlette (the ASGI toolkit) + Pydantic
(validation). Three things happen for every request:

    1. ROUTING    — match method + path  -> pick an endpoint function
    2. EXTRACTION — read path/query/header/cookie/body, validate, coerce types
    3. RESPONSE   — serialise the return value to JSON (via response_model)

A "path operation" = one HTTP method + one path + one function.
Everything in this file is step 1 and the path/query half of step 2.
"""

from enum import Enum
from typing import Annotated, Literal

from fastapi import APIRouter, FastAPI, Path, Query, Request, status
from fastapi.responses import RedirectResponse

app = FastAPI(
    title="Routing lesson",
    version="1.0.0",
    description="Every routing feature, one file.",
)

# ---------------------------------------------------------------------------
# 1. The basic path operations
# ---------------------------------------------------------------------------
# One decorator per HTTP method. The decorator registers the function in a
# routing table; the function itself is just a normal (async) callable.


@app.get("/")
async def root():
    return {"hello": "world"}  # dict -> JSONResponse automatically


@app.post("/items", status_code=status.HTTP_201_CREATED)
async def create_item():
    # status_code sets the DEFAULT status for this route (and documents it).
    return {"created": True}


@app.put("/items/{item_id}")
async def replace_item(item_id: int):
    return {"replaced": item_id}


@app.patch("/items/{item_id}")
async def patch_item(item_id: int):
    return {"patched": item_id}


@app.delete("/items/{item_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_item(item_id: int):
    # 204 means "no body". Return None, not {}.
    return None


@app.head("/items")
async def head_items():
    return None


@app.options("/items")
async def options_items():
    return None


# You can also register several methods at once. Note: this emits a
# "Duplicate Operation ID" warning because OpenAPI wants one id per
# method+path — pass `operation_id=` or just write two decorators if you care
# about clean generated clients.
@app.api_route("/ping", methods=["GET", "POST"])
async def ping():
    return {"pong": True}


# ---------------------------------------------------------------------------
# 2. Path parameters
# ---------------------------------------------------------------------------
# The {name} in the path must match an argument name. The type annotation is
# the converter + validator: `item_id: int` means "/items/abc" -> 422, and the
# function receives a real int, not a string.


@app.get("/users/{user_id}")
async def get_user(user_id: int):
    return {"user_id": user_id, "type": type(user_id).__name__}  # -> "int"


# Validation/metadata on a path param: use Annotated[..., Path(...)].
# Annotated is the modern style — the type stays the type, the extras ride along.
@app.get("/articles/{slug}")
async def get_article(
    slug: Annotated[str, Path(min_length=3, max_length=50, pattern=r"^[a-z0-9-]+$")],
):
    return {"slug": slug}


@app.get("/scores/{score}")
async def get_score(score: Annotated[int, Path(ge=0, le=100, description="0-100")]):
    return {"score": score}


# An Enum gives you a closed set of values + a dropdown in /docs.
class ModelName(str, Enum):
    opus = "opus"
    sonnet = "sonnet"
    haiku = "haiku"


@app.get("/models/{name}")
async def get_model(name: ModelName):
    if name is ModelName.opus:
        return {"tier": "most capable"}
    return {"tier": "fast"}


# The `path` converter captures slashes. Needed for file-like paths.
@app.get("/files/{file_path:path}")
async def read_file(file_path: str):
    return {"file_path": file_path}  # /files/a/b/c.txt -> "a/b/c.txt"


# ---------------------------------------------------------------------------
# 3. ROUTE ORDER MATTERS  (classic beginner bug)
# ---------------------------------------------------------------------------
# Routes are matched top-to-bottom, first match wins. A literal path must be
# declared BEFORE the parameterised one that would also match it.


@app.get("/orders/summary")  # declared first -> wins
async def order_summary():
    return {"summary": True}


@app.get("/orders/{order_id}")  # would otherwise swallow "summary"
async def get_order(order_id: int):
    return {"order_id": order_id}


# ---------------------------------------------------------------------------
# 4. Query parameters
# ---------------------------------------------------------------------------
# Any function argument NOT in the path and NOT a Pydantic model becomes a
# query parameter.
#
#   no default            -> required
#   default value         -> optional
#   `| None` + default None -> optional and nullable


@app.get("/search")
async def search(
    q: str,                                  # required:  ?q=cats
    limit: int = 10,                         # optional with default
    offset: int = 0,
    sort: str | None = None,                 # optional, may be absent
    active: bool = True,                     # "1", "true", "yes", "on" -> True
):
    return {"q": q, "limit": limit, "offset": offset, "sort": sort, "active": active}


# Validation + docs via Query(). `alias` lets the wire name differ from the
# Python name (e.g. a reserved word or kebab-case).
@app.get("/search2")
async def search2(
    q: Annotated[str, Query(min_length=2, max_length=50, description="Search text")],
    page: Annotated[int, Query(ge=1)] = 1,
    per_page: Annotated[int, Query(ge=1, le=100, alias="per-page")] = 20,
    legacy: Annotated[str | None, Query(deprecated=True)] = None,
    secret: Annotated[str | None, Query(include_in_schema=False)] = None,
):
    return {"q": q, "page": page, "per_page": per_page}


# Repeated query params -> a list:  ?tag=a&tag=b
@app.get("/posts")
async def list_posts(
    tag: Annotated[list[str], Query()] = [],
    status_: Annotated[Literal["draft", "published"], Query(alias="status")] = "published",
):
    return {"tags": tag, "status": status_}


# ---------------------------------------------------------------------------
# 5. The raw Request object
# ---------------------------------------------------------------------------
# Escape hatch for anything FastAPI does not model: client IP, raw body,
# arbitrary headers, the ASGI scope. Adding `request: Request` never conflicts
# with the other parameters.


@app.get("/whoami")
async def whoami(request: Request):
    return {
        "client": request.client.host if request.client else None,
        "method": request.method,
        "url": str(request.url),
        "path_params": request.path_params,
        "query_params": dict(request.query_params),
        "user_agent": request.headers.get("user-agent"),
    }


# ---------------------------------------------------------------------------
# 6. URL generation and redirects
# ---------------------------------------------------------------------------
# `name=` gives a route a stable name you can reverse-resolve, so you never
# hardcode a URL string.


@app.get("/legacy-user/{user_id}")
async def legacy_user(user_id: int, request: Request):
    target = request.url_for("get_user_named", user_id=user_id)
    return RedirectResponse(url=str(target), status_code=status.HTTP_308_PERMANENT_REDIRECT)


@app.get("/u/{user_id}", name="get_user_named")
async def get_user_named(user_id: int):
    return {"user_id": user_id}


# ---------------------------------------------------------------------------
# 7. APIRouter — how real apps are split up
# ---------------------------------------------------------------------------
# A router is a mini-app you can mount under a prefix. In a real project each
# router lives in its own module (routers/users.py, routers/items.py, ...).

users_router = APIRouter(
    prefix="/api/v1/users",          # prefix must NOT end with "/"
    tags=["users"],                  # groups them in /docs
    responses={404: {"description": "User not found"}},  # documented on every route here
)


@users_router.get("")                # -> GET /api/v1/users
async def list_users():
    return [{"id": 1}, {"id": 2}]


@users_router.get("/{user_id}")      # -> GET /api/v1/users/1
async def router_get_user(user_id: int):
    return {"id": user_id}


# Routers can include routers (nesting).
admin_router = APIRouter(prefix="/admin", tags=["admin"])


@admin_router.get("/stats")
async def admin_stats():
    return {"users": 2}


users_router.include_router(admin_router)  # -> GET /api/v1/users/admin/stats

app.include_router(users_router)

# You can also add a prefix at include-time, which is how you do versioning:
v2 = APIRouter(tags=["v2"])


@v2.get("/users")
async def v2_users():
    return {"version": 2}


app.include_router(v2, prefix="/api/v2")


# ---------------------------------------------------------------------------
# 8. Path-operation metadata (this is what fills your OpenAPI docs)
# ---------------------------------------------------------------------------


@app.get(
    "/documented",
    summary="Short one-liner shown in the docs list",
    description="Longer description. If omitted, the **docstring** is used (markdown allowed).",
    response_description="What a 200 means here",
    tags=["misc"],
    operation_id="documented_endpoint",   # stable id for client generators
    deprecated=False,
    include_in_schema=True,               # False = hidden from /docs and /openapi.json
    responses={                            # extra documented responses
        404: {"description": "Not found"},
        429: {"description": "Rate limited"},
    },
)
async def documented():
    """This docstring becomes the description when `description=` is absent."""
    return {"ok": True}


# ---------------------------------------------------------------------------
# 9. Mounting a whole sub-application
# ---------------------------------------------------------------------------
# `mount` delegates an entire path prefix to another ASGI app. It has its own
# docs, its own middleware. Used for static files, or a legacy WSGI app.

sub = FastAPI(title="Sub app")


@sub.get("/info")
async def sub_info():
    return {"sub": True}


app.mount("/sub", sub)      # -> GET /sub/info, docs at /sub/docs


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="127.0.0.1", port=8000)
