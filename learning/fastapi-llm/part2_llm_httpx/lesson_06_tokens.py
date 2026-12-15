"""
PART 2, LESSON 6 — TOKEN COUNTING, BUDGETS AND CONTEXT MANAGEMENT
=================================================================

Run:  python part2_llm_httpx/lesson_06_tokens.py

RULE ZERO
---------
DO NOT USE tiktoken. It is OpenAI's tokenizer. On Claude it undercounts by
roughly 15-20% on prose and much more on code or non-English text. Every
budget built on it is wrong in the dangerous direction.

The authoritative count comes from the API:

    POST /v1/messages/count_tokens
    { "model": "...", "messages": [...], "system": ..., "tools": [...] }
    -> { "input_tokens": 1234 }

It is free, fast, stateless, and model-specific — pass the SAME model you
will use for inference. It counts the whole request, tools and system prompt
included, which is exactly what you are billed for.

WHERE TOKENS GO
---------------
    input_tokens                 fresh prompt text        full price
    cache_creation_input_tokens  written to cache         ~1.25x price
    cache_read_input_tokens      read from cache          ~0.1x price
    output_tokens                generated                ~5x input price

Output is the expensive part. "Be concise" is a cost optimisation.
"""

from __future__ import annotations

import asyncio
import json
import os
import sys
from dataclasses import dataclass
from typing import Any

import httpx

sys.path.insert(0, os.path.dirname(__file__))
from _mock_api import MockApi, mock_transport  # noqa: E402

MODEL = "claude-opus-5-5"
CONTEXT_WINDOW = 1_000_000     # claude-opus-5-5; ask GET /v1/models to be sure
MAX_OUTPUT = 128_000


# ---------------------------------------------------------------------------
# 1. Counting
# ---------------------------------------------------------------------------


async def count_tokens(
    client: httpx.AsyncClient,
    messages: list[dict[str, Any]],
    *,
    system: Any = None,
    tools: list[dict] | None = None,
    model: str = MODEL,
) -> int:
    body: dict[str, Any] = {"model": model, "messages": messages}
    if system is not None:
        body["system"] = system
    if tools:
        body["tools"] = tools
    r = await client.post("/v1/messages/count_tokens", json=body)
    r.raise_for_status()
    return r.json()["input_tokens"]


# A LOCAL estimate, for when you cannot afford the round trip (e.g. deciding
# whether to even try). Deliberately pessimistic. Use it to pre-filter, then
# confirm with the API.
def rough_estimate(text: str) -> int:
    """~3.5 chars/token for English prose; code and CJK are denser."""
    return int(len(text) / 3.5) + 1


# ---------------------------------------------------------------------------
# 2. Discovering a model's real limits
# ---------------------------------------------------------------------------
# GET /v1/models/{id} -> max_input_tokens (the context window),
#                        max_tokens (the output cap), capabilities
# There is no `context_window` field. Cache this; it does not change often.


async def model_limits(client: httpx.AsyncClient, model: str = MODEL) -> dict[str, Any]:
    r = await client.get(f"/v1/models/{model}")
    if r.status_code != 200:
        return {"max_input_tokens": CONTEXT_WINDOW, "max_tokens": MAX_OUTPUT,
                "_source": "fallback constants"}
    return r.json()


# ---------------------------------------------------------------------------
# 3. A budget you check BEFORE sending
# ---------------------------------------------------------------------------


@dataclass
class TokenBudget:
    context_window: int = CONTEXT_WINDOW
    max_output: int = 16_000
    reserve: int = 2_000              # headroom for tools, system growth, drift

    @property
    def max_input(self) -> int:
        return self.context_window - self.max_output - self.reserve

    def check(self, input_tokens: int) -> tuple[bool, str]:
        if input_tokens > self.max_input:
            over = input_tokens - self.max_input
            return False, (f"{input_tokens:,} input tokens is {over:,} over the "
                           f"{self.max_input:,} budget — trim, summarise or chunk")
        pct = input_tokens / self.max_input
        if pct > 0.8:
            return True, f"{pct:.0%} of budget used — compaction is due"
        return True, f"{pct:.0%} of budget used"


