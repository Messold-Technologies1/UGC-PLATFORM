# Cheatsheet

For when you know the concept and want the syntax.

---

## FastAPI

### Parameter sources

```python
from typing import Annotated
from fastapi import Path, Query, Header, Cookie, Body, Form, File, Depends

async def ep(
    item_id: Annotated[int, Path(ge=1)],                    # /items/{item_id}
    q: Annotated[str | None, Query(max_length=50)] = None,  # ?q=
    tag: Annotated[list[str], Query()] = [],                # ?tag=a&tag=b
    x_token: Annotated[str | None, Header()] = None,        # X-Token
    session: Annotated[str | None, Cookie()] = None,
    body: ItemIn,                                           # JSON body
    weight: Annotated[int, Body(embed=True)] = 1,           # forced into body
    name: Annotated[str, Form()] = "",                      # form-encoded
    upload: Annotated[UploadFile, File()] = None,
    db: Annotated[Session, Depends(get_db)] = None,
): ...
```

Resolution rule: in the path → path param; Pydantic model → body;
explicitly declared → that source; otherwise scalar → query param.

### Route declaration

```python
@app.get("/x", status_code=201, response_model=Out, tags=["a"],
         summary="...", deprecated=False, include_in_schema=True,
         operation_id="get_x", responses={404: {"model": ErrorOut}},
         response_model_exclude_unset=True,
         dependencies=[Depends(guard)])
```

`@app.api_route("/x", methods=["GET", "POST"])` registers several at once.
Literal paths must be declared **before** parameterised ones that would match.

### Routers

```python
r = APIRouter(prefix="/api/v1", tags=["v1"], dependencies=[Depends(auth)],
              responses={404: {"description": "Not found"}})
r.include_router(sub)              # nesting
app.include_router(r, prefix="/x") # prefix at include time
app.mount("/sub", other_asgi_app)  # whole sub-application
```

### Dependencies

```python
Pagination = Annotated[dict, Depends(page_params)]      # name it once, reuse

def get_db() -> Iterator[Session]:     # yield = setup/teardown
    db = Session()
    try:
        yield db
        db.commit()
    except Exception:
        db.rollback(); raise
    finally:
        db.close()

Depends(SomeClass)                      # class: __init__ is the signature
Depends()                               # infer the callable from the type
Depends(fn, use_cache=False)            # opt out of per-request caching
Security(get_user, scopes=["write"])    # Depends + OAuth2 scopes
app.dependency_overrides[get_db] = fake # the test seam
```

### Responses

```python
return {"a": 1}                                  # -> JSONResponse
return JSONResponse(content, status_code=201, headers={...})
return HTMLResponse(...) / PlainTextResponse(...) / FileResponse(path)
return RedirectResponse("/", status_code=307)
return StreamingResponse(agen(), media_type="text/event-stream")

async def ep(response: Response):     # mutate without losing response_model
    response.headers["X-Total"] = "42"
    response.set_cookie("s", v, httponly=True, secure=True, samesite="lax")
```

### Errors

```python
raise HTTPException(404, "Not found", headers={"X-Code": "E1"})

@app.exception_handler(MyError)                 # subclasses match too
@app.exception_handler(RequestValidationError)  # reshape the 422 body
@app.exception_handler(StarletteHTTPException)  # catch framework 404s too
@app.exception_handler(Exception)               # catch-all (re-raises after)
```

### Middleware

```python
@app.middleware("http")
async def mw(request: Request, call_next):
    response = await call_next(request)
    return response

app.add_middleware(CORSMiddleware, allow_origins=[...], allow_credentials=True)
app.add_middleware(GZipMiddleware, minimum_size=1000)
# LAST added runs FIRST. Add CORS last so error responses get CORS headers.
```

### Lifespan

```python
@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[dict]:
    client = httpx.AsyncClient()
    yield {"client": client}          # merged into request.state
    await client.aclose()

app = FastAPI(lifespan=lifespan)
```

### SSE frame

```
event: token          (optional, default "message")
id: 17                (optional, echoed back as Last-Event-ID)
retry: 3000           (optional, reconnect ms)
data: {"text":"Hi"}   (repeat for multi-line; joined with \n)
                      <- MANDATORY blank line
```

`: comment\n\n` is a keepalive. Headers: `Cache-Control: no-cache, no-transform`,
`X-Accel-Buffering: no`.

### Testing

```python
with TestClient(app) as c:        # `with` -> lifespan runs
    c.get("/x"); c.post("/x", json={}); c.stream("GET", "/sse")
    c.websocket_connect("/ws")

async with httpx.AsyncClient(transport=ASGITransport(app=app),
                             base_url="http://test") as ac: ...
```

---

## Pydantic v2

```python
class M(BaseModel):
    model_config = ConfigDict(populate_by_name=True, extra="forbid",
                              str_strip_whitespace=True, frozen=False,
                              from_attributes=True, strict=False)

    a: Annotated[int, Field(ge=0, le=100, description="...", examples=[1])]
    b: Annotated[str, Field(min_length=1, max_length=50, pattern=r"^x")]
    c: Annotated[UUID, Field(default_factory=uuid4)]
    d: Annotated[int, Field(alias="dField")]
    e: list[str] = []            # mutable defaults are safe here

    @field_validator("b", mode="before")      # "before" = raw input
    @classmethod
    def norm(cls, v): return v.strip()

    @model_validator(mode="after")            # cross-field rules
    def check(self) -> Self: ...

    @computed_field
    @property
    def total(self) -> int: ...

    @field_serializer("c")
    def ser(self, v, _info) -> str: ...
```

