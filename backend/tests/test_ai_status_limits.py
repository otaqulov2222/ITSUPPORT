from __future__ import annotations

from datetime import datetime, timezone
from types import SimpleNamespace

from app.ai.providers.cloudflare_provider import estimate_neurons
from app.api.v1.stats import _fmt_int, _limit_from_errors


def _row(provider: str, error: str, model: str = "vision") -> SimpleNamespace:
    return SimpleNamespace(
        provider=provider,
        model=model,
        error=error,
        created_at=datetime(2026, 12, 11, 11, 4, tzinfo=timezone.utc),
    )


def test_cloudflare_neuron_estimate_matches_published_price() -> None:
    # 1M input token = $0.293 → 0.293 / 0.011 * 1000 ≈ 26 636 neyron
    assert round(estimate_neurons("@cf/meta/llama-3.3-70b-instruct-fp8-fast", 1_000_000, 0)) == 26636
    # 1M output token = $2.253 → ≈ 204 818 neyron
    assert round(estimate_neurons("@cf/meta/llama-3.3-70b-instruct-fp8-fast", 0, 1_000_000)) == 204818


def test_cloudflare_neuron_estimate_unknown_model_is_none() -> None:
    assert estimate_neurons("@cf/unknown/model", 1000, 100) is None


def test_groq_limit_parsed_from_429_message_with_model() -> None:
    raw = (
        "Groq vision error 429: {\"error\":{\"message\":\"Rate limit reached for model `qwen/qwen3.8-27b` "
        "in organization `org_x` service tier `on_demand` on tokens per day (TPD): Limit 200000, Used 198794, "
        "Requested 3542. Please try again in 16m49s.\"}}"
    )
    found = _limit_from_errors([_row("groq", raw)], "groq")
    assert found is not None
    assert found["model"] == "qwen/qwen3.8-27b"
    assert found["limit"] == 200000


def test_groq_limit_ignores_other_providers_and_non_429() -> None:
    assert _limit_from_errors([_row("gemini", "boom")], "groq") is None
    assert _limit_from_errors([_row("groq", "Groq text error 503")], "groq") is None


def test_gemini_daily_quota_parsed_but_per_minute_ignored() -> None:
    per_day = (
        '{"error": {"details": [{"quotaMetric": "generate_content_free_tier_requests", '
        '"quotaId": "GenerateRequestsPerDayPerProjectPerModel-FreeTier", "quotaValue": "500"}]}}'
    )
    per_min = (
        '{"error": {"details": [{"quotaId": "GenerateRequestsPerMinutePerProjectPerModel-FreeTier", '
        '"quotaValue": "15"}]}}'
    )
    found = _limit_from_errors([_row("gemini", per_day)], "gemini")
    assert found is not None and found["limit"] == 500
    assert _limit_from_errors([_row("gemini", per_min)], "gemini") is None


def test_fmt_int_uses_space_separator() -> None:
    assert _fmt_int(1234567) == "1 234 567"
