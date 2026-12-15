"""
PART 2, LESSON 9 — PROMPT CACHING, THINKING, EFFORT, AND THE REST OF THE BODY
=============================================================================

Run:  python part2_llm_httpx/lesson_09_caching_thinking.py

PROMPT CACHING: THE BIGGEST SINGLE COST LEVER
---------------------------------------------
Cache reads cost about 10% of normal input tokens. A chat app with a 20k
system prompt that caches it cuts its input bill by ~90%.

IT IS A PREFIX MATCH. Render order is:

        tools  ->  system  ->  messages

A single changed BYTE anywhere in the prefix invalidates everything after it.
So: stable content first, volatile content last.

    [ tools (frozen, sorted) ][ system (frozen) ]<cache_control>[ history ][ new turn ]
                                                       ^
                                        put the breakpoint here

SILENT INVALIDATORS (check these first when hit rate is 0)
    * datetime.now() / "Today is ..." in the system prompt
    * a request id, user id or trace id in the prefix
    * json.dumps of a dict without sort_keys (ordering varies)
    * a tool list built from a set, or reordered per request
    * switching model, or changing top-level `effort` mid-conversation
      (caches are model-scoped and effort is part of the key)

Minimum cacheable prefix is model-dependent (roughly 512-4096 tokens).
Shorter prefixes silently do not cache — you get no error, just no savings.
Max 4 breakpoints per request.

VERIFY WITH usage.cache_read_input_tokens. If it stays 0 across repeated
identical calls, something above is wrong.
"""

from __future__ import annotations

import asyncio
import json
import os
import sys
from typing import Any

import httpx

sys.path.insert(0, os.path.dirname(__file__))
from _mock_api import MockApi, mock_transport  # noqa: E402

MODEL = "claude-opus-5-5"


# ---------------------------------------------------------------------------
# 1. Caching the system prompt
# ---------------------------------------------------------------------------
# `system` becomes a LIST of blocks so you can mark where the cache ends.

BIG_INSTRUCTIONS = "You are a support agent for Acme.\n" + ("Policy line. " * 2000)


def cached_system_body(user_text: str) -> dict[str, Any]:
    return {
        "model": MODEL,
        "max_tokens": 1024,
        "system": [
            {"type": "text", "text": "You are a helpful support agent."},
            {
                "type": "text",
                "text": BIG_INSTRUCTIONS,
                # Everything UP TO AND INCLUDING this block is cached.
                "cache_control": {"type": "ephemeral"},     # 5-minute TTL
                # For a long-lived prefix: {"type": "ephemeral", "ttl": "1h"}
            },
        ],
        "messages": [{"role": "user", "content": user_text}],   # volatile: after the mark
    }


# ---------------------------------------------------------------------------
# 2. Caching tools + system together
# ---------------------------------------------------------------------------
# Tools render FIRST, so a breakpoint on the last tool caches the tool list;
# a breakpoint on the last system block caches tools + system.


def cached_tools_body(tools: list[dict], user_text: str) -> dict[str, Any]:
    tools = [dict(t) for t in sorted(tools, key=lambda t: t["name"])]   # STABLE ORDER
    tools[-1]["cache_control"] = {"type": "ephemeral"}
    return {
        "model": MODEL,
        "max_tokens": 1024,
        "tools": tools,
        "system": [{"type": "text", "text": BIG_INSTRUCTIONS,
                    "cache_control": {"type": "ephemeral"}}],
        "messages": [{"role": "user", "content": user_text}],
    }


# ---------------------------------------------------------------------------
# 3. Caching a growing conversation
# ---------------------------------------------------------------------------
# Move the breakpoint to the END of the history on each turn, so the growing
# prefix keeps being cached. Keep one at the system block too.


def cached_conversation_body(history: list[dict[str, Any]], user_text: str) -> dict[str, Any]:
    messages = [*history, {"role": "user", "content": user_text}]
    # Mark the last block of the SECOND-TO-LAST message: everything before the
    # new turn is cacheable, the new turn is not.
    if len(messages) >= 2:
        prev = messages[-2]
        if isinstance(prev["content"], str):
            prev = {**prev, "content": [{"type": "text", "text": prev["content"]}]}
            messages[-2] = prev
        prev["content"] = [*prev["content"][:-1],
                           {**prev["content"][-1], "cache_control": {"type": "ephemeral"}}]
    return {
        "model": MODEL, "max_tokens": 1024,
        "system": [{"type": "text", "text": BIG_INSTRUCTIONS,
                    "cache_control": {"type": "ephemeral"}}],
        "messages": messages,
    }


