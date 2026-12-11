from __future__ import annotations

from app.ai.providers.groq_provider import GroqTextGenerator, _TEXT_FALLBACK_MODELS


def test_fallback_chain_uses_models_available_on_groq() -> None:
    # Groq'da 404 bergan eski nomlar zanjirda qolmasligi kerak
    assert "llama-3.3-70b-versatile" not in _TEXT_FALLBACK_MODELS
    assert "llama-3.1-8b-instant" not in _TEXT_FALLBACK_MODELS
    assert "qwen/qwen3-32b" not in _TEXT_FALLBACK_MODELS


def test_candidate_order_primary_then_fallbacks() -> None:
    gen = GroqTextGenerator(api_key="x", model="openai/gpt-oss-120b")
    assert gen._candidate_models() == [
        "openai/gpt-oss-120b",
        "openai/gpt-oss-20b",
        "qwen/qwen3.8-27b",
    ]


def test_rate_limit_delay_reads_try_again_hint() -> None:
    import httpx

    from app.ai.providers.groq_provider import _rate_limit_delay

    resp = httpx.Response(429, text="Rate limit reached ... Please try again in 12.5s.")
    assert 12.9 <= _rate_limit_delay(resp) <= 13.1

    resp_ms = httpx.Response(429, text="Please try again in 800ms.")
    assert _rate_limit_delay(resp_ms) == 2.0

    resp_long = httpx.Response(429, text="Please try again in 300s.")
    assert _rate_limit_delay(resp_long) == 25.0

    resp_none = httpx.Response(429, text="rate limited")
    assert _rate_limit_delay(resp_none) == 5.5
