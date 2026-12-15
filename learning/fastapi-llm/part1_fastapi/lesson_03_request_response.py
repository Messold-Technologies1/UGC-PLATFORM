"""
LESSON 3 — REQUEST BODIES & RESPONSES
=====================================

Run it:  uvicorn lesson_03_request_response:app --reload

HOW FASTAPI DECIDES WHAT A PARAMETER IS
---------------------------------------
For every argument of your endpoint function:

  1. name appears in the path  ............ path parameter
  2. type is a Pydantic model / dataclass . request BODY (JSON)
  3. declared with Header/Cookie/Form/File  that source
  4. type is a scalar (int/str/bool/...) .. query parameter
  5. type is Request/Response/BackgroundTasks/Depends -> special

Override any of it explicitly with Path(), Query(), Header(), Cookie(),
Body(), Form(), File().
"""

from datetime import datetime
from typing import Annotated, Any

from fastapi import (
    Body,
    Cookie,
    Depends,
    FastAPI,
    File,
    Form,
    Header,
    Response,
    UploadFile,
    status,
)
from fastapi.encoders import jsonable_encoder
from fastapi.responses import (
    FileResponse,
    HTMLResponse,
    JSONResponse,
    ORJSONResponse,
    PlainTextResponse,
    RedirectResponse,
)
from pydantic import BaseModel, ConfigDict, Field

app = FastAPI(title="Request/Response lesson")


# ---------------------------------------------------------------------------
# 1. JSON body from a Pydantic model
# ---------------------------------------------------------------------------


class Item(BaseModel):
    name: str
    price: float = Field(gt=0)
    tags: list[str] = []
    model_config = ConfigDict(
        json_schema_extra={"examples": [{"name": "Widget", "price": 9.99, "tags": ["new"]}]}
    )


@app.post("/items")
async def create_item(item: Item):
    # `item` is already validated. A bad body never reaches this line — the
    # client gets a 422 with a per-field error list.
    return {"received": item.model_dump(), "with_tax": item.price * 1.2}


# ---------------------------------------------------------------------------
# 2. Body + path + query together
# ---------------------------------------------------------------------------


@app.put("/items/{item_id}")
async def update_item(
    item_id: int,                      # path
    item: Item,                        # body
    dry_run: bool = False,             # query
):
    return {"item_id": item_id, "dry_run": dry_run, "item": item}


# ---------------------------------------------------------------------------
# 3. Several body parameters -> FastAPI nests them by key
# ---------------------------------------------------------------------------
# Body shape becomes: {"item": {...}, "user": {...}, "priority": 3}


class UserRef(BaseModel):
    id: int
    name: str


@app.post("/orders")
async def create_order(
    item: Item,
    user: UserRef,
    priority: Annotated[int, Body(ge=1, le=5)] = 3,   # singular value forced into the body
):
    return {"item": item, "user": user, "priority": priority}


# With ONE model you can force the same nesting with embed=True:
# body becomes {"item": {...}} instead of {...}
@app.post("/items-embedded")
async def create_item_embedded(item: Annotated[Item, Body(embed=True)]):
    return item


# ---------------------------------------------------------------------------
# 4. Raw / arbitrary JSON bodies
# ---------------------------------------------------------------------------


@app.post("/raw-json")
async def raw_json(payload: dict[str, Any]):
    return {"keys": list(payload)}


@app.post("/list-body")
async def list_body(items: list[Item]):
    return {"count": len(items)}


# ---------------------------------------------------------------------------
# 5. Headers and cookies
# ---------------------------------------------------------------------------
# Header() auto-converts snake_case -> kebab-case: `user_agent` reads
# "User-Agent". Pass convert_underscores=False to stop that.


@app.get("/headers")
async def read_headers(
    user_agent: Annotated[str | None, Header()] = None,
    x_request_id: Annotated[str | None, Header()] = None,
    accept_language: Annotated[list[str], Header()] = [],   # repeated header -> list
    session: Annotated[str | None, Cookie()] = None,
):
    return {
        "user_agent": user_agent,
        "x_request_id": x_request_id,
        "accept_language": accept_language,
        "session_cookie": session,
    }


# ---------------------------------------------------------------------------
# 6. Forms and file uploads  (needs `python-multipart`)
# ---------------------------------------------------------------------------
# A route is either JSON or form-encoded — you cannot mix Body() and Form().


@app.post("/login")
async def login(
    username: Annotated[str, Form()],
    password: Annotated[str, Form()],
):
    return {"username": username}


@app.post("/upload")
async def upload(
    file: Annotated[UploadFile, File(description="A file")],
    note: Annotated[str, Form()] = "",
):
    # UploadFile is a SpooledTemporaryFile: small files in RAM, big ones on
    # disk. Its methods are async — always await them.
    head = await file.read(64)
    await file.seek(0)
    return {
        "filename": file.filename,
        "content_type": file.content_type,
        "size_of_head": len(head),
        "note": note,
    }


@app.post("/upload-many")
async def upload_many(files: list[UploadFile]):
    return [{"name": f.filename} for f in files]


# `bytes` instead of UploadFile reads the WHOLE file into memory. Fine for
# small files, a memory bomb for large ones.
@app.post("/upload-bytes")
async def upload_bytes(file: Annotated[bytes, File()]):
    return {"size": len(file)}


