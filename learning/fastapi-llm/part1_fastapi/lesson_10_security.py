"""
LESSON 10 — SECURITY & AUTH
===========================

Run it:  uvicorn lesson_10_security:app --reload   then use /docs "Authorize"

Covers: API keys, HTTP Basic, Bearer/JWT, OAuth2 password flow, scopes,
refresh tokens, password hashing, CORS/CSRF notes, rate limiting.

PRINCIPLE
---------
Authentication is just a dependency that returns a user or raises 401.
Authorisation is just a dependency that takes a user and raises 403.
FastAPI's `fastapi.security` classes add one extra thing: they register the
scheme in OpenAPI so /docs grows an Authorize button.
"""

import hashlib
import hmac
import os
import secrets
import time
from datetime import datetime, timedelta, timezone
from typing import Annotated

import jwt  # PyJWT
from fastapi import Depends, FastAPI, HTTPException, Request, Response, status
from fastapi.security import (
    APIKeyHeader,
    HTTPAuthorizationCredentials,
    HTTPBasic,
    HTTPBasicCredentials,
    HTTPBearer,
    OAuth2PasswordBearer,
    OAuth2PasswordRequestForm,
    SecurityScopes,
)
from fastapi import Security
from pydantic import BaseModel

app = FastAPI(title="Security lesson")

# HS256 needs >= 32 bytes of key or PyJWT warns (RFC 7518 3.2).
# Generate one with: python -c "import secrets;print(secrets.token_urlsafe(48))"
SECRET_KEY = os.getenv("APP_SECRET_KEY", "dev-only-change-me-" + "0" * 32)
ALGORITHM = "HS256"
ACCESS_TTL = timedelta(minutes=15)
REFRESH_TTL = timedelta(days=30)


# ---------------------------------------------------------------------------
# 1. Password hashing
# ---------------------------------------------------------------------------
# NEVER store a plaintext password, and never use a plain hash (sha256) — it
# is far too fast to brute force. Use a slow KDF: bcrypt/argon2 in production
# (`pip install "passlib[bcrypt]"` or `argon2-cffi`). Below is stdlib PBKDF2
# so this file runs with no extra deps.


def hash_password(password: str, *, iterations: int = 390_000) -> str:
    salt = secrets.token_bytes(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, iterations)
    return f"pbkdf2_sha256${iterations}${salt.hex()}${dk.hex()}"


def verify_password(password: str, stored: str) -> bool:
    try:
        _, iters, salt_hex, hash_hex = stored.split("$")
        dk = hashlib.pbkdf2_hmac("sha256", password.encode(), bytes.fromhex(salt_hex), int(iters))
    except (ValueError, TypeError):
        return False
    # compare_digest: constant time, so you don't leak the hash via timing
    return hmac.compare_digest(dk.hex(), hash_hex)


FAKE_USERS: dict[str, dict] = {
    "ada": {
        "username": "ada",
        "hashed_password": hash_password("secret123"),
        "scopes": ["chat:read", "chat:write"],
        "disabled": False,
    },
    "root": {
        "username": "root",
        "hashed_password": hash_password("rootpass"),
        "scopes": ["chat:read", "chat:write", "admin"],
        "disabled": False,
    },
}


# ---------------------------------------------------------------------------
# 2. API key in a header (service-to-service)
# ---------------------------------------------------------------------------

api_key_header = APIKeyHeader(name="X-API-Key", auto_error=False)
VALID_KEYS = {"svc-key-1": "billing-service"}


async def require_api_key(key: Annotated[str | None, Security(api_key_header)]) -> str:
    # compare_digest against every key avoids a timing oracle for short keys
    for candidate, owner in VALID_KEYS.items():
        if key and hmac.compare_digest(key, candidate):
            return owner
    raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid API key")


@app.get("/svc/ping")
async def svc_ping(owner: Annotated[str, Depends(require_api_key)]):
    return {"caller": owner}


# ---------------------------------------------------------------------------
# 3. HTTP Basic
# ---------------------------------------------------------------------------

basic = HTTPBasic(auto_error=False)


@app.get("/basic")
async def basic_auth(creds: Annotated[HTTPBasicCredentials | None, Depends(basic)]):
    if creds is None or creds.username not in FAKE_USERS:
        raise HTTPException(401, "Unauthorized", headers={"WWW-Authenticate": "Basic"})
    user = FAKE_USERS[creds.username]
    if not verify_password(creds.password, user["hashed_password"]):
        raise HTTPException(401, "Unauthorized", headers={"WWW-Authenticate": "Basic"})
    return {"user": creds.username}