# ---------------------------------------------------------------------------
# 4. Trimming a conversation to fit
# ---------------------------------------------------------------------------
# Strategies, worst to best:
#   truncate the middle    cheap, loses the thread
#   drop oldest turns      simple, standard; keep the system prompt + last turns
#   summarise the dropped  one extra cheap call, keeps continuity  <- default
#   server-side compaction let the API summarise (beta `compact-2026-01-12`)
#
# NEVER silently truncate the user's own current message. Tell them.


async def trim_history(
    client: httpx.AsyncClient,
    messages: list[dict[str, Any]],
    *,
    system: Any = None,
    budget: TokenBudget,
    keep_recent: int = 6,
) -> tuple[list[dict[str, Any]], int]:
    """Drop oldest turns until it fits. Returns (messages, dropped_count)."""
    kept = list(messages)
    dropped = 0
    while True:
        total = await count_tokens(client, kept, system=system)
        ok, _ = budget.check(total)
        if ok or len(kept) <= keep_recent:
            return kept, dropped
        # Drop a whole user+assistant PAIR so roles keep alternating, and
        # never drop a tool_use without its matching tool_result.
        kept = kept[2:]
        dropped += 2


async def summarise_and_replace(
    client: httpx.AsyncClient, old: list[dict[str, Any]]
) -> dict[str, Any]:
    """Compact dropped turns into one short synthetic user message."""
    transcript = "\n".join(
        f"{m['role']}: {m['content'] if isinstance(m['content'], str) else json.dumps(m['content'])[:400]}"
        for m in old
    )
    r = await client.post("/v1/messages", json={
        "model": "claude-haiku-5-5",                  # cheap model for a cheap job
        "max_tokens": 1024,
        "output_config": {"effort": "low"},
        "system": "Summarise the conversation in under 150 words. Keep decisions, "
                  "names, numbers and open questions. Drop pleasantries.",
        "messages": [{"role": "user", "content": transcript}],
    })
    r.raise_for_status()
    text = "".join(b["text"] for b in r.json()["content"] if b["type"] == "text")
    return {"role": "user", "content": f"[Summary of earlier conversation]\n{text}"}


# ---------------------------------------------------------------------------
# 5. Chunking a document that does not fit
# ---------------------------------------------------------------------------


def chunk_text(text: str, max_tokens_per_chunk: int, overlap_tokens: int = 200) -> list[str]:
    """Split on paragraph boundaries, not mid-sentence."""
    approx_chars = max_tokens_per_chunk * 3.5
    overlap_chars = int(overlap_tokens * 3.5)
    paragraphs = text.split("\n\n")
    chunks: list[str] = []
    current = ""
    for para in paragraphs:
        if len(current) + len(para) + 2 > approx_chars and current:
            chunks.append(current)
            current = current[-overlap_chars:] + "\n\n" + para   # overlap for context
        else:
            current = f"{current}\n\n{para}" if current else para
    if current:
        chunks.append(current)
    return chunks


# ---------------------------------------------------------------------------
# 6. Tracking real spend
# ---------------------------------------------------------------------------

PRICES = {   # $ per million tokens; keep in config, they change
    "claude-opus-5-5": {"in": 4.00, "out": 20.00, "cache_read": 0.20, "cache_write": 5.00},
    "claude-sonnet-5-5": {"in": 2.00, "out": 10.00, "cache_read": 0.10, "cache_write": 2.50},
    "claude-haiku-5-5": {"in": 0.10, "out": 0.50, "cache_read": 0.01, "cache_write": 0.125},
}


