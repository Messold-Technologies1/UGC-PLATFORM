"""
PART 2, LESSON 8 — TOOL USE: THE AGENT LOOP, BY HAND
====================================================

Run:  python part2_llm_httpx/lesson_08_tool_loop.py

THE LOOP IS FIVE LINES OF LOGIC
-------------------------------
    while True:
        response = POST /v1/messages (messages, tools)
        append response.content to messages as the assistant turn
        if response.stop_reason != "tool_use": break
        run every tool_use block
        append ALL tool_result blocks as ONE user message

That is the entire "agent framework". Everything else is error handling,
budgets and observability.

HARD RULES
----------
  * Return results for EVERY tool_use block in ONE user message. Splitting
    them across messages teaches the model to stop calling tools in parallel.
  * Append the assistant's raw `content` list, never just the text — you
    would drop the tool_use blocks and the next request would be invalid.
  * A failed tool returns a tool_result with `is_error: true`. Do not drop
    it, and do not raise: the model can often recover.
  * `tool_choice: {"type":"any"}` and `{"type":"tool", ...}` return 400 on
    current models. Use `auto` and name the tool in the prompt.
  * ALWAYS cap the iterations. A loop with no cap is an unbounded bill.
  * Parse tool input with json.loads — never string-match the raw input.
"""

from __future__ import annotations

import asyncio
import json
import os
import sys
import time
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from typing import Any

import httpx
from pydantic import BaseModel, Field, ValidationError

sys.path.insert(0, os.path.dirname(__file__))
from _mock_api import MockApi, mock_transport  # noqa: E402

MODEL = "claude-opus-5-5"


# ---------------------------------------------------------------------------
# 1. Defining a tool
# ---------------------------------------------------------------------------
# A tool is: a name, a DESCRIPTION the model actually reads, and a JSON
# Schema. The description is prompt engineering — "Get weather" is worse than
# "Get the current weather for a city. Use for 'what's it like in X'
# questions. Returns temperature in Celsius."


class WeatherArgs(BaseModel):
    location: str = Field(description="City name, e.g. 'Paris' or 'Paris, TX'")
    unit: str = Field("celsius", description="celsius or fahrenheit")


class SearchArgs(BaseModel):
    query: str = Field(description="Search terms")
    limit: int = Field(5, ge=1, le=20)


@dataclass
class Tool:
    name: str
    description: str
    args_model: type[BaseModel]
    handler: Callable[..., Awaitable[Any]]
    strict: bool = True

    def to_api(self) -> dict[str, Any]:
        schema = self.args_model.model_json_schema()
        schema["additionalProperties"] = False
        schema.setdefault("required", list(schema.get("properties", {})))
        schema.pop("title", None)                 # the MODEL's title
        for prop in schema.get("properties", {}).values():
            prop.pop("title", None)               # each FIELD's title
        # Note the care here: pop "title" from each property SCHEMA, never
        # from the properties MAP — a field actually named `title` would
        # otherwise vanish from the schema you send.
        spec: dict[str, Any] = {
            "name": self.name,
            "description": self.description,
            "input_schema": schema,
        }
        if self.strict:
            # Guarantees `input` validates against the schema.
            spec["strict"] = True
        return spec


# ---------------------------------------------------------------------------
# 2. The handlers
# ---------------------------------------------------------------------------


async def get_weather(location: str, unit: str = "celsius") -> dict[str, Any]:
    await asyncio.sleep(0.01)
    return {"location": location, "temperature": 18 if unit == "celsius" else 64,
            "unit": unit, "conditions": "sunny"}


async def search(query: str, limit: int = 5) -> dict[str, Any]:
    await asyncio.sleep(0.01)
    return {"query": query,
            "results": [{"title": f"Result {i} for {query}"} for i in range(1, limit + 1)]}


async def divide(a: float, b: float) -> float:
    return a / b            # raises ZeroDivisionError — on purpose, see below


class DivideArgs(BaseModel):
    a: float
    b: float


REGISTRY: dict[str, Tool] = {
    t.name: t for t in [
        Tool("get_weather",
             "Get the current weather for a city. Use this for any question about "
             "current conditions or temperature. Returns temperature and conditions.",
             WeatherArgs, get_weather),
        Tool("search",
             "Search the web for recent information. Use when the answer depends on "
             "facts you may not know or that change over time.",
             SearchArgs, search),
        Tool("divide", "Divide a by b.", DivideArgs, divide),
    ]
}


# ---------------------------------------------------------------------------
# 3. Executing one tool call, safely
# ---------------------------------------------------------------------------