# ---------------------------------------------------------------------------
# 7. response_model — the output contract
# ---------------------------------------------------------------------------
# response_model does three jobs:
#   - documents the response in OpenAPI
#   - VALIDATES your return value
#   - FILTERS it: fields not on the model are dropped (your safety net)


class UserIn(BaseModel):
    email: str
    password: str


class UserOut(BaseModel):
    email: str
    created_at: datetime


@app.post("/users", response_model=UserOut, status_code=status.HTTP_201_CREATED)
async def create_user(user: UserIn):
    # Returning the password here is harmless: response_model strips it.
    return {
        "email": user.email,
        "password": user.password,          # dropped
        "created_at": datetime.now(),
    }


# The modern alternative: just annotate the return type.
@app.get("/users/me")
async def me() -> UserOut:
    return UserOut(email="a@b.com", created_at=datetime.now())


# response_model=None disables the whole mechanism (needed when you return a
# Response object from a function with a non-Response return annotation).
@app.get("/passthrough", response_model=None)
async def passthrough() -> Response | dict:
    return {"ok": True}


# ---------------------------------------------------------------------------
# 8. response_model_exclude_unset / _none / _defaults
# ---------------------------------------------------------------------------


class Profile(BaseModel):
    name: str
    bio: str | None = None
    theme: str = "light"


@app.get("/profile-full", response_model=Profile)
async def profile_full():
    return Profile(name="Ada")           # -> {"name":"Ada","bio":null,"theme":"light"}


@app.get("/profile-lean", response_model=Profile, response_model_exclude_unset=True)
async def profile_lean():
    return Profile(name="Ada")           # -> {"name":"Ada"}


@app.get("/profile-no-none", response_model=Profile, response_model_exclude_none=True)
async def profile_no_none():
    return Profile(name="Ada")           # -> {"name":"Ada","theme":"light"}


@app.get(
    "/profile-subset",
    response_model=Profile,
    response_model_include={"name"},     # or response_model_exclude={"bio"}
)
async def profile_subset():
    return Profile(name="Ada", bio="hi")


# ---------------------------------------------------------------------------
# 9. Returning Response objects directly
# ---------------------------------------------------------------------------
# When you return a Response subclass, FastAPI does NOT touch it: no
# response_model, no serialisation. You are in full control.


@app.get("/html", response_class=HTMLResponse)
async def html():
    return "<h1>Hello</h1>"


@app.get("/text", response_class=PlainTextResponse)
async def text():
    return "plain text"


# NOTE: in current FastAPI, ORJSONResponse is DEPRECATED. When a return type
# or response_model is set, FastAPI already serialises straight to JSON bytes
# via Pydantic, which is faster. Only reach for it on untyped routes in an
# older version.
@app.get("/fast-json", response_class=ORJSONResponse)
async def fast_json():
    return {"big": list(range(10))}


@app.get("/fast-json-modern")
async def fast_json_modern() -> dict[str, list[int]]:
    return {"big": list(range(10))}     # this is the fast path now


@app.get("/custom-json")
async def custom_json():
    return JSONResponse(
        content={"ok": True},
        status_code=201,
        headers={"X-Custom": "yes"},
    )


@app.get("/go-home")
async def go_home():
    return RedirectResponse("/", status_code=status.HTTP_307_TEMPORARY_REDIRECT)


@app.get("/download")
async def download():
    return FileResponse(__file__, media_type="text/x-python", filename="lesson.py")


# ---------------------------------------------------------------------------
# 10. Mutating the response without giving up response_model
# ---------------------------------------------------------------------------
# Declare `response: Response` and set headers/cookies/status on it. You still
# return a normal object, so response_model keeps working.


@app.get("/with-headers", response_model=Profile)
async def with_headers(response: Response):
    response.headers["X-Total-Count"] = "42"
    response.set_cookie("session", "abc123", httponly=True, samesite="lax", max_age=3600)
    response.status_code = status.HTTP_200_OK
    return Profile(name="Ada")


@app.post("/logout")
async def logout(response: Response):
    response.delete_cookie("session")
    return {"ok": True}


# ---------------------------------------------------------------------------
# 11. jsonable_encoder — turn anything into JSON-safe primitives
# ---------------------------------------------------------------------------
# Useful when you must hand data to something that only speaks dicts
# (a Redis client, a Mongo driver, a log line).


@app.get("/encoded")
async def encoded():
    data = {"when": datetime.now(), "profile": Profile(name="Ada")}
    safe = jsonable_encoder(data)        # datetime -> isoformat str, model -> dict
    return {"type": type(safe["when"]).__name__, "safe": safe}


# ---------------------------------------------------------------------------
# 12. Documenting extra responses properly
# ---------------------------------------------------------------------------


class ErrorBody(BaseModel):
    detail: str


@app.get(
    "/maybe",
    response_model=Profile,
    responses={
        404: {"model": ErrorBody, "description": "Not found"},
        429: {
            "description": "Rate limited",
            "content": {"application/json": {"example": {"detail": "slow down"}}},
            "headers": {"Retry-After": {"schema": {"type": "integer"}}},
        },
    },
)
async def maybe(found: bool = True):
    if not found:
        return JSONResponse({"detail": "Not found"}, status_code=404)
    return Profile(name="Ada")


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="127.0.0.1", port=8000)