# ---------------------------------------------------------------------------
# 4. Measuring the cache
# ---------------------------------------------------------------------------


def cache_report(usage: dict[str, int]) -> str:
    fresh = usage.get("input_tokens", 0)
    read = usage.get("cache_read_input_tokens", 0)
    written = usage.get("cache_creation_input_tokens", 0)
    total = fresh + read + written
    if total == 0:
        return "no input tokens"
    saved = read * 0.9                       # reads cost ~10% of full price
    return (f"fresh={fresh:,} cache_read={read:,} cache_write={written:,} "
            f"| hit rate {read / total:.0%} | ~{saved / total:.0%} of input cost avoided")


# ---------------------------------------------------------------------------
# 5. A prefix-stability checker you can run in CI
# ---------------------------------------------------------------------------


def prefix_fingerprint(body: dict[str, Any]) -> str:
    """Hash everything that must stay byte-stable for the cache to hit."""
    import hashlib

    payload = json.dumps(
        {"model": body.get("model"),
         "tools": body.get("tools"),
         "system": body.get("system"),
         "effort": (body.get("output_config") or {}).get("effort")},
        sort_keys=True, ensure_ascii=False,
    )
    return hashlib.sha256(payload.encode()).hexdigest()[:16]


def assert_stable_prefix(bodies: list[dict[str, Any]]) -> None:
    prints = {prefix_fingerprint(b) for b in bodies}
    if len(prints) > 1:
        raise AssertionError(f"prefix changes between requests: {prints} — cache will never hit")


# ---------------------------------------------------------------------------
# 6. EXTENDED THINKING AND EFFORT
# ---------------------------------------------------------------------------
# On current models, thinking is ADAPTIVE and on by default — the model
# decides when and how much to think. There is no token budget any more.
#
#   "thinking": {"type": "adaptive", "display": "summarized"}
#   "output_config": {"effort": "low"|"medium"|"high"|"xhigh"|"max"}
#
# WHAT CHANGED (your training memory is probably stale):
#   budget_tokens                     -> REMOVED, returns 400
#   {"type": "enabled", budget_tokens} -> REMOVED, returns 400
#   temperature / top_p / top_k        -> REMOVED on API version 2026-10-21
#   assistant prefill                  -> REMOVED, returns 400
#   {"type":"disabled"} on claude-opus-5-5 -> 400 at every effort. Use low effort.
#
# `display` controls VISIBILITY only; thinking happens and is billed either
# way. Default is "omitted", which streams empty thinking blocks — if you
# render reasoning to users, that looks like a long pause. Set "summarized".
#
# EFFORT is the main cost/quality dial within one model:
#   low     chat, classification, extraction, subagents
#   medium  the default on claude-opus-5-5; ordinary work
#   high    intelligence-sensitive work; usually the sweet spot
#   xhigh   hard coding / long-horizon agentic work
#   max     when correctness matters more than cost


def thinking_body(prompt: str, effort: str = "high", show: bool = True) -> dict[str, Any]:
    return {
        "model": MODEL,
        "max_tokens": 64_000,                  # thinking eats tokens; stream it
        "stream": True,
        "thinking": {"type": "adaptive", **({"display": "summarized"} if show else {})},
        "output_config": {"effort": effort},
        "messages": [{"role": "user", "content": prompt}],
    }


# IMPORTANT: pass thinking blocks back UNCHANGED in later turns. They carry a
# signature bound to that conversation. Editing earlier history after a
# thinking block can produce:
#   400 "Invalid `signature` in `thinking` block. The block is bound to a
#        different conversation."
# The fix is to keep your transcript APPEND-ONLY, not to strip blocks.


# ---------------------------------------------------------------------------
# 7. The rest of the request body, briefly
# ---------------------------------------------------------------------------

