"""
PART 2, LESSON 7 — STRUCTURED OUTPUT (GETTING RELIABLE JSON)
============================================================

Run:  python part2_llm_httpx/lesson_07_structured_output.py

FOUR TECHNIQUES, BEST FIRST
---------------------------
  1. output_config.format   The API CONSTRAINS decoding to your JSON Schema.
                            Guaranteed-valid JSON. Use this.
  2. strict tool use        `strict: true` on a tool guarantees its `input`
                            validates. Use when the model should CHOOSE to
                            emit structured data, or call one of several.
  3. prompt + parse + repair  Works anywhere; needs a validation/repair loop.
  4. prefill the assistant turn   DEAD. Returns 400 on current models.

PYDANTIC IS YOUR SCHEMA SOURCE
------------------------------
Write the model once; `model_json_schema()` generates the JSON Schema for
the API, and `model_validate_json()` validates what comes back. One
definition, both directions.
"""

from __future__ import annotations

import asyncio
import json
import os
import sys
from enum import Enum
from typing import Annotated, Any, TypeVar

import httpx
from pydantic import BaseModel, Field, ValidationError

sys.path.insert(0, os.path.dirname(__file__))
from _mock_api import MockApi, mock_transport  # noqa: E402

MODEL = "claude-opus-5-5"
T = TypeVar("T", bound=BaseModel)


# ---------------------------------------------------------------------------
# 1. Define the shape with Pydantic
# ---------------------------------------------------------------------------


class Sentiment(str, Enum):
    positive = "positive"
    neutral = "neutral"
    negative = "negative"


class Entity(BaseModel):
    name: str
    kind: Annotated[str, Field(description="person | org | product | place")]


class Review(BaseModel):
    """Structured analysis of a customer review."""

    sentiment: Sentiment
    score: Annotated[float, Field(ge=0, le=1, description="Confidence 0-1")]
    summary: Annotated[str, Field(max_length=200)]
    entities: list[Entity] = []
    is_actionable: bool


# The API's schema dialect wants `additionalProperties: false` and an explicit
# `required` list. Pydantic almost gets there; this tightens it.
def to_api_schema(model: type[BaseModel]) -> dict[str, Any]:
    schema = model.model_json_schema()
    _harden(schema)
    return schema


def _harden(node: Any) -> None:
    """Add additionalProperties/required; drop cosmetic `title` keys.

    CAREFUL — the bug everyone writes here: `properties` is a MAP of field
    names to schemas, NOT a schema. Recursing into it as though it were one
    pops a field genuinely named "title" out of your schema, and the model
    then never returns it. Recurse into its VALUES instead.
    """
    if isinstance(node, list):
        for item in node:
            _harden(item)
        return
    if not isinstance(node, dict):
        return

    if node.get("type") == "object" and isinstance(node.get("properties"), dict):
        node["additionalProperties"] = False
        node.setdefault("required", list(node["properties"]))
    node.pop("title", None)              # noise in the prompt = wasted tokens

    for key, value in node.items():
        if key in ("properties", "$defs", "definitions", "patternProperties"):
            if isinstance(value, dict):
                for sub in value.values():
                    _harden(sub)
        elif key in ("required", "enum", "examples", "const"):
            continue                     # data, not sub-schemas
        else:
            _harden(value)


# ---------------------------------------------------------------------------
# 2. TECHNIQUE 1 — output_config.format (the one to reach for)
# ---------------------------------------------------------------------------
# The response's first text block is guaranteed to be valid JSON matching the
# schema. No parsing anxiety, no repair loop.
#
#   "output_config": {
#       "format": {"type": "json_schema", "schema": {...}}
#   }
#
# Caveats:
#   * incompatible with document `citations` (400).
#   * `stop_reason: "max_tokens"` can still truncate it — check first.
#   * the deprecated top-level `output_format` is NOT this; use output_config.


async def structured(
    client: httpx.AsyncClient,
    prompt: str,
    schema_model: type[T],
    *,
    system: str | None = None,
    max_tokens: int = 4096,
) -> T:
    body: dict[str, Any] = {
        "model": MODEL,
        "max_tokens": max_tokens,
        "messages": [{"role": "user", "content": prompt}],
        "output_config": {
            "effort": "low",                 # extraction rarely needs deep thinking
            "format": {"type": "json_schema", "schema": to_api_schema(schema_model)},
        },
    }
    if system:
        body["system"] = system

    r = await client.post("/v1/messages", json=body)
    r.raise_for_status()
    msg = r.json()

    if msg.get("stop_reason") == "max_tokens":
        raise ValueError("JSON was truncated — raise max_tokens")
    if msg.get("stop_reason") == "refusal":
        raise ValueError(f"refused: {(msg.get('stop_details') or {}).get('category')}")

    text = "".join(b["text"] for b in msg["content"] if b["type"] == "text")
    return schema_model.model_validate_json(text)


# ---------------------------------------------------------------------------
# 3. TECHNIQUE 2 — strict tool use
# ---------------------------------------------------------------------------
# `strict: true` guarantees the tool's `input` validates against its schema.
# Use it when the model picks BETWEEN structured actions, or when structured
# output must coexist with ordinary prose.
#
# NOTE: tool_choice {"type":"any"} and {"type":"tool"} return 400 on current
# models. You cannot force a specific call any more. Use "auto" plus an
# instruction naming the tool — or, if you only wanted JSON, technique 1.


def as_strict_tool(model: type[BaseModel], name: str, description: str) -> dict[str, Any]:
    return {
        "name": name,
        "description": description,
        "strict": True,
        "input_schema": to_api_schema(model),
    }