# ---------------------------------------------------------------------------
# 4. JWT: minting and verifying
# ---------------------------------------------------------------------------
# A JWT is base64(header).base64(payload).signature — the payload is READABLE
# by anyone. Never put secrets in it. It cannot be revoked before expiry,
# which is why access tokens are short-lived and refresh tokens are stored.


class TokenPair(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"
    expires_in: int


def make_token(sub: str, scopes: list[str], ttl: timedelta, kind: str) -> str:
    now = datetime.now(timezone.utc)
    payload = {
        "sub": sub,
        "scopes": scopes,
        "type": kind,            # distinguish access vs refresh
        "iat": now,
        "exp": now + ttl,
        "jti": secrets.token_urlsafe(8),   # id, for a revocation list
        "iss": "lesson-10",
    }
    return jwt.encode(payload, SECRET_KEY, algorithm=ALGORITHM)


def decode_token(token: str, *, expect: str) -> dict:
    try:
        payload = jwt.decode(
            token,
            SECRET_KEY,
            algorithms=[ALGORITHM],   # ALWAYS pin the algorithm (alg=none attack)
            issuer="lesson-10",
            options={"require": ["exp", "sub"]},
        )
    except jwt.ExpiredSignatureError:
        raise HTTPException(401, "Token expired", headers={"WWW-Authenticate": "Bearer"})
    except jwt.InvalidTokenError:
        raise HTTPException(401, "Invalid token", headers={"WWW-Authenticate": "Bearer"})
    if payload.get("type") != expect:
        raise HTTPException(401, f"Expected a {expect} token")
    return payload


# ---------------------------------------------------------------------------
# 5. OAuth2 password flow + scopes
# ---------------------------------------------------------------------------
# `scopes=` here is what populates the checkbox list in /docs.

oauth2_scheme = OAuth2PasswordBearer(
    tokenUrl="token",
    scopes={
        "chat:read": "Read conversations",
        "chat:write": "Send messages",
        "admin": "Administer everything",
    },
)


class User(BaseModel):
    username: str
    scopes: list[str] = []
    disabled: bool = False


@app.post("/token", response_model=TokenPair)
async def login(form: Annotated[OAuth2PasswordRequestForm, Depends()]):
    # OAuth2PasswordRequestForm reads form fields: username, password,
    # scope (space-separated), grant_type, client_id, client_secret.
    record = FAKE_USERS.get(form.username)
    if not record or not verify_password(form.password, record["hashed_password"]):
        # Same message for both cases: don't leak which usernames exist.
        raise HTTPException(401, "Incorrect username or password",
                            headers={"WWW-Authenticate": "Bearer"})

    requested = form.scopes or record["scopes"]
    granted = [s for s in requested if s in record["scopes"]]   # never grant more
    return TokenPair(
        access_token=make_token(form.username, granted, ACCESS_TTL, "access"),
        refresh_token=make_token(form.username, granted, REFRESH_TTL, "refresh"),
        expires_in=int(ACCESS_TTL.total_seconds()),
    )


@app.post("/token/refresh", response_model=TokenPair)
async def refresh(refresh_token: str):
    payload = decode_token(refresh_token, expect="refresh")
    # Production: check payload["jti"] against a revocation store, and rotate
    # (issue a new refresh token, invalidate the old one).
    sub, scopes = payload["sub"], payload.get("scopes", [])
    return TokenPair(
        access_token=make_token(sub, scopes, ACCESS_TTL, "access"),
        refresh_token=make_token(sub, scopes, REFRESH_TTL, "refresh"),
        expires_in=int(ACCESS_TTL.total_seconds()),
    )


async def get_current_user(
    security_scopes: SecurityScopes,                 # injected: what this route asked for
    token: Annotated[str, Depends(oauth2_scheme)],
) -> User:
    payload = decode_token(token, expect="access")
    record = FAKE_USERS.get(payload["sub"])
    if record is None:
        raise HTTPException(401, "Unknown user")
    user = User(username=record["username"], scopes=payload.get("scopes", []),
                disabled=record["disabled"])
    if user.disabled:
        raise HTTPException(400, "Inactive user")

    for scope in security_scopes.scopes:
        if scope not in user.scopes:
            raise HTTPException(
                status.HTTP_403_FORBIDDEN,
                f"Not enough permissions; need '{scope}'",
                headers={"WWW-Authenticate": f'Bearer scope="{security_scopes.scope_str}"'},
            )
    return user


# `Security(...)` is `Depends(...)` plus a scopes list.
CurrentUser = Annotated[User, Security(get_current_user)]
ChatWriter = Annotated[User, Security(get_current_user, scopes=["chat:write"])]
AdminUser = Annotated[User, Security(get_current_user, scopes=["admin"])]


@app.get("/users/me")
async def read_me(user: CurrentUser):
    return user


@app.post("/chat")
async def post_chat(user: ChatWriter):
    return {"sent_by": user.username}


@app.get("/admin")
async def admin_only(user: AdminUser):
    return {"admin": user.username}


# ---------------------------------------------------------------------------
# 6. Plain bearer (no OAuth2 ceremony)
# ---------------------------------------------------------------------------

bearer = HTTPBearer(auto_error=True)


@app.get("/bearer")
async def bearer_route(creds: Annotated[HTTPAuthorizationCredentials, Depends(bearer)]):
    payload = decode_token(creds.credentials, expect="access")
    return {"sub": payload["sub"]}


# ---------------------------------------------------------------------------
# 7. Cookie sessions + CSRF
# ---------------------------------------------------------------------------
# Cookies are sent automatically by the browser, which is exactly why they
# need CSRF protection. Tokens in an Authorization header do not.


@app.post("/session/login")
async def session_login(response: Response, username: str, password: str):
    record = FAKE_USERS.get(username)
    if not record or not verify_password(password, record["hashed_password"]):
        raise HTTPException(401, "bad credentials")
    token = make_token(username, record["scopes"], ACCESS_TTL, "access")
    response.set_cookie(
        "session", token,
        httponly=True,       # JS cannot read it -> blunts XSS token theft
        secure=True,         # HTTPS only (set False for local http testing)
        samesite="lax",      # "strict" or "lax" blunts CSRF; "none" needs secure
        max_age=int(ACCESS_TTL.total_seconds()),
        path="/",
    )
    # Double-submit CSRF token: readable by JS, echoed back in a header.
    response.set_cookie("csrftoken", secrets.token_urlsafe(16), httponly=False, samesite="lax")
    return {"ok": True}


async def csrf_protect(request: Request) -> None:
    if request.method in {"GET", "HEAD", "OPTIONS"}:
        return
    cookie = request.cookies.get("csrftoken")
    header = request.headers.get("x-csrf-token")
    if not cookie or not header or not hmac.compare_digest(cookie, header):
        raise HTTPException(403, "CSRF check failed")


@app.post("/session/action", dependencies=[Depends(csrf_protect)])
async def session_action():
    return {"ok": True}


# ---------------------------------------------------------------------------
# 8. A minimal rate limiter (in-process; use Redis for real deployments)
# ---------------------------------------------------------------------------


class SlidingWindowLimiter:
    def __init__(self, limit: int, window_s: float) -> None:
        self.limit, self.window = limit, window_s
        self.hits: dict[str, list[float]] = {}

    def check(self, key: str) -> tuple[bool, int, float]:
        now = time.monotonic()
        bucket = [t for t in self.hits.get(key, []) if now - t < self.window]
        allowed = len(bucket) < self.limit
        if allowed:
            bucket.append(now)
        self.hits[key] = bucket
        reset = self.window - (now - bucket[0]) if bucket else self.window
        return allowed, max(0, self.limit - len(bucket)), reset


limiter = SlidingWindowLimiter(limit=5, window_s=10)


async def rate_limit(request: Request, response: Response) -> None:
    # Key on the authenticated identity when you have one; IP otherwise.
    # X-Forwarded-For is CLIENT-CONTROLLED unless your proxy overwrites it.
    key = request.headers.get("x-api-key") or (request.client.host if request.client else "anon")
    ok, remaining, reset = limiter.check(key)
    response.headers["X-RateLimit-Limit"] = str(limiter.limit)
    response.headers["X-RateLimit-Remaining"] = str(remaining)
    response.headers["X-RateLimit-Reset"] = f"{reset:.0f}"
    if not ok:
        raise HTTPException(
            status.HTTP_429_TOO_MANY_REQUESTS,
            "Rate limit exceeded",
            headers={"Retry-After": f"{reset:.0f}"},
        )


@app.get("/limited", dependencies=[Depends(rate_limit)])
async def limited():
    return {"ok": True}


# ---------------------------------------------------------------------------
# 9. Checklist
# ---------------------------------------------------------------------------
# [ ] Secrets from env/secret manager, never in code or git.
# [ ] HTTPS everywhere; HSTS at the edge.
# [ ] Pin the JWT algorithm; verify `iss`/`aud`; require `exp`.
# [ ] Short access tokens + rotating refresh tokens + a revocation list.
# [ ] hmac.compare_digest for every secret comparison.
# [ ] Identical error messages for "no such user" and "wrong password".
# [ ] CORS allow_origins is an explicit list; never "*" with credentials.
# [ ] Rate limit auth endpoints hardest.
# [ ] Validate upload size/type; cap request body size.
# [ ] response_model on every route so you cannot leak a field by accident.
# [ ] Never log tokens, keys, passwords or full request bodies.


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="127.0.0.1", port=8000)
