"""Claude (Anthropic Messages API) backend for the structured game requests.

The rest of the engine speaks the OpenAI chat format: a list of ``{"role", "content"}``
dicts where leading ``system`` entries carry instructions, and a Pydantic schema the
reply must satisfy. This module translates that shape to the Messages API, asks for a
JSON reply constrained by ``output_config.format``, validates it with the same Pydantic
model, and returns usage counters under the names ``logic.usage`` already reads.
"""

from __future__ import annotations

from types import SimpleNamespace
from typing import Any

import anthropic
from pydantic import BaseModel

from core.config import settings

# Server-side refusal fallback: if Claude declines a turn, the API re-runs it on a
# fallback model inside the same call ("default" picks the model by refusal category).
FALLBACK_BETA = "server-side-fallback-2026-07-01"

# Thinking cannot be disabled on Claude Opus 5.5; ``effort`` is the depth control.
# AnyWorld's "none" (its best-tested setting) maps to the lowest effort.
_EFFORT = {"none": "low", "low": "low", "medium": "medium", "high": "high"}

# Thinking tokens count against ``max_tokens``. Reserve room so a structured reply is
# not cut off by reasoning; AnyWorld's own caps only budget the visible JSON.
THINKING_HEADROOM_TOKENS = 8_192

# JSON Schema keywords structured outputs does not accept (validated client-side by
# Pydantic after the reply arrives instead).
_UNSUPPORTED_KEYWORDS = frozenset(
    {
        "uniqueItems",
        "minItems",
        "maxItems",
        "minLength",
        "maxLength",
        "pattern",
        "format",
        "minimum",
        "maximum",
        "exclusiveMinimum",
        "exclusiveMaximum",
        "multipleOf",
    }
)
_NAME_MAPS = frozenset({"properties", "$defs", "definitions", "patternProperties"})


def create_client() -> anthropic.AsyncAnthropic:
    """Build the async client; credentials resolve the SDK's usual way.

    ``AD_LLM__API_KEY`` wins when set. Otherwise the SDK reads ``ANTHROPIC_API_KEY``
    or an ``ant auth login`` profile.
    """
    options: dict[str, Any] = {
        "timeout": settings.llm.request_timeout_seconds,
        "max_retries": 0,  # provider.execute measures and retries each attempt itself.
    }
    if settings.llm.api_key and settings.llm.api_key != "sk-no-key-required":
        options["api_key"] = settings.llm.api_key
    return anthropic.AsyncAnthropic(**options)


def split_messages(
    messages: list[dict[str, str]],
) -> tuple[str, list[dict[str, str]]]:
    """Move every ``system`` entry to the top-level system prompt.

    AnyWorld only places system entries at the start of a request, so joining them
    keeps their order and meaning. The remaining turns keep their roles; the API
    merges consecutive same-role turns.
    """
    system_parts = [m["content"] for m in messages if m["role"] == "system"]
    turns = [
        {"role": m["role"], "content": m["content"]} for m in messages if m["role"] != "system"
    ]
    if not turns or turns[0]["role"] != "user":
        turns.insert(0, {"role": "user", "content": "Begin."})
    return "\n\n".join(system_parts), turns


def json_schema(schema: type[BaseModel]) -> dict[str, Any]:
    """Return the model's JSON schema without keywords structured outputs rejects."""

    def strip(node: Any) -> Any:
        if isinstance(node, dict):
            return {
                key: (
                    {name: strip(child) for name, child in value.items()}
                    if key in _NAME_MAPS
                    else strip(value)
                )
                for key, value in node.items()
                if key not in _UNSUPPORTED_KEYWORDS
            }
        if isinstance(node, list):
            return [strip(value) for value in node]
        return node

    return strip(schema.model_json_schema())


def effort(reasoning_effort: str) -> str:
    """Map AnyWorld's reasoning setting to a Messages API effort level."""
    return _EFFORT[reasoning_effort]


def usage_counters(usage: Any) -> SimpleNamespace | None:
    """Expose Messages API usage under the OpenAI-style names ``logic.usage`` reads."""
    if usage is None:
        return None
    fresh = getattr(usage, "input_tokens", 0) or 0
    cache_read = getattr(usage, "cache_read_input_tokens", 0) or 0
    cache_write = getattr(usage, "cache_creation_input_tokens", 0) or 0
    output = getattr(usage, "output_tokens", 0) or 0
    prompt = fresh + cache_read + cache_write
    return SimpleNamespace(
        prompt_tokens=prompt,
        completion_tokens=output,
        total_tokens=prompt + output,
        prompt_tokens_details=SimpleNamespace(cached_tokens=cache_read),
    )


class Refused(Exception):
    """Claude (and its fallback) declined the request."""


class Truncated(Exception):
    """The reply hit ``max_tokens`` before the JSON was complete."""


async def parse(
    client: anthropic.AsyncAnthropic,
    messages: list[dict[str, str]],
    schema: type[BaseModel],
    max_tokens: int,
    reasoning_effort: str,
) -> tuple[BaseModel, str, Any]:
    """Send one structured request and return ``(validated, raw_text, response)``.

    Raises ``Refused`` or ``Truncated`` for those stop reasons, Pydantic's
    ``ValidationError`` / ``ValueError`` for an unusable reply, and the SDK's typed
    errors for transport and API failures.
    """
    system, turns = split_messages(messages)
    response = await client.beta.messages.create(
        model=settings.llm.model_name,
        max_tokens=max_tokens + THINKING_HEADROOM_TOKENS,
        system=system,
        messages=turns,
        # Auto-caching: the stable prefix (system prompt, scenario, earlier rounds)
        # is billed at the cache-read rate on the following rounds.
        cache_control={"type": "ephemeral"},
        output_config={
            "effort": effort(reasoning_effort),
            "format": {"type": "json_schema", "schema": json_schema(schema)},
        },
        betas=[FALLBACK_BETA],
        fallbacks="default",
    )
    if response.stop_reason == "refusal":
        raise Refused()
    if response.stop_reason == "max_tokens":
        raise Truncated()
    text = next((block.text for block in response.content if block.type == "text"), None)
    if text is None:
        raise ValueError("Model returned no text block.")
    # JSON-mode validation: strict models accept enum values as strings here.
    return schema.model_validate_json(text), text, response