async def via_tool(client: httpx.AsyncClient, prompt: str,
                   schema_model: type[T], tool_name: str) -> T | None:
    body = {
        "model": MODEL,
        "max_tokens": 2048,
        "tools": [as_strict_tool(schema_model, tool_name, "Record the analysis")],
        "tool_choice": {"type": "auto"},
        "messages": [{"role": "user",
                      "content": f"{prompt}\n\nUse the {tool_name} tool to record your answer."}],
    }
    r = await client.post("/v1/messages", json=body)
    r.raise_for_status()
    for block in r.json()["content"]:
        if block["type"] == "tool_use" and block["name"] == tool_name:
            return schema_model.model_validate(block["input"])
    return None


# ---------------------------------------------------------------------------
# 4. TECHNIQUE 3 — prompt, parse, repair
# ---------------------------------------------------------------------------
# The portable fallback. Needed when a provider has no constrained decoding,
# or when the schema is dynamic. Always loop on the VALIDATION ERROR, feeding
# it back — that is what makes the second attempt work.


def extract_json(text: str) -> str:
    """Salvage JSON from prose or a ``` fence."""
    text = text.strip()
    if text.startswith("```"):
        text = text.split("```")[1]
        if text.startswith("json"):
            text = text[4:]
        text = text.strip()
    start = min((i for i in (text.find("{"), text.find("[")) if i != -1), default=-1)
    if start == -1:
        return text
    end = max(text.rfind("}"), text.rfind("]"))
    return text[start:end + 1] if end > start else text[start:]


async def parse_with_repair(
    client: httpx.AsyncClient, prompt: str, schema_model: type[T], *, attempts: int = 3
) -> T:
    schema = json.dumps(to_api_schema(schema_model), indent=2)
    messages: list[dict[str, Any]] = [{
        "role": "user",
        "content": f"{prompt}\n\nRespond with ONLY JSON matching this schema. "
                   f"No prose, no code fence.\n\n{schema}",
    }]
    last_error = ""

    for attempt in range(attempts):
        r = await client.post("/v1/messages", json={
            "model": MODEL, "max_tokens": 2048,
            "output_config": {"effort": "low"},
            "messages": messages,
        })
        r.raise_for_status()
        msg = r.json()
        text = "".join(b["text"] for b in msg["content"] if b["type"] == "text")

        try:
            return schema_model.model_validate_json(extract_json(text))
        except (ValidationError, json.JSONDecodeError) as e:
            last_error = str(e)[:800]
            if attempt == attempts - 1:
                break
            # Feed the EXACT error back. A generic "try again" rarely helps.
            messages += [
                {"role": "assistant", "content": text},
                {"role": "user", "content":
                    f"That did not validate:\n{last_error}\n\nReturn corrected JSON only."},
            ]

    raise ValueError(f"could not get valid JSON in {attempts} attempts: {last_error}")


# ---------------------------------------------------------------------------
# 5. Schema design rules that actually change accuracy
# ---------------------------------------------------------------------------
# * `description` on every field. It is prompt text — the model reads it.
# * Enums over free strings. A closed set cannot drift.
# * Flat beats deeply nested. Three levels is plenty.
# * Give it an escape hatch: an `unknown` enum member, or `notes: str | None`.
#   Without one, a model forced to choose will invent.
# * Ask for a confidence field when you plan to threshold on it.
# * Field ORDER matters: the model fills them in order, so put reasoning-ish
#   fields (summary, rationale) BEFORE the verdict they justify.


class WellDesigned(BaseModel):
    # reasoning first...
    evidence: Annotated[str, Field(description="Quote the text that decides this")]
    # ...then the conclusion it supports
    category: Annotated[
        str, Field(description="One of: billing, bug, feature_request, other")
    ]
    confidence: Annotated[float, Field(ge=0, le=1)]
    needs_human: Annotated[bool, Field(description="True if confidence < 0.7 or ambiguous")]


# ---------------------------------------------------------------------------
# 6. Streaming structured output
# ---------------------------------------------------------------------------
# You can stream it, but you cannot parse it until the end — a partial JSON
# document is not JSON. If you want progressive UI, stream prose and extract
# structure in a second, cheap call.


# ---------------------------------------------------------------------------
# 7. Demo
# ---------------------------------------------------------------------------


async def main() -> None:
    client = httpx.AsyncClient(
        base_url="https://api.anthropic.com",
        headers={"content-type": "application/json", "anthropic-version": "2026-10-21",
                 "x-api-key": os.environ.get("ANTHROPIC_API_KEY", "mock-key")},
        transport=mock_transport(MockApi()), timeout=httpx.Timeout(60.0))

    review_text = ("The checkout page threw a 500 every time I used Safari. "
                   "Support at Acme fixed it in two hours though — impressive.")

    async with client:
        print("--- generated schema ---")
        print(json.dumps(to_api_schema(Review), indent=2)[:600], "...\n")

        print("--- technique 1: output_config.format ---")
        result = await structured(client, f"Analyse this review:\n{review_text}", Review)
        print(" ", result)
        print("  typed access:", result.sentiment.value, result.score)

        print("\n--- technique 2: strict tool ---")
        tool_result = await via_tool(client, f"Analyse:\n{review_text}", Review, "record_review")
        print(" ", tool_result)

        print("\n--- technique 3: parse with repair ---")
        try:
            repaired = await parse_with_repair(client, f"Analyse:\n{review_text}", Review)
            print(" ", repaired)
        except ValueError as e:
            print("  failed as expected against the mock:", str(e)[:100])

        print("\n--- extract_json salvage ---")
        for raw in ['```json\n{"a": 1}\n```', 'Sure! {"a": 1} Hope that helps.', '{"a": 1}']:
            print(f"  {raw[:34]!r:<40} -> {extract_json(raw)}")


if __name__ == "__main__":
    asyncio.run(main())
