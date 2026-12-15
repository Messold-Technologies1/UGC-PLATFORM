"""
LESSON 2 — PYDANTIC v2 (the validation engine)
==============================================

Run it:  python lesson_02_pydantic.py        (pure Pydantic, no server)

Pydantic is 80% of what makes FastAPI feel good. FastAPI only *calls* it.
Learn Pydantic properly and FastAPI becomes small.

THE ONE IDEA
------------
A BaseModel is a *parsing* type, not a dataclass. You hand it untrusted data,
it gives you back a typed, validated object — or raises ValidationError with a
machine-readable list of what went wrong.

    raw dict/JSON  --validate-->  Model instance  --serialise-->  dict/JSON
                   (coercion,                      (aliases,
                    constraints,                    exclusion,
                    validators)                     computed fields)
"""

from __future__ import annotations

import json
from datetime import datetime, timezone
from decimal import Decimal
from enum import Enum
from typing import Annotated, Literal, Self
from uuid import UUID, uuid4

from pydantic import (
    BaseModel,
    ConfigDict,
    EmailStr,
    Field,
    HttpUrl,
    SecretStr,
    TypeAdapter,
    ValidationError,
    computed_field,
    field_serializer,
    field_validator,
    model_validator,
)

# ---------------------------------------------------------------------------
# 1. A model, and what validation actually does
# ---------------------------------------------------------------------------


class User(BaseModel):
    id: int
    name: str
    is_active: bool = True              # default -> optional
    tags: list[str] = []                # mutable default is SAFE in pydantic
    nickname: str | None = None         # nullable AND optional


def demo_basics() -> None:
    u = User(id="42", name="Ada")       # "42" -> 42: lax mode coerces
    print(u)                            # id=42 name='Ada' is_active=True ...
    print(u.model_dump())               # -> dict
    print(u.model_dump_json())          # -> JSON string

    # Parse from untrusted input
    u2 = User.model_validate({"id": 1, "name": "Grace", "tags": ["admin"]})
    u3 = User.model_validate_json('{"id": 2, "name": "Linus"}')
    print(u2.tags, u3.name)

    try:
        User(id="not-a-number", name=123)
    except ValidationError as e:
        # errors() is a LIST OF DICTS — this is exactly what FastAPI turns
        # into a 422 response body.
        print(json.dumps(e.errors(include_url=False), indent=2)[:400])


# ---------------------------------------------------------------------------
# 2. Field(): constraints, metadata, defaults
# ---------------------------------------------------------------------------
# Annotated[type, Field(...)] is the preferred form in Pydantic v2 — the type
# stays a real type, the constraints are metadata.


class Product(BaseModel):
    name: Annotated[str, Field(min_length=1, max_length=100)]
    price: Annotated[Decimal, Field(gt=0, decimal_places=2)]
    quantity: Annotated[int, Field(ge=0, le=10_000)] = 0
    sku: Annotated[str, Field(pattern=r"^[A-Z]{3}-\d{4}$")]
    discount: Annotated[float, Field(ge=0, lt=1, description="0.2 = 20% off")] = 0.0
    tags: Annotated[list[str], Field(max_length=5)] = []
    # default_factory for anything mutable/dynamic
    id: Annotated[UUID, Field(default_factory=uuid4)]
    created_at: Annotated[datetime, Field(default_factory=lambda: datetime.now(timezone.utc))]
    # Rich metadata shows up in OpenAPI:
    description: Annotated[
        str | None,
        Field(default=None, title="Description", examples=["A nice widget"]),
    ]


# Numeric constraints: gt ge lt le multiple_of
# String constraints: min_length max_length pattern
# Collection constraints: min_length max_length
# Other: strict, frozen, exclude, alias, serialization_alias, validation_alias


# ---------------------------------------------------------------------------
# 3. Nested models, enums, unions, recursion
# ---------------------------------------------------------------------------


class Role(str, Enum):
    admin = "admin"
    member = "member"