FULL_BODY_REFERENCE = {
    "model": "claude-opus-5-5",
    "max_tokens": 16000,
    "messages": [{"role": "user", "content": "..."}],
    "system": "or a list of blocks",
    "stream": False,
    "stop_sequences": ["\n\nHuman:"],         # stop generation at these strings
    "metadata": {"user_id": "opaque-stable-id"},   # for abuse tracing; NOT a PII field
    "tools": [],
    "tool_choice": {"type": "auto"},          # "auto" | "none"  ("any"/"tool" -> 400)
    "thinking": {"type": "adaptive", "display": "summarized"},
    "output_config": {
        "effort": "high",
        "format": {"type": "json_schema", "schema": {}},   # structured output
    },
    "speed": "fast",                          # 2x output speed, 2x price
    "service_tier": "auto",
}

# Headers worth knowing:
#   anthropic-version: 2026-10-21        required, pin it
#   anthropic-beta: feature-2026-01-01   only for betas, comma-separated
#   x-api-key / Authorization: Bearer    pick one, never both


# ---------------------------------------------------------------------------
# 8. Demo
# ---------------------------------------------------------------------------


async def main() -> None:
    client = httpx.AsyncClient(
        base_url="https://api.anthropic.com",
        headers={"content-type": "application/json", "anthropic-version": "2026-10-21",
                 "x-api-key": os.environ.get("ANTHROPIC_API_KEY", "mock-key")},
        transport=mock_transport(MockApi()), timeout=httpx.Timeout(60.0))

    async with client:
        print("--- cached system prompt: request shape ---")
        body = cached_system_body("How do I return an item?")
        print("  system blocks:", [{k: (v[:40] + '...' if k == 'text' else v)
                                    for k, v in b.items()} for b in body["system"]])

        print("\n--- what the usage numbers mean ---")
        print("  cold:", cache_report({"input_tokens": 12_000, "cache_creation_input_tokens": 0,
                                       "cache_read_input_tokens": 0}))
        print("  write:", cache_report({"input_tokens": 120, "cache_creation_input_tokens": 11_880,
                                        "cache_read_input_tokens": 0}))
        print("  warm:", cache_report({"input_tokens": 120, "cache_creation_input_tokens": 0,
                                       "cache_read_input_tokens": 11_880}))

        print("\n--- prefix stability check ---")
        stable = [cached_system_body(q) for q in ("question one", "question two")]
        assert_stable_prefix(stable)
        print("  stable prefix across different questions: OK")

        unstable = list(stable)
        from datetime import datetime
        unstable.append({**stable[0],
                         "system": [{"type": "text",
                                     "text": f"Today is {datetime.now()}. " + BIG_INSTRUCTIONS,
                                     "cache_control": {"type": "ephemeral"}}]})
        try:
            assert_stable_prefix(unstable)
        except AssertionError as e:
            print(f"  caught the classic bug: {str(e)[:90]}...")

        print("\n--- growing conversation keeps caching ---")
        history: list[dict[str, Any]] = []
        for turn in range(3):
            b = cached_conversation_body(history, f"turn {turn}")
            marks = sum(
                1 for m in b["messages"]
                if not isinstance(m["content"], str)
                for blk in m["content"] if "cache_control" in blk
            )
            print(f"  turn {turn}: {len(b['messages'])} messages, "
                  f"{marks} message-level breakpoint(s)")
            history = [*history, {"role": "user", "content": f"turn {turn}"},
                       {"role": "assistant", "content": "ok"}]

        print("\n--- thinking + effort bodies ---")
        for effort in ("low", "high", "max"):
            b = thinking_body("Prove it.", effort=effort)
            print(f"  effort={effort:<5} thinking={b['thinking']} "
                  f"max_tokens={b['max_tokens']} stream={b['stream']}")

        print("\n--- tool list ordering ---")
        tools = [{"name": "zebra", "description": "z", "input_schema": {"type": "object"}},
                 {"name": "alpha", "description": "a", "input_schema": {"type": "object"}}]
        b1 = cached_tools_body(tools, "hi")
        b2 = cached_tools_body(list(reversed(tools)), "hi")
        print(f"  sorted -> same fingerprint: "
              f"{prefix_fingerprint(b1) == prefix_fingerprint(b2)}")


if __name__ == "__main__":
    asyncio.run(main())