@dataclass
class UsageTracker:
    input_tokens: int = 0
    output_tokens: int = 0
    cache_read: int = 0
    cache_write: int = 0
    calls: int = 0
    model: str = MODEL

    def record(self, usage: dict[str, int]) -> None:
        self.calls += 1
        self.input_tokens += usage.get("input_tokens", 0)
        self.output_tokens += usage.get("output_tokens", 0)
        self.cache_read += usage.get("cache_read_input_tokens", 0)
        self.cache_write += usage.get("cache_creation_input_tokens", 0)

    @property
    def cost_usd(self) -> float:
        p = PRICES.get(self.model, PRICES[MODEL])
        return (self.input_tokens * p["in"] + self.output_tokens * p["out"]
                + self.cache_read * p["cache_read"] + self.cache_write * p["cache_write"]
                ) / 1_000_000

    @property
    def cache_hit_rate(self) -> float:
        billed_input = self.input_tokens + self.cache_read + self.cache_write
        return self.cache_read / billed_input if billed_input else 0.0

    def report(self) -> str:
        return (f"{self.calls} calls | in={self.input_tokens:,} out={self.output_tokens:,} "
                f"cache_read={self.cache_read:,} | cache hit {self.cache_hit_rate:.0%} "
                f"| ${self.cost_usd:.4f}")


# ---------------------------------------------------------------------------
# 7. Demo
# ---------------------------------------------------------------------------


async def main() -> None:
    client = httpx.AsyncClient(
        base_url="https://api.anthropic.com",
        headers={"content-type": "application/json", "anthropic-version": "2026-10-21",
                 "x-api-key": os.environ.get("ANTHROPIC_API_KEY", "mock-key")},
        transport=mock_transport(MockApi()), timeout=httpx.Timeout(30.0))

    async with client:
        print("--- counting ---")
        msgs = [{"role": "user", "content": "Explain the ASGI specification in detail."}]
        n = await count_tokens(client, msgs, system="You are terse.")
        print(f"  API count: {n} tokens")
        print(f"  rough local estimate: {rough_estimate(msgs[0]['content'])} "
              "(use only as a pre-filter)")

        print("\n--- tools and system prompts are billed too ---")
        tools = [{"name": "search", "description": "Search the web",
                  "input_schema": {"type": "object",
                                   "properties": {"q": {"type": "string"}},
                                   "required": ["q"]}}]
        bare = await count_tokens(client, msgs)
        with_extras = await count_tokens(client, msgs, system="x" * 400, tools=tools)
        print(f"  messages only: {bare}  |  + system + 1 tool: {with_extras} "
              f"(+{with_extras - bare})")

        print("\n--- budget checks ---")
        budget = TokenBudget(context_window=200_000, max_output=16_000)
        print(f"  max_input = {budget.max_input:,}")
        for n in (1_000, 150_000, 190_000):
            ok, why = budget.check(n)
            print(f"  {n:>8,} -> {'OK ' if ok else 'NO '} {why}")

        print("\n--- trimming a long history ---")
        history = [{"role": "user" if i % 2 == 0 else "assistant",
                    "content": f"turn {i}: " + "word " * 200} for i in range(20)]
        tiny = TokenBudget(context_window=4_000, max_output=1_000, reserve=200)
        kept, dropped = await trim_history(client, history, budget=tiny, keep_recent=4)
        print(f"  {len(history)} turns -> {len(kept)} kept, {dropped} dropped")
        summary = await summarise_and_replace(client, history[:dropped])
        print(f"  replacement: {summary['content'][:70]}...")

        print("\n--- chunking ---")
        doc = "\n\n".join(f"Paragraph {i}. " + "content " * 60 for i in range(40))
        chunks = chunk_text(doc, max_tokens_per_chunk=2000, overlap_tokens=100)
        counts = [await count_tokens(client, [{"role": "user", "content": c}])
                  for c in chunks[:3]]
        print(f"  {len(doc):,} chars -> {len(chunks)} chunks; first three: {counts} tokens")

        print("\n--- usage tracking ---")
        tracker = UsageTracker()
        for _ in range(3):
            r = await client.post("/v1/messages", json={
                "model": MODEL, "max_tokens": 256,
                "messages": [{"role": "user", "content": "hi"}]})
            tracker.record(r.json()["usage"])
        tracker.cache_read = 48_000      # pretend a warm cache, to show the maths
        tracker.input_tokens += 2_000
        print("  " + tracker.report())


if __name__ == "__main__":
    asyncio.run(main())