async def run_tool(block: dict[str, Any], *, timeout_s: float = 20.0) -> dict[str, Any]:
    """Always returns a tool_result block — success or failure."""
    name, call_id = block.get("name", ""), block["id"]
    tool = REGISTRY.get(name)

    def result(content: Any, *, error: bool = False) -> dict[str, Any]:
        return {
            "type": "tool_result",
            "tool_use_id": call_id,              # MUST match the tool_use id
            "content": content if isinstance(content, str) else json.dumps(content),
            **({"is_error": True} if error else {}),
        }

    if tool is None:
        return result(f"Unknown tool '{name}'. Available: {', '.join(REGISTRY)}", error=True)

    try:
        # Validate the model's arguments against YOUR schema before running.
        # With strict:true this should always pass, but a truncated stream or
        # a schema change can still produce garbage. Never skip this.
        args = tool.args_model.model_validate(block.get("input") or {})
    except ValidationError as e:
        return result(f"Invalid arguments: {e.errors(include_url=False)}", error=True)

    try:
        async with asyncio.timeout(timeout_s):
            value = await tool.handler(**args.model_dump())
        return result(value)
    except TimeoutError:
        return result(f"Tool '{name}' timed out after {timeout_s}s", error=True)
    except Exception as e:
        # Return the error TO THE MODEL. It frequently recovers by retrying
        # with different arguments. Log the traceback on your side.
        return result(f"{type(e).__name__}: {e}", error=True)


# ---------------------------------------------------------------------------
# 4. The loop
# ---------------------------------------------------------------------------


@dataclass
class LoopResult:
    text: str
    messages: list[dict[str, Any]]
    iterations: int
    tool_calls: int
    usage: dict[str, int] = field(default_factory=dict)
    stopped_because: str = "end_turn"
    elapsed_s: float = 0.0


async def agent_loop(
    client: httpx.AsyncClient,
    user_message: str,
    *,
    tools: list[Tool] | None = None,
    system: str | None = None,
    max_iterations: int = 8,
    max_tool_calls: int = 20,
    token_budget: int = 200_000,
    on_event: Callable[[str, Any], None] | None = None,
    runner: Callable[[dict[str, Any]], Awaitable[dict[str, Any]]] = run_tool,
) -> LoopResult:
    tools = tools or list(REGISTRY.values())
    tool_specs = [t.to_api() for t in tools]
    messages: list[dict[str, Any]] = [{"role": "user", "content": user_message}]
    usage = {"input_tokens": 0, "output_tokens": 0}
    calls = 0
    started = time.perf_counter()
    emit = on_event or (lambda *_: None)

    for iteration in range(1, max_iterations + 1):
        body: dict[str, Any] = {
            "model": MODEL,
            "max_tokens": 8192,
            "messages": messages,
            "tools": tool_specs,
            "tool_choice": {"type": "auto"},       # `any`/`tool` are 400s now
            "output_config": {"effort": "medium"},
        }
        if system:
            body["system"] = system

        r = await client.post("/v1/messages", json=body)
        r.raise_for_status()
        msg = r.json()

        for k in usage:
            usage[k] += msg["usage"].get(k, 0)
        if usage["input_tokens"] + usage["output_tokens"] > token_budget:
            emit("budget_exceeded", usage)
            return LoopResult(_text(msg), messages, iteration, calls, usage,
                              "token_budget", time.perf_counter() - started)

        # Append the RAW content list — thinking blocks and tool_use blocks
        # must survive into the next request unmodified.
        messages.append({"role": "assistant", "content": msg["content"]})
        emit("assistant", msg)

        stop = msg.get("stop_reason")
        if stop == "refusal":
            return LoopResult("", messages, iteration, calls, usage, "refusal",
                              time.perf_counter() - started)
        if stop == "max_tokens":
            return LoopResult(_text(msg), messages, iteration, calls, usage, "max_tokens",
                              time.perf_counter() - started)
        if stop != "tool_use":
            return LoopResult(_text(msg), messages, iteration, calls, usage, "end_turn",
                              time.perf_counter() - started)

        blocks = [b for b in msg["content"] if b["type"] == "tool_use"]
        if calls + len(blocks) > max_tool_calls:
            emit("tool_cap", calls)
            messages.append({"role": "user", "content": [
                {"type": "tool_result", "tool_use_id": b["id"],
                 "content": "Tool call budget exhausted. Answer with what you have.",
                 "is_error": True} for b in blocks]})
            continue

        for b in blocks:
            emit("tool_call", b)
        # Parallel blocks -> run them concurrently.
        results = await asyncio.gather(*(runner(b) for b in blocks))
        calls += len(results)
        for res in results:
            emit("tool_result", res)

        # ALL results, ONE user message.
        messages.append({"role": "user", "content": results})

    return LoopResult("Reached the iteration cap without finishing.", messages,
                      max_iterations, calls, usage, "max_iterations",
                      time.perf_counter() - started)


def _text(msg: dict[str, Any]) -> str:
    return "".join(b["text"] for b in msg["content"] if b["type"] == "text")


# ---------------------------------------------------------------------------
# 5. What the conversation looks like on the wire
# ---------------------------------------------------------------------------
#  messages: [
#    {"role":"user","content":"What's the weather in Paris?"},
#    {"role":"assistant","content":[
#        {"type":"text","text":"Let me check."},
#        {"type":"tool_use","id":"toolu_01","name":"get_weather",
#         "input":{"location":"Paris"}}]},
#    {"role":"user","content":[
#        {"type":"tool_result","tool_use_id":"toolu_01",
#         "content":"{\"temperature\": 18}"}]},
#    {"role":"assistant","content":[{"type":"text","text":"It's 18C and sunny."}]}
#  ]


