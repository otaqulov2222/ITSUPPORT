from __future__ import annotations

from app.ai.orchestrator import _print_queue_reply, _read_text_block
from app.ai.prompts import VISION_VERBATIM_RULE
from app.ai.safety import is_risky
from app.ai.visual_guides import classify_problem, is_print_queue_issue


def test_printer_queue_phrases_are_detected() -> None:
    assert is_print_queue_issue("Printerda zadacha qolib ketgan")
    assert is_print_queue_issue("очередь печати застряла")
    assert is_print_queue_issue("F-Kassa: Проблема с принтером")
    assert classify_problem("Проблема с принтером") == "print_queue"


def test_plain_printer_problem_is_not_queue() -> None:
    assert not is_print_queue_issue("chek chiqmayapti")
    assert classify_problem("chek chiqmayapti") == "printer"


def test_read_block_keeps_verbatim_dialog_text_on_next_line() -> None:
    vision = "📋 Ekrandagi matn:\n«Проблема с принтером»\n\n🔍 Muammo: chek chiqmayapti\n✅ Yechim:\n1) OK"
    assert _read_text_block(vision) == "📋 Ekrandagi matn: «Проблема с принтером»"


def test_read_block_empty_when_no_marker() -> None:
    assert _read_text_block("🔍 Muammo: test") == ""


def test_queue_reply_is_safe_and_has_menu_steps() -> None:
    for lang in ("uz", "ru"):
        text = _print_queue_reply(lang)
        assert not is_risky(text)
        assert "Очистить очередь печати" in text
        assert "Просмотр очереди печати" in text


def test_vision_rule_forbids_guessing_error_names() -> None:
    assert "O'QILMADI" in VISION_VERBATIM_RULE
    assert "TAXMIN QILMANG" in VISION_VERBATIM_RULE
