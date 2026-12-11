from __future__ import annotations

from datetime import datetime, timezone

from app.ai.gemini_limits import WINDOW_DAYS, build_gemini_limits_report, limit_for

FLASH_LITE = "gemini-3.5-flash-lite"
NOW = datetime(2026, 12, 11, 12, 0, tzinfo=timezone.utc)  # Pacific: 2026-12-11 04:00


def _model(report: dict, model: str) -> dict:
    return next(m for m in report["models"] if m["model"] == model)


def test_limit_table_matches_ai_studio_screenshot() -> None:
    lim = limit_for(FLASH_LITE)
    assert lim is not None
    assert (lim.rpm, lim.tpm, lim.rpd) == (15, 250_000, 500)


def test_rpd_resets_at_pacific_midnight_not_utc() -> None:
    rows = [
        (FLASH_LITE, datetime(2026, 12, 11, 6, 30, tzinfo=timezone.utc), 10, 1),  # PT 12-10 22:30
        (FLASH_LITE, datetime(2026, 12, 11, 8, 30, tzinfo=timezone.utc), 10, 1),  # PT 12-11 00:30
    ]
    report = build_gemini_limits_report(rows, now=NOW)
    m = _model(report, FLASH_LITE)
    by_day = {d["date"]: d["requests"] for d in m["daily"]}
    assert by_day["2026-12-10"] == 1
    assert by_day["2026-12-11"] == 1
    assert m["rpd_peak"] == 1


def test_rpm_and_input_tpm_peaks_use_one_minute_bucket() -> None:
    minute = datetime(2026, 12, 11, 11, 5, 10, tzinfo=timezone.utc)
    rows = [
        (FLASH_LITE, minute.replace(second=1), 100, 999),
        (FLASH_LITE, minute.replace(second=20), 200, 999),
        (FLASH_LITE, minute.replace(second=50), 300, 999),
        (FLASH_LITE, datetime(2026, 12, 11, 11, 6, 0, tzinfo=timezone.utc), 50, 0),
    ]
    m = _model(build_gemini_limits_report(rows, now=NOW), FLASH_LITE)
    assert m["rpm_peak"] == 3
    # TPM faqat input tokenlar: 100 + 200 + 300 = 600 (output 999 hisobga olinmaydi)
    assert m["tpm_peak"] == 600
    assert m["requests_window"] == 4
    assert m["used_by_bot"] is True


def test_rows_outside_window_are_ignored() -> None:
    old = datetime(2026, 10, 1, 12, 0, tzinfo=timezone.utc)
    m = _model(build_gemini_limits_report([(FLASH_LITE, old, 500, 10)], now=NOW), FLASH_LITE)
    assert m["requests_window"] == 0
    assert m["rpd_peak"] == 0
    assert m["used_by_bot"] is False


def test_daily_series_covers_full_window_and_unused_models_are_zero() -> None:
    report = build_gemini_limits_report([], now=NOW)
    assert report["window_days"] == WINDOW_DAYS
    for m in report["models"]:
        assert len(m["daily"]) == WINDOW_DAYS
        assert m["rpm_peak"] == m["tpm_peak"] == m["rpd_peak"] == 0
        assert m["used_by_bot"] is False
    assert report["window_end"] == "2026-12-11"
