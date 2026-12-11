"""Gemini API bepul reja limitlari va bizning trafik bo'yicha 28 kunlik cho'qqilar.

Limitlar Google AI Studio → Rate Limit sahifasidan olingan (2026-12-11 skrinshot, Free tier).
Google limitlarni o'zgartirishi mumkin — o'zgarganda shu jadvalni yangilang.

Cho'qqilar faqat bizning bot orqali o'tgan muvaffaqiyatli so'rovlardan hisoblanadi.
AI Studio esa loyihadagi barcha trafikni (test skriptlar ham) hisoblaydi, shuning uchun
u ko'rsatgan raqamlar bizniki bilan teng bo'lmasligi mumkin.
"""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from typing import Iterable
from zoneinfo import ZoneInfo

PACIFIC = ZoneInfo("America/Los_Angeles")  # RPD kvotasi Pacific yarim tunda yangilanadi
WINDOW_DAYS = 28


@dataclass(frozen=True)
class GeminiLimit:
    model: str
    label: str
    category: str
    rpm: int
    tpm: int  # input tokens per minute
    rpd: int


GEMINI_FREE_LIMITS: tuple[GeminiLimit, ...] = (
    GeminiLimit("gemini-3.8-flash", "Gemini 3.8 Flash", "Text-out models", 5, 250_000, 20),
    GeminiLimit("gemini-3.6-flash", "Gemini 3.6 Flash", "Text-out models", 5, 250_000, 20),
    GeminiLimit("gemini-3-flash-preview", "Gemini 3 Flash", "Text-out models", 5, 250_000, 20),
    GeminiLimit("gemini-3.5-flash-lite", "Gemini 3.5 Flash Lite", "Text-out models", 15, 250_000, 500),
    GeminiLimit("gemini-3.1-flash-lite", "Gemini 3.1 Flash Lite", "Text-out models", 15, 250_000, 500),
)


def limit_for(model: str) -> GeminiLimit | None:
    for lim in GEMINI_FREE_LIMITS:
        if lim.model == model:
            return lim
    return None


# (model, created_at, input_tokens, output_tokens)
UsageRow = tuple[str, datetime, int, int]


def build_gemini_limits_report(
    rows: Iterable[UsageRow],
    now: datetime,
    days: int = WINDOW_DAYS,
) -> dict:
    """Oxirgi `days` Pacific kun ichidagi cho'qqilarni (RPM, input TPM, RPD) hisoblaydi."""
    if now.tzinfo is None:
        now = now.replace(tzinfo=timezone.utc)
    today_pt = now.astimezone(PACIFIC).date()
    window = [today_pt - timedelta(days=i) for i in range(days - 1, -1, -1)]
    window_set = set(window)
    start_day: date = window[0]

    # Kunlik agregatlar
    day_reqs: dict[str, dict[date, int]] = defaultdict(lambda: defaultdict(int))
    day_peak_rpm: dict[str, dict[date, int]] = defaultdict(lambda: defaultdict(int))
    day_peak_tpm: dict[str, dict[date, int]] = defaultdict(lambda: defaultdict(int))
    # Daqiqalik bucketlar (kesim: UTC daqiqa; PT siljishi butun soat bo'lgani uchun daqiqa mos keladi)
    minute_reqs: dict[str, dict[datetime, int]] = defaultdict(lambda: defaultdict(int))
    minute_tokens: dict[str, dict[datetime, int]] = defaultdict(lambda: defaultdict(int))
    tokens_window: dict[str, int] = defaultdict(int)
    reqs_window: dict[str, int] = defaultdict(int)

    for model, created_at, in_tok, _out_tok in rows:
        if created_at.tzinfo is None:
            created_at = created_at.replace(tzinfo=timezone.utc)
        pt_day = created_at.astimezone(PACIFIC).date()
        if pt_day not in window_set:
            continue
        minute = created_at.replace(second=0, microsecond=0)
        day_reqs[model][pt_day] += 1
        minute_reqs[model][minute] += 1
        minute_tokens[model][minute] += int(in_tok or 0)
        tokens_window[model] += int(in_tok or 0)
        reqs_window[model] += 1

    for model, buckets in minute_reqs.items():
        for minute, n in buckets.items():
            pt_day = minute.astimezone(PACIFIC).date()
            day_peak_rpm[model][pt_day] = max(day_peak_rpm[model][pt_day], n)
            tok = minute_tokens[model][minute]
            day_peak_tpm[model][pt_day] = max(day_peak_tpm[model][pt_day], tok)

    def _series(model: str) -> list[dict]:
        return [
            {
                "date": d.isoformat(),
                "requests": day_reqs[model].get(d, 0),
                "peak_rpm": day_peak_rpm[model].get(d, 0),
                "peak_tpm": day_peak_tpm[model].get(d, 0),
            }
            for d in window
        ]

    models_out: list[dict] = []
    for lim in GEMINI_FREE_LIMITS:
        series = _series(lim.model)
        rpm_peak = max((p["peak_rpm"] for p in series), default=0)
        tpm_peak = max((p["peak_tpm"] for p in series), default=0)
        rpd_peak = max((p["requests"] for p in series), default=0)
        models_out.append(
            {
                "model": lim.model,
                "label": lim.label,
                "category": lim.category,
                "rpm_limit": lim.rpm,
                "tpm_limit": lim.tpm,
                "rpd_limit": lim.rpd,
                "rpm_peak": rpm_peak,
                "tpm_peak": tpm_peak,
                "rpd_peak": rpd_peak,
                "requests_window": reqs_window.get(lim.model, 0),
                "input_tokens_window": tokens_window.get(lim.model, 0),
                "used_by_bot": reqs_window.get(lim.model, 0) > 0,
                "daily": series,
            }
        )

    return {
        "window_days": days,
        "window_start": start_day.isoformat(),
        "window_end": today_pt.isoformat(),
        "timezone": "America/Los_Angeles",
        "models": models_out,
        "note": (
            "Cho'qqilar faqat bizning bot trafigidan hisoblangan. RPD Pacific yarim tunda, "
            "RPM/TPM daqiqa kesimida. Google AI Studio loyihadagi barcha trafikni hisoblaydi, "
            "shuning uchun uning raqamlari yuqoriroq bo'lishi mumkin."
        ),
    }