```python
M.model_validate(obj) / model_validate_json(s)
m.model_dump(by_alias=True, exclude_unset=True, exclude_none=True,
             exclude_defaults=True, include={"a"}, exclude={"b"}, mode="json")
M.model_json_schema()
TypeAdapter(list[M]).validate_python(data)
```

---

## The Messages API over raw httpx

### Request

```http
POST https://api.anthropic.com/v1/messages
content-type: application/json
x-api-key: sk-ant-...            (or: Authorization: Bearer <oauth token>)
anthropic-version: 2026-10-21
anthropic-beta: feature-2026-01-01   (only for betas)
```

```jsonc
{
  "model": "claude-opus-5-5",            // required
  "max_tokens": 16000,                   // required; ~64000 when streaming
  "messages": [                          // required; starts with user, alternates
    {"role": "user", "content": "..."},  // string, or a list of content blocks
    {"role": "assistant", "content": [ ...blocks... ]}
  ],
  "system": "..." ,                      // TOP-LEVEL, not a message
  "stream": true,
  "stop_sequences": ["\n\nHuman:"],
  "metadata": {"user_id": "opaque-id"},
  "tools": [{"name": "t", "description": "...", "strict": true,
             "input_schema": {"type": "object", "properties": {},
                              "required": [], "additionalProperties": false}}],
  "tool_choice": {"type": "auto"},       // "auto" | "none"  ("any"/"tool" -> 400)
  "thinking": {"type": "adaptive", "display": "summarized"},
  "output_config": {
    "effort": "low|medium|high|xhigh|max",
    "format": {"type": "json_schema", "schema": { }}
  },
  "speed": "fast"
}
```

**Rejected on API version `2026-10-21`:** `temperature`, `top_p`, `top_k`,
`budget_tokens`, a `{"role":"system"}` message, a trailing assistant prefill.

### Response

```jsonc
{
  "id": "msg_...", "type": "message", "role": "assistant", "model": "...",
  "content": [ {"type":"text","text":"..."},
               {"type":"thinking","thinking":"...","signature":"..."},
               {"type":"tool_use","id":"toolu_...","name":"...","input":{}} ],
  "stop_reason": "end_turn|max_tokens|tool_use|refusal|pause_turn",
  "stop_details": {"type":"refusal","category":"..."},   // ONLY on a refusal
  "usage": {"input_tokens":25,"output_tokens":12,
            "cache_creation_input_tokens":0,"cache_read_input_tokens":0}
}
```

### Stream events

```
message_start        -> message shell; usage.input_tokens is final
content_block_start  -> index, {"type":"text"} or {"type":"tool_use"}
content_block_delta  -> text_delta{text} | input_json_delta{partial_json}
                        | thinking_delta{thinking} | signature_delta{signature}
content_block_stop
message_delta        -> delta.stop_reason + FINAL usage.output_tokens
message_stop
ping                 -> ignore
error                -> handle; HTTP was already 200
```

### Other endpoints

```
POST /v1/messages/count_tokens  {model, messages, system, tools} -> {input_tokens}
GET  /v1/models  /  GET /v1/models/{id}   -> max_input_tokens, max_tokens, capabilities
POST /v1/messages/batches                 -> 50% price, async
POST /v1/files                            -> file_id for document/image blocks
```

### Status codes

| Code | Type | Retry? |
|------|------|--------|
| 400 | `invalid_request_error` | never |
| 401 | `authentication_error` | never |
| 402 | `billing_error` | never |
| 403 | `permission_error` | never |
| 404 | `not_found_error` | never |
| 413 | `request_too_large` | never |
| 429 | `rate_limit_error` | **yes** — honour `retry-after`; **not** if `error_code == "enforced_spend_limit_reached"` |
| 500 | `api_error` | yes |
| 504 | `timeout_error` | yes |
| 529 | `overloaded_error` | yes, back off harder |

### Headers on every response

```
request-id                                     <- log this always
anthropic-ratelimit-requests-limit/-remaining/-reset
anthropic-ratelimit-input-tokens-limit/-remaining/-reset
anthropic-ratelimit-output-tokens-limit/-remaining/-reset
retry-after                                    <- only on a 429
```

### Prompt caching

Render order is `tools` → `system` → `messages`; it is a **prefix match**.

```jsonc
"system": [
  {"type": "text", "text": "<big stable prompt>",
   "cache_control": {"type": "ephemeral"}}      // or {"type":"ephemeral","ttl":"1h"}
]
```

Max 4 breakpoints. Verify with `usage.cache_read_input_tokens`.

### httpx

```python
httpx.AsyncClient(
    base_url=..., headers=...,
    timeout=httpx.Timeout(connect=5, read=120, write=30, pool=10),
    limits=httpx.Limits(max_connections=100, max_keepalive_connections=20),
    transport=httpx.MockTransport(handler),      # tests
    event_hooks={"request": [...], "response": [...]},
)

async with client.stream("POST", url, json=body) as r:
    if r.status_code >= 400:
        await r.aread()           # MUST read before .text on a stream
    async for line in r.aiter_lines(): ...
```

Exceptions: `HTTPError` → {`RequestError` → {`TimeoutException` → {`ConnectTimeout`,
`ReadTimeout`, `WriteTimeout`, `PoolTimeout`}, `ConnectError`, `RemoteProtocolError`},
`HTTPStatusError`}.
