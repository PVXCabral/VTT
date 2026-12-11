"""Claude backend: request shape, schema translation and stop-reason handling, offline."""

import asyncio
import json
from types import SimpleNamespace

import pytest

from core.config import LLMConfig, settings
from core.schemas import RoundResolution
from logic.llm import anthropic_provider
from logic.llm.errors import LLMOutputTruncatedError, LLMResolutionError
from logic.llm.response_schemas import participant_schema
from logic.llm_manager import LLMContextManager


class FakeMessages:
    """Records each ``beta.messages.create`` call and replays a canned response."""

    def __init__(self, text: str, stop_reason: str = "end_turn") -> None:
        self.text = text
        self.stop_reason = stop_reason
        self.calls: list[dict] = []

    async def create(self, **params):
        self.calls.append(params)
        return SimpleNamespace(
            stop_reason=self.stop_reason,
            content=[
                SimpleNamespace(type="thinking", thinking=""),
                SimpleNamespace(type="text", text=self.text),
            ],
            usage=SimpleNamespace(
                input_tokens=100,
                cache_read_input_tokens=900,
                cache_creation_input_tokens=0,
                output_tokens=50,
            ),
        )


class FakeAnthropic:
    def __init__(self, messages: FakeMessages) -> None:
        self.beta = SimpleNamespace(messages=messages)

    async def close(self) -> None:
        pass


def walk(node):
    """Yield every dict in a JSON schema."""
    if isinstance(node, dict):
        yield node
        for value in node.values():
            yield from walk(value)
    elif isinstance(node, list):
        for value in node:
            yield from walk(value)


@pytest.fixture
def claude(monkeypatch):
    monkeypatch.setattr(settings.llm, "provider", "anthropic")
    monkeypatch.setattr(settings.llm, "model_name", "claude-opus-5-5")
    monkeypatch.setattr(settings.llm, "reasoning_effort", "none")


def run_round(messages: FakeMessages):
    manager = LLMContextManager(FakeAnthropic(messages))
    schema = participant_schema(RoundResolution, ("Ana", "Bia"), provider="anthropic")
    prompt = [
        {"role": "system", "content": "You are the DM."},
        {"role": "system", "content": "Second instruction."},
        {"role": "user", "content": "Ana abre a porta. Bia acende a tocha."},
    ]
    result, text = asyncio.run(manager._parse_attempt(prompt, schema, "round", 10, 0))
    return manager, result, text


def test_split_messages_moves_system_entries_to_top_level():
    system, turns = anthropic_provider.split_messages(
        [
            {"role": "system", "content": "A"},
            {"role": "system", "content": "B"},
            {"role": "user", "content": "u"},
            {"role": "assistant", "content": "a"},
        ]
    )
    assert system == "A\n\nB"
    assert turns == [{"role": "user", "content": "u"}, {"role": "assistant", "content": "a"}]


def test_schema_has_only_supported_keywords_and_closed_objects():
    schema = anthropic_provider.json_schema(
        participant_schema(RoundResolution, ("Ana", "Bia"), provider="anthropic")
    )
    for node in walk(schema):
        assert not set(node) & anthropic_provider._UNSUPPORTED_KEYWORDS - {"format"} or (
            "properties" in node
        )
        if node.get("type") == "object":
            assert node.get("additionalProperties") is False
    resolutions = schema["properties"]["player_resolutions"]
    assert resolutions["required"] == ["Ana", "Bia"]
    assert "minLength" not in json.dumps(schema)


def test_round_request_shape_and_usage(claude):
    reply = {
        "player_resolutions": {"Ana": "A porta range.", "Bia": "A tocha acende."},
        "global_narrative": "O corredor se ilumina.",
    }
    messages = FakeMessages(json.dumps(reply, ensure_ascii=False))
    manager, result, text = run_round(messages)

    assert result.player_resolutions["Ana"] == "A porta range."
    assert json.loads(text) == reply
    call = messages.calls[0]
    assert call["model"] == "claude-opus-5-5"
    assert call["system"] == "You are the DM.\n\nSecond instruction."
    assert call["messages"][0]["role"] == "user"
    assert call["cache_control"] == {"type": "ephemeral"}
    assert call["fallbacks"] == "default"
    assert call["betas"] == [anthropic_provider.FALLBACK_BETA]
    assert call["output_config"]["effort"] == "low"
    assert call["output_config"]["format"]["type"] == "json_schema"
    assert call["max_tokens"] > anthropic_provider.THINKING_HEADROOM_TOKENS
    for forbidden in ("temperature", "top_p", "thinking", "tool_choice"):
        assert forbidden not in call
    # Cache reads count as prompt tokens and are reported as cached.
    assert manager.last_request["input_tokens"] == 1000
    assert manager.last_request["cached_tokens"] == 900
    assert manager.last_request["completion_tokens"] == 50


def test_refusal_commits_nothing(claude):
    with pytest.raises(LLMResolutionError):
        run_round(FakeMessages("", stop_reason="refusal"))


def test_max_tokens_is_reported_as_truncation(claude):
    with pytest.raises(LLMOutputTruncatedError):
        run_round(FakeMessages('{"player_resolutions": {', stop_reason="max_tokens"))


def test_reply_that_breaks_the_schema_is_rejected(claude):
    # Missing players are caught later by the engine's semantic checks; a reply
    # that is not the schema's shape fails here.
    bad = json.dumps({"player_resolutions": {"Ana": "x", "Bia": "y"}})
    with pytest.raises(LLMResolutionError):
        run_round(FakeMessages(bad))


def test_sampling_overrides_are_rejected_for_claude():
    with pytest.raises(ValueError):
        LLMConfig(provider="anthropic", system_prompt="DM", temperature=0.7)
    LLMConfig(provider="anthropic", system_prompt="DM")


def test_narration_follows_scenario_language_with_claude(claude):
    from logic.llm import prompts

    assert "language the scenario" in prompts.game_language_instruction()