class Address(BaseModel):
    street: str
    city: str
    country: Annotated[str, Field(min_length=2, max_length=2)]


class Account(BaseModel):
    email: EmailStr                          # needs `email-validator` installed
    website: HttpUrl | None = None
    password: SecretStr                       # repr() hides it: SecretStr('**********')
    role: Role = Role.member
    address: Address | None = None            # nested model
    alt_addresses: list[Address] = []         # list of models
    metadata: dict[str, str | int] = {}       # typed dict


class Node(BaseModel):                        # recursive / self-referencing
    value: int
    children: list[Node] = []


# Discriminated union — fast and gives great error messages.
class Cat(BaseModel):
    kind: Literal["cat"]
    meows: int


class Dog(BaseModel):
    kind: Literal["dog"]
    barks: int


class Pet(BaseModel):
    pet: Annotated[Cat | Dog, Field(discriminator="kind")]


# ---------------------------------------------------------------------------
# 4. Validators
# ---------------------------------------------------------------------------
# field_validator  -> one field
# model_validator  -> the whole object (cross-field rules)
#
# mode="before" runs on the RAW input (good for normalising)
# mode="after"  runs on the already-coerced value (good for business rules)


class Signup(BaseModel):
    username: str
    password: str
    password_confirm: str
    age: int
    email: str

    @field_validator("username", mode="before")
    @classmethod
    def strip_and_lower(cls, v: object) -> object:
        return v.strip().lower() if isinstance(v, str) else v

    @field_validator("username", mode="after")
    @classmethod
    def no_reserved_names(cls, v: str) -> str:
        if v in {"admin", "root"}:
            raise ValueError("reserved username")   # ValueError -> ValidationError
        return v

    @field_validator("email")
    @classmethod
    def must_have_at(cls, v: str) -> str:
        if "@" not in v:
            raise ValueError("not an email")
        return v

    # One validator for several fields:
    @field_validator("password", "password_confirm")
    @classmethod
    def long_enough(cls, v: str) -> str:
        if len(v) < 8:
            raise ValueError("password too short")
        return v

    @model_validator(mode="after")
    def passwords_match(self) -> Self:
        if self.password != self.password_confirm:
            raise ValueError("passwords do not match")
        return self

    @model_validator(mode="before")
    @classmethod
    def fill_confirm(cls, data: object) -> object:
        # Runs before anything is parsed — data is usually a raw dict.
        if isinstance(data, dict) and "password_confirm" not in data:
            data = {**data, "password_confirm": data.get("password")}
        return data


# ---------------------------------------------------------------------------
# 5. Computed fields and custom serialisation
# ---------------------------------------------------------------------------


class Order(BaseModel):
    unit_price: Decimal
    quantity: int
    created_at: datetime

    @computed_field  # appears in model_dump() AND in the OpenAPI schema
    @property
    def total(self) -> Decimal:
        return self.unit_price * self.quantity

    @field_serializer("created_at")
    def ser_created(self, v: datetime, _info) -> str:
        return v.strftime("%Y-%m-%d %H:%M:%S")


# ---------------------------------------------------------------------------
# 6. Aliases — when the wire format differs from your Python names
# ---------------------------------------------------------------------------


class ApiPayload(BaseModel):
    model_config = ConfigDict(
        populate_by_name=True,   # accept BOTH "userId" and "user_id" on input
        extra="forbid",          # "ignore" (default) | "allow" | "forbid"
        str_strip_whitespace=True,
        frozen=False,            # True -> immutable + hashable
    )

    user_id: Annotated[int, Field(alias="userId")]
    created_at: Annotated[datetime, Field(alias="createdAt")]
    # separate aliases for in/out if they differ:
    internal: Annotated[str, Field(validation_alias="in_name", serialization_alias="outName")] = "x"


def demo_alias() -> None:
    p = ApiPayload.model_validate({"userId": 1, "createdAt": "2024-01-01T00:00:00Z"})
    print(p.user_id)
    print(p.model_dump(by_alias=True))   # -> {"userId": 1, "createdAt": ..., "outName": "x"}
    print(p.model_dump())                # -> python names


