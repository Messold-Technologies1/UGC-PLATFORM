"""
LESSON 11 — TESTING
===================

Run it:  cd learning/fastapi-llm && .venv/bin/python -m pytest part1_fastapi/lesson_11_testing.py -v

This file is BOTH the lesson and a real pytest suite.

THREE WAYS TO CALL YOUR APP IN A TEST
-------------------------------------
  TestClient(app)              sync, requests-like. Easiest. Runs the ASGI app
                               in a background event loop. No network, no port.
  httpx.AsyncClient(
      transport=ASGITransport) async, in-process. Use when your test itself
                               must be async (e.g. asserting on concurrency).
  a real uvicorn process       only for end-to-end/smoke tests.

The TestClient context manager (`with TestClient(app) as c:`) is what runs
LIFESPAN. Without `with`, startup/shutdown never fire.
"""

from collections.abc import AsyncIterator, Iterator
from contextlib import asynccontextmanager
from typing import Annotated

import httpx
import pytest
from fastapi import Depends, FastAPI, HTTPException, Request, status
from fastapi.testclient import TestClient
from httpx import ASGITransport
from pydantic import BaseModel

# ===========================================================================
# The app under test
# ===========================================================================


class Item(BaseModel):
    id: int
    name: str
    price: float


class Repo:
    """Stands in for a database."""

    def __init__(self) -> None:
        self._items: dict[int, Item] = {}

    def add(self, item: Item) -> Item:
        self._items[item.id] = item
        return item

    def get(self, item_id: int) -> Item | None:
        return self._items.get(item_id)

    def all(self) -> list[Item]:
        return list(self._items.values())


class Clock:
    def now(self) -> str:
        from datetime import datetime, timezone

        return datetime.now(timezone.utc).isoformat()


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    app.state.boot = "started"
    app.state.http = httpx.AsyncClient(timeout=5)
    yield
    await app.state.http.aclose()


def get_repo() -> Repo:                       # real provider
    raise RuntimeError("configure a real repo in production wiring")


def get_clock() -> Clock:
    return Clock()


def get_current_user(x_token: Annotated[str | None, Depends(lambda: None)] = None) -> str:
    raise HTTPException(status.HTTP_401_UNAUTHORIZED, "not configured")


def make_app() -> FastAPI:
    app = FastAPI(lifespan=lifespan)

    @app.get("/health")
    async def health(request: Request):
        return {"boot": request.app.state.boot}

    @app.get("/items", response_model=list[Item])
    async def list_items(repo: Annotated[Repo, Depends(get_repo)]):
        return repo.all()

    @app.get("/items/{item_id}", response_model=Item)
    async def get_item(item_id: int, repo: Annotated[Repo, Depends(get_repo)]):
        item = repo.get(item_id)
        if item is None:
            raise HTTPException(404, "Item not found")
        return item

    @app.post("/items", response_model=Item, status_code=201)
    async def create_item(
        item: Item,
        repo: Annotated[Repo, Depends(get_repo)],
        user: Annotated[str, Depends(get_current_user)],
    ):
        return repo.add(item)

    @app.get("/now")
    async def now(clock: Annotated[Clock, Depends(get_clock)]):
        return {"now": clock.now()}

    @app.get("/stream")
    async def stream():
        from fastapi.responses import StreamingResponse

        async def gen() -> AsyncIterator[str]:
            for i in range(3):
                yield f"data: {i}\n\n"

        return StreamingResponse(gen(), media_type="text/event-stream")

    return app


# ===========================================================================
# 1. Fixtures — build the app once, override its seams
# ===========================================================================


@pytest.fixture
def repo() -> Repo:
    r = Repo()
    r.add(Item(id=1, name="Widget", price=9.99))
    return r


@pytest.fixture
def app(repo: Repo) -> Iterator[FastAPI]:
    app = make_app()
    # THE KEY LINE: map the real provider to a fake. Everything downstream
    # (routes, nested dependencies) now gets the fake.
    app.dependency_overrides[get_repo] = lambda: repo
    app.dependency_overrides[get_current_user] = lambda: "test-user"
    yield app
    app.dependency_overrides.clear()          # always clean up


@pytest.fixture
def client(app: FastAPI) -> Iterator[TestClient]:
    # `with` -> lifespan runs. Drop it and request.app.state.boot is missing.
    with TestClient(app) as c:
        yield c


# ===========================================================================
# 2. Plain synchronous tests
# ===========================================================================


