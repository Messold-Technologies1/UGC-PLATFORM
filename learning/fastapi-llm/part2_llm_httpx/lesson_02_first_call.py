"""
PART 2, LESSON 2 — YOUR FIRST CALL, NO SDK
==========================================

Run it (offline, against the bundled mock):
    python part2_llm_httpx/lesson_02_first_call.py
Run it live:
    export ANTHROPIC_API_KEY=sk-ant-...
    python part2_llm_httpx/lesson_02_first_call.py --live

THE WHOLE API IS ONE ENDPOINT
-----------------------------
    POST https://api.anthropic.com/v1/messages

Everything — chat, tools, structured output, vision, caching, thinking — is
a field on that one request body. There is no /chat, no /completions, no
/embeddings-for-chat. Learn this body and you know the API.

REQUIRED HEADERS
    content-type: application/json
    x-api-key: <your key>                 (OAuth instead? Authorization: Bearer)
    anthropic-version: 2026-10-21         (pin it; it is a dated contract)
    anthropic-beta: <feature>             (only for beta features)

REQUIRED BODY FIELDS
    model, max_tokens, messages
"""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import sys
from typing import Any

import httpx

sys.path.insert(0, os.path.dirname(__file__))
from _mock_api import MockApi, mock_transport  # noqa: E402

API_BASE = "https://api.anthropic.com"
API_VERSION = "2026-10-21"
MODEL = "claude-opus-5-5"


# ---------------------------------------------------------------------------
# 1. The client
# ---------------------------------------------------------------------------


def make_client(*, live: bool) -> httpx.AsyncClient:
    kwargs: dict[str, Any] = dict(
        base_url=API_BASE,
        headers={
            "content-type": "application/json",
            "anthropic-version": API_VERSION,
            "x-api-key": os.environ.get("ANTHROPIC_API_KEY", "mock-key"),
            # Identify your app. Never put a user's name or email in here.
            "user-agent": "lesson-client/1.0",
        },
        timeout=httpx.Timeout(connect=5.0, read=120.0, write=30.0, pool=10.0),
        limits=httpx.Limits(max_connections=20, max_keepalive_connections=10),
    )
    if not live:
        kwargs["transport"] = mock_transport(MockApi())
    return httpx.AsyncClient(**kwargs)


# ---------------------------------------------------------------------------
# 2. The simplest possible request
# ---------------------------------------------------------------------------


async def simple(client: httpx.AsyncClient) -> dict[str, Any]:
    body = {
        "model": MODEL,
        "max_tokens": 1024,
        "messages": [{"role": "user", "content": "What is the capital of France?"}],
    }
    r = await client.post("/v1/messages", json=body)
    r.raise_for_status()
    return r.json()


# ---------------------------------------------------------------------------
# 3. THE RESPONSE SHAPE  (read it by field; never index blindly)
# ---------------------------------------------------------------------------
# {
#   "id": "msg_...",
#   "type": "message",
#   "role": "assistant",
#   "model": "claude-opus-5-5",
#   "content": [ {"type":"text","text":"..."},            <- a LIST of blocks
#                {"type":"thinking","thinking":"..."},
#                {"type":"tool_use","id":"toolu_...","name":"...","input":{...}} ],
#   "stop_reason": "end_turn" | "max_tokens" | "tool_use" | "refusal" | "pause_turn",
#   "stop_sequence": null,
#   "usage": {"input_tokens":25,"output_tokens":12,
#             "cache_creation_input_tokens":0,"cache_read_input_tokens":0}
# }
#
# content[0] is NOT always the text. With thinking on, block 0 is a thinking
# block. ALWAYS filter by type.


def extract_text(message: dict[str, Any]) -> str:
    return "".join(b["text"] for b in message.get("content", []) if b.get("type") == "text")


def tool_calls(message: dict[str, Any]) -> list[dict[str, Any]]:
    return [b for b in message.get("content", []) if b.get("type") == "tool_use"]


def check_stop_reason(message: dict[str, Any]) -> None:
    """Check this BEFORE you use the content. Each value means something different."""
    reason = message.get("stop_reason")
    if reason == "max_tokens":
        raise RuntimeError("Output was truncated — raise max_tokens or ask for less.")
    if reason == "refusal":
        # Only populated on a refusal; it is null for every other stop_reason.
        details = message.get("stop_details") or {}
        raise RuntimeError(f"Model declined: category={details.get('category')}")
    if reason == "pause_turn":
        raise RuntimeError("Server tool paused the turn — send the message back to continue.")
    # "end_turn"  -> finished normally
    # "tool_use"  -> it wants you to run a tool (lesson 8)


# ---------------------------------------------------------------------------
# 4. The full request body, field by field
# ---------------------------------------------------------------------------


def build_body(
    user_text: str,
    *,
    system: str | None = None,
    history: list[dict] | None = None,
    max_tokens: int = 16_000,
    effort: str = "medium",
    stream: bool = False,
) -> dict[str, Any]:
    body: dict[str, Any] = {
        # --- required -------------------------------------------------
        "model": MODEL,
        # A HARD cap on output. Hitting it truncates mid-sentence.
        # Defaults worth memorising: ~16000 non-streaming (stays under HTTP
        # timeouts), ~64000 streaming, ~256 for classification.
        "max_tokens": max_tokens,
        # The conversation. Must alternate user/assistant and START with user.
        # `content` is either a string or a list of content blocks.
        "messages": [*(history or []), {"role": "user", "content": user_text}],

        # --- optional, high value ------------------------------------
        # Thinking depth + overall token spend: low|medium|high|xhigh|max.
        # Default is `medium` on claude-opus-5-5 — set it explicitly.
        "output_config": {"effort": effort},
    }
    if system is not None:
        # The system prompt is a TOP-LEVEL field, not a message with
        # role "system". Use a list of blocks when you want cache_control.
        body["system"] = system
    if stream:
        body["stream"] = True
    return body