# ---------------------------------------------------------------------------
# 7. Serialisation controls (these map 1:1 onto FastAPI response options)
# ---------------------------------------------------------------------------


def demo_dump() -> None:
    u = User(id=1, name="Ada")
    print(u.model_dump(exclude={"tags"}))
    print(u.model_dump(include={"id", "name"}))
    print(u.model_dump(exclude_none=True))
    print(u.model_dump(exclude_unset=True))     # only fields explicitly passed in
    print(u.model_dump(exclude_defaults=True))  # only fields != their default
    print(u.model_dump(mode="json"))            # datetime/UUID -> str, JSON-safe


# ---------------------------------------------------------------------------
# 8. Model composition: inheritance and the input/output split
# ---------------------------------------------------------------------------
# This pattern is THE standard FastAPI shape. Never reuse one model for
# request body and response — you will leak a password hash eventually.


class UserBase(BaseModel):
    email: str
    full_name: str | None = None


class UserCreate(UserBase):            # what the client sends
    password: str


class UserUpdate(BaseModel):           # PATCH: every field optional
    email: str | None = None
    full_name: str | None = None
    password: str | None = None


class UserInDB(UserBase):              # what the DB layer holds
    id: int
    hashed_password: str
    model_config = ConfigDict(from_attributes=True)  # allow ORM objects


class UserPublic(UserBase):            # what you send back — no secrets
    id: int


def demo_split() -> None:
    incoming = UserCreate(email="a@b.com", password="hunter22")
    db = UserInDB(id=1, email=incoming.email, hashed_password="hash(" + incoming.password + ")")
    out = UserPublic.model_validate(db.model_dump())
    print(out.model_dump())            # no password anywhere


# ---------------------------------------------------------------------------
# 9. TypeAdapter — validate things that are not models
# ---------------------------------------------------------------------------


def demo_type_adapter() -> None:
    adapter = TypeAdapter(list[User])
    users = adapter.validate_python([{"id": 1, "name": "a"}, {"id": 2, "name": "b"}])
    print(len(users))
    print(TypeAdapter(dict[str, int]).validate_python({"a": "1"}))
    print(TypeAdapter(list[int]).json_schema())


# ---------------------------------------------------------------------------
# 10. Strict mode — turn off coercion
# ---------------------------------------------------------------------------


class StrictUser(BaseModel):
    model_config = ConfigDict(strict=True)
    id: int
    name: str


def demo_strict() -> None:
    try:
        StrictUser(id="42", name="Ada")   # "42" is NOT coerced in strict mode
    except ValidationError as e:
        print("strict rejected:", e.errors(include_url=False)[0]["type"])


# ---------------------------------------------------------------------------
# 11. JSON Schema — this is what feeds /docs
# ---------------------------------------------------------------------------


def demo_schema() -> None:
    print(json.dumps(Product.model_json_schema(), indent=2)[:500])


if __name__ == "__main__":
    for fn in (
        demo_basics, demo_alias, demo_dump, demo_split,
        demo_type_adapter, demo_strict, demo_schema,
    ):
        print(f"\n--- {fn.__name__} " + "-" * 50)
        fn()

    print("\n--- validators " + "-" * 50)
    print(Signup(username="  ADA ", password="longenough", email="a@b.com", age=30).username)
    try:
        Signup(username="admin", password="longenough", email="a@b.com", age=30)
    except ValidationError as e:
        print([err["msg"] for err in e.errors(include_url=False)])

    print("\n--- discriminated union " + "-" * 50)
    print(Pet.model_validate({"pet": {"kind": "dog", "barks": 3}}))
    try:
        Pet.model_validate({"pet": {"kind": "fish"}})
    except ValidationError as e:
        print(e.errors(include_url=False)[0]["type"])

    print("\n--- recursion " + "-" * 50)
    print(Node.model_validate({"value": 1, "children": [{"value": 2, "children": []}]}))
