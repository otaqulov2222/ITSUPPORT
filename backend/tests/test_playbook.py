from __future__ import annotations

import json
from pathlib import Path

import pytest

from app.ai.orchestrator import _match_verified_vision_rule, _resolve_vision_rule
from app.ai.playbook import (
    PlaybookError,
    all_entries,
    code_cues,
    find_by_code,
    find_entry,
    load_playbook,
    parse_playbook,
)
from app.ai.prompts import VISION_CODE_BLOCK

GOLDEN = Path(__file__).parent / "fixtures" / "playbook_golden.json"


def test_playbook_loads_and_has_entries() -> None:
    entries = load_playbook()
    assert len(entries) >= 12
    assert len({e.id for e in entries}) == len(entries)


def test_golden_outputs_unchanged_after_playbook_migration() -> None:
    """Playbook'ga o'tishdan oldingi barcha javoblar aynan saqlanishi kerak."""
    golden = json.loads(GOLDEN.read_text(encoding="utf-8"))
    mismatches = []
    for key, expected in golden.items():
        lang, _, text = key.partition("|")
        got = _match_verified_vision_rule(text, lang)
        if got != expected:
            mismatches.append(key)
    assert not mismatches, f"javob o'zgardi: {mismatches[:5]}"


@pytest.mark.parametrize("entry", [e for e in all_entries() if e.code])
def test_each_code_cue_resolves_to_its_own_entry(entry) -> None:
    found = find_entry(entry.cue)
    assert found is not None, entry.code
    assert found.id == entry.id, f"{entry.code}: cue {found.id} ga tushdi"


@pytest.mark.parametrize("entry", [e for e in all_entries() if e.code])
def test_code_lookup_returns_entry(entry) -> None:
    assert find_by_code(entry.code) is entry


def test_vision_prompt_lists_every_code() -> None:
    for entry in all_entries():
        if entry.code:
            assert entry.code in VISION_CODE_BLOCK
    assert "OTHER" in VISION_CODE_BLOCK


def test_hallucinated_text_resolved_by_code() -> None:
    hallucinated = "📋 Ekrandagi matn: «Файл уже используется в конфликте с другим»"
    rule, read_line = _resolve_vision_rule(hallucinated, "ARG_INVALID", "uz")
    assert rule is not None and "Сброс настройки" in rule
    assert read_line.startswith("🧾 Aniqlangan xato")


def test_code_cues_mapping_matches_entries() -> None:
    cues = code_cues()
    assert cues["ARG_INVALID"].startswith("Аргументы имеют неверный тип")
    assert set(cues) == {e.code for e in all_entries() if e.code}


def test_new_entry_is_picked_up_without_code_changes() -> None:
    data = {
        "entries": [
            {
                "id": "demo_new_case",
                "match": ["тестовая ошибка 777"],
                "answer_uz": "🔍 Muammo: demo.\n\n✅ Yechim:\n1. Test qadam.",
                "answer_ru": "🔍 Проблема: demo.",
            }
        ]
    }
    entries = parse_playbook(data)
    assert len(entries) == 1
    entry = entries[0]
    assert entry.answer("uz").startswith("🔍 Muammo: demo.")
    assert entry.answer("ru") == "🔍 Проблема: demo."
    assert any(
        kind == "sub" and value == "тестовая ошибка 777"
        for kind, value in entry.clauses
    )


def test_all_and_regex_clauses_work() -> None:
    data = {
        "entries": [
            {
                "id": "combo",
                "match": [{"all": ["alpha", {"re": "beta\\s+gamma"}]}],
                "answer_uz": "ok",
            }
        ]
    }
    (entry,) = parse_playbook(data)
    from app.ai import playbook as pb

    assert pb._clause_matches(entry.clauses[0], "ALPHA beta  gamma", "alpha beta  gamma")
    assert not pb._clause_matches(entry.clauses[0], "alpha only", "alpha only")


@pytest.mark.parametrize(
    "data, message",
    [
        ({"entries": []}, "bo'sh"),
        ({"entries": [{"id": "a", "match": ["x"]}]}, "answer_uz"),
        ({"entries": [{"id": "a", "match": ["x"], "answer_uz": "y"}, {"id": "a", "match": ["z"], "answer_uz": "y"}]}, "takroriy id"),
        ({"entries": [{"id": "a", "match": [{"re": "("}], "answer_uz": "y"}]}, "regex"),
        ({"entries": [{"id": "a", "match": [{"fn": "nope"}], "answer_uz": "y"}]}, "noma'lum funksiya"),
        ({"entries": [{"id": "a", "match": [], "answer_uz": "y"}]}, "'match'"),
        ({"entries": [{"id": "a", "code": "X", "match": ["x"], "answer_uz": "y"}]}, "cue"),
        (
            {
                "entries": [
                    {"id": "a", "code": "X", "cue": "c", "vision_hint": "h", "match": ["x"], "answer_uz": "y"},
                    {"id": "b", "code": "x", "cue": "c", "vision_hint": "h", "match": ["z"], "answer_uz": "y"},
                ]
            },
            "takroriy code",
        ),
    ],
)
def test_invalid_playbook_is_rejected(data: dict, message: str) -> None:
    with pytest.raises(PlaybookError, match=message):
        parse_playbook(data)


def test_bundled_playbook_file_is_valid_json() -> None:
    path = Path(__file__).resolve().parents[1] / "app" / "ai" / "playbook.json"
    json.loads(path.read_text(encoding="utf-8"))


# --- Foydalanuvchi bergan qo'shimcha holatlar (router, bo'sh jadval, klaviatura, qora ekran, ko'k ekran)

from app.ai.orchestrator import _match_verified_vision_rule as _mvr  # noqa: E402
from app.ai.orchestrator import _resolve_vision_rule as _rvr  # noqa: E402


def test_router_text_gets_three_step_answer() -> None:
    res = _mvr("router ishlamayapti, internet yo'q", "uz")
    assert res is not None
    assert "rozetkadan" in res
    assert "5 daqiqa" in res
    assert "2–3 daqiqa" in res


def test_empty_grid_by_code_gives_reset_steps() -> None:
    rule, read_line = _rvr("📋 Ekrandagi matn: «F-Kassa»", "EMPTY_GRID", "uz")
    assert rule is not None
    assert "Сброс настройки" in rule and "Yes" in rule
    assert read_line.startswith("🧾")


def test_vision_solution_text_does_not_trigger_keywords() -> None:
    text = (
        "📋 Ekrandagi matn: «F-Kassa»\n\n"
        "🔍 Muammo: Dorilar ro'yxati ochilmagan.\n\n"
        "✅ Yechim:\n1. Internet va router tekshiring"
    )
    rule, _ = _rvr(text, None, "uz")
    assert rule is None


def test_keyboard_black_screen_bsod_text_answers() -> None:
    assert "USB" in (_mvr("klaviatura ishlamayapti", "uz") or "")
    assert "Rozetka" in (_mvr("ekran qora", "uz") or "")
    assert "Ko'k ekran" in (_mvr("ko'k ekran chiqdi", "uz") or "")


def test_read_part_stops_at_solution_sections() -> None:
    from app.ai.orchestrator import _read_part

    text = "📋 Ekrandagi matn: «A»\n«B»\n\n🔍 Muammo: x\n✅ Yechim: y"
    assert _read_part(text) == "📋 Ekrandagi matn: «A»\n«B»\n"