# Fields you may remember from other APIs that are WRONG here:
#   temperature / top_p / top_k  -> 400 on anthropic-version 2026-10-21
#   {"role": "system", ...} as messages[0] -> use the top-level `system`
#   a trailing assistant message to "prefill" the reply -> 400 on current models
#   budget_tokens for thinking -> removed; use output_config.effort


# ---------------------------------------------------------------------------
# 5. Multi-turn conversations
# ---------------------------------------------------------------------------
# The API is STATELESS. You resend the whole history every turn, and you pay
# for all of it on every turn. Append the assistant's raw `content` list, not
# just the extracted text — otherwise you drop thinking blocks and tool calls.


class Conversation:
    def __init__(self, client: httpx.AsyncClient, system: str | None = None) -> None:
        self.client = client
        self.system = system
        self.messages: list[dict[str, Any]] = []
        self.total_usage = {"input_tokens": 0, "output_tokens": 0}

    async def send(self, text: str, **kw: Any) -> str:
        self.messages.append({"role": "user", "content": text})
        body = build_body(text, system=self.system, history=self.messages[:-1], **kw)
        r = await self.client.post("/v1/messages", json=body)
        r.raise_for_status()
        msg = r.json()
        check_stop_reason(msg)
        # APPEND THE RAW CONTENT LIST — this is the line people get wrong.
        self.messages.append({"role": "assistant", "content": msg["content"]})
        for k in self.total_usage:
            self.total_usage[k] += msg["usage"].get(k, 0)
        return extract_text(msg)


# ---------------------------------------------------------------------------
# 6. Content blocks in a user message (text + image + document)
# ---------------------------------------------------------------------------


def multimodal_message(question: str, image_b64: str) -> dict[str, Any]:
    return {
        "role": "user",
        "content": [
            {"type": "image", "source": {
                "type": "base64", "media_type": "image/png", "data": image_b64}},
            # A PDF: {"type":"document","source":{"type":"base64",
            #          "media_type":"application/pdf","data": ...}}
            # An uploaded file: {"type":"document","source":{"type":"file",
            #          "file_id":"file_..."}}
            {"type": "text", "text": question},   # put the question AFTER the media
        ],
    }


# ---------------------------------------------------------------------------
# 7. System prompts that earn their keep
# ---------------------------------------------------------------------------

SYSTEM = """You are a terse technical assistant.

Rules:
- Answer in at most three sentences.
- If you are unsure, say so instead of guessing.
- Never invent API names or version numbers."""


# Multi-block form, which is what you need for prompt caching (lesson 9):
SYSTEM_BLOCKS = [
    {"type": "text", "text": SYSTEM},
    {"type": "text", "text": "<big reference doc here>",
     "cache_control": {"type": "ephemeral"}},
]


# ---------------------------------------------------------------------------
# 8. Reading usage and costing a call
# ---------------------------------------------------------------------------
# Prices are $ per MILLION tokens and change — keep them in config, not code.

PRICES = {  # model -> (input $/MTok, output $/MTok)
    "claude-opus-5-5": (4.00, 20.00),
    "claude-sonnet-5-5": (2.00, 10.00),
    "claude-haiku-5-5": (0.10, 0.50),
}


def cost_usd(usage: dict[str, int], model: str = MODEL) -> float:
    inp, out = PRICES.get(model, (0.0, 0.0))
    # Cache reads are ~10% of the input price; cache writes ~125%.
    return (
        usage.get("input_tokens", 0) * inp
        + usage.get("cache_read_input_tokens", 0) * inp * 0.1
        + usage.get("cache_creation_input_tokens", 0) * inp * 1.25
        + usage.get("output_tokens", 0) * out
    ) / 1_000_000


# ---------------------------------------------------------------------------
# 9. Demo
# ---------------------------------------------------------------------------


async def main(live: bool) -> None:
    async with make_client(live=live) as client:
        print("--- 1. simple call ---")
        msg = await simple(client)
        print("text:", extract_text(msg))
        print("stop_reason:", msg["stop_reason"])
        print("usage:", msg["usage"])
        print(f"cost: ${cost_usd(msg['usage']):.6f}")

        print("\n--- 2. with a system prompt and explicit effort ---")
        body = build_body("Explain ASGI in one sentence.", system=SYSTEM,
                          max_tokens=512, effort="low")
        print("request body:", json.dumps(body, indent=2))
        r = await client.post("/v1/messages", json=body)
        print("->", extract_text(r.json()))

        print("\n--- 3. multi-turn ---")
        convo = Conversation(client, system=SYSTEM)
        print("A:", await convo.send("What is FastAPI?", max_tokens=256))
        print("A:", await convo.send("And how does it differ from Flask?", max_tokens=256))
        print("messages in history:", len(convo.messages))
        print("cumulative usage:", convo.total_usage,
              f"${cost_usd(convo.total_usage):.6f}")

        print("\n--- 4. errors are JSON, and you must read the body ---")
        bad = await client.post("/v1/messages", json={"model": MODEL, "max_tokens": 10,
                                                      "temperature": 0.7,
                                                      "messages": [{"role": "user", "content": "hi"}]})
        print(bad.status_code, bad.json()["error"])


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--live", action="store_true", help="hit the real API (needs ANTHROPIC_API_KEY)")
    args = p.parse_args()
    if args.live and not os.environ.get("ANTHROPIC_API_KEY"):
        raise SystemExit("set ANTHROPIC_API_KEY first")
    asyncio.run(main(args.live))