def test_lifespan_ran(client: TestClient) -> None:
    assert client.get("/health").json() == {"boot": "started"}


def test_list_items(client: TestClient) -> None:
    r = client.get("/items")
    assert r.status_code == 200
    assert r.json() == [{"id": 1, "name": "Widget", "price": 9.99}]


def test_get_item_404(client: TestClient) -> None:
    r = client.get("/items/999")
    assert r.status_code == 404
    assert r.json()["detail"] == "Item not found"


def test_validation_error_shape(client: TestClient) -> None:
    r = client.post("/items", json={"id": "x", "name": "n", "price": 1})
    assert r.status_code == 422
    err = r.json()["detail"][0]
    assert err["loc"] == ["body", "id"]
    assert err["type"] == "int_parsing"


def test_create_item_persists(client: TestClient, repo: Repo) -> None:
    r = client.post("/items", json={"id": 2, "name": "Gizmo", "price": 1.5})
    assert r.status_code == 201
    assert repo.get(2) is not None           # assert on the fake, not just the response


def test_auth_override_removed() -> None:
    # Without the override, the real dependency raises 401 — proof that the
    # override, not luck, is what made the other tests pass.
    with TestClient(make_app()) as c:
        c.app.dependency_overrides[get_repo] = lambda: Repo()
        assert c.post("/items", json={"id": 3, "name": "n", "price": 1}).status_code == 401


# ===========================================================================
# 3. Overriding a dependency per-test (monkeypatch style)
# ===========================================================================


def test_frozen_clock(app: FastAPI, client: TestClient) -> None:
    class FrozenClock(Clock):
        def now(self) -> str:
            return "2024-01-01T00:00:00+00:00"

    app.dependency_overrides[get_clock] = FrozenClock
    assert client.get("/now").json() == {"now": "2024-01-01T00:00:00+00:00"}


# ===========================================================================
# 4. Streaming responses
# ===========================================================================


def test_stream(client: TestClient) -> None:
    # Use client.stream(), not client.get(), or you buffer the whole body.
    with client.stream("GET", "/stream") as r:
        chunks = [c for c in r.iter_text()]
    assert "".join(chunks).count("data:") == 3


# ===========================================================================
# 5. Async tests with httpx + ASGITransport
# ===========================================================================
# Needed when the test itself must await things (concurrency, async fakes).
# Requires pytest-asyncio (`asyncio_mode = auto` in config, or this marker).


@pytest.mark.asyncio
async def test_async_client(app: FastAPI) -> None:
    transport = ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as ac:
        r = await ac.get("/items")
        assert r.status_code == 200


@pytest.mark.asyncio
async def test_concurrent_requests(app: FastAPI) -> None:
    import asyncio

    transport = ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as ac:
        results = await asyncio.gather(*(ac.get("/items") for _ in range(10)))
    assert all(r.status_code == 200 for r in results)


# ===========================================================================
# 6. Parametrised tests
# ===========================================================================


@pytest.mark.parametrize(
    ("payload", "expected"),
    [
        ({"id": 1, "name": "a", "price": 1.0}, 201),
        ({"id": 1, "name": "a"}, 422),            # missing price
        ({"id": 1, "name": "a", "price": "x"}, 422),
        ({}, 422),
    ],
)
def test_create_validation(client: TestClient, payload: dict, expected: int) -> None:
    assert client.post("/items", json=payload).status_code == expected


# ===========================================================================
# 7. Mocking an OUTBOUND httpx call (see also part2/lesson_11_testing_mocks)
# ===========================================================================


@pytest.mark.asyncio
async def test_mock_outbound() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path == "/v1/thing"
        return httpx.Response(200, json={"mocked": True})

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as c:
        r = await c.get("https://api.example.com/v1/thing")
    assert r.json() == {"mocked": True}


# ===========================================================================
# 8. Things people get wrong
# ===========================================================================
# * Forgetting `with TestClient(app)` -> lifespan never runs -> app.state
#   attributes are missing and the error is confusing.
# * Overriding by a WRAPPER function instead of the exact callable passed to
#   Depends(). The dict key must be the same object.
# * Leaking overrides between tests -> use a fixture with teardown.
# * Module-level `client = TestClient(app)` -> state shared across tests.
# * Asserting on the response only. Assert on the fake's state too.
# * Testing against a live LLM API. Mock the transport; see part 2.


if __name__ == "__main__":
    raise SystemExit(pytest.main([__file__, "-v"]))