# ---------------------------------------------------------------------------
# 6. Human-in-the-loop approval
# ---------------------------------------------------------------------------
# For anything destructive or costly, pause between the tool_use block and
# running it. The pending call is just data — you can serialise `messages`,
# store it, ask a human, and resume later in a different process.


DANGEROUS = {"delete_records", "send_email", "charge_card", "deploy"}


async def loop_with_approval(
    client: httpx.AsyncClient, user_message: str,
    approve: Callable[[dict[str, Any]], Awaitable[bool]],
) -> LoopResult:
    async def guarded(block: dict[str, Any]) -> dict[str, Any]:
        if block["name"] in DANGEROUS and not await approve(block):
            return {"type": "tool_result", "tool_use_id": block["id"],
                    "content": "The user declined this action.", "is_error": True}
        return await run_tool(block)

    # The loop takes the runner as a parameter, so swapping in a guarded one
    # needs no monkeypatching.
    return await agent_loop(client, user_message, runner=guarded)


# ---------------------------------------------------------------------------
# 7. Streaming the loop
# ---------------------------------------------------------------------------
# The loop works identically over a stream — accumulate the message (see
# lesson 3's StreamAccumulator), then branch on stop_reason. Streaming lets
# you show "Searching the web..." the instant the tool_use block starts,
# instead of after the whole turn.


# ---------------------------------------------------------------------------
# 8. Tool-surface design (worth more than any code here)
# ---------------------------------------------------------------------------
# * FEWER, BIGGER tools beat many tiny ones. 40 tools confuse the model and
#   cost tokens on every single request.
# * Name and describe tools as if for a new colleague: when to use it, what
#   it returns, what it does NOT do.
# * Return COMPACT results. A 50k-token tool result is paid for on every
#   subsequent turn of the conversation.
# * Make errors instructive: "City not found. Try 'Paris, FR'" beats "404".
# * Keep tool definitions BYTE-STABLE between calls — the tool list is the
#   first thing in the cached prefix, so reordering it busts your cache.


async def main() -> None:
    api = MockApi(latency=0.01)
    client = httpx.AsyncClient(
        base_url="https://api.anthropic.com",
        headers={"content-type": "application/json", "anthropic-version": "2026-10-21",
                 "x-api-key": os.environ.get("ANTHROPIC_API_KEY", "mock-key")},
        transport=mock_transport(api), timeout=httpx.Timeout(60.0))

    def trace(kind: str, payload: Any) -> None:
        if kind == "tool_call":
            print(f"    -> calling {payload['name']}({json.dumps(payload['input'])})")
        elif kind == "tool_result":
            flag = " [ERROR]" if payload.get("is_error") else ""
            print(f"    <- result{flag}: {payload['content'][:90]}")

    async with client:
        print("--- tool definition sent to the API ---")
        print(json.dumps(REGISTRY["get_weather"].to_api(), indent=2))

        print("\n--- the loop ---")
        result = await agent_loop(client, "What's the weather in Paris?", on_event=trace)
        print(f"  answer: {result.text}")
        print(f"  iterations={result.iterations} tool_calls={result.tool_calls} "
              f"usage={result.usage} stopped={result.stopped_because} "
              f"in {result.elapsed_s:.2f}s")

        print("\n--- the resulting message list ---")
        for m in result.messages:
            if isinstance(m["content"], str):
                print(f"  {m['role']}: {m['content'][:70]}")
            else:
                for b in m["content"]:
                    if b["type"] == "text":
                        detail = b["text"]
                    elif b["type"] == "tool_use":
                        detail = f"{b['name']}({json.dumps(b['input'])})"
                    else:
                        detail = str(b.get("content"))
                    print(f"  {m['role']}: [{b['type']}] {detail[:70]}")

        print("\n--- tool errors come back as tool_result, not exceptions ---")
        for block in [
            {"id": "t1", "name": "divide", "input": {"a": 1, "b": 0}},
            {"id": "t2", "name": "get_weather", "input": {"unit": "kelvin"}},
            {"id": "t3", "name": "nonexistent", "input": {}},
        ]:
            res = await run_tool(block)
            print(f"  {block['name']:<12} is_error={res.get('is_error', False)} "
                  f"{res['content'][:80]}")

        print("\n--- human-in-the-loop approval (injected runner) ---")
        async def always_decline(block: dict[str, Any]) -> bool:
            print(f"    asking a human about {block['name']} -> declined")
            return False
        DANGEROUS.add("get_weather")          # pretend this one is destructive
        declined = await loop_with_approval(client, "Weather in Paris?", always_decline)
        DANGEROUS.discard("get_weather")
        print(f"  finished: {declined.stopped_because}, tool_calls={declined.tool_calls}")

        print("\n--- iteration cap stops a runaway loop ---")
        capped = await agent_loop(client, "Loop forever please", max_iterations=2)
        print(f"  stopped_because={capped.stopped_because} after "
              f"{capped.iterations} iterations, {capped.tool_calls} tool calls")


if __name__ == "__main__":
    asyncio.run(main())
