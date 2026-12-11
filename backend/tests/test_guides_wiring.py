from __future__ import annotations

from app.ai.orchestrator import AIReply, _attach_guide


def _reply(text: str = "javob") -> AIReply:
    return AIReply(text=text, confidence="VERIFIED", model="test")


def test_known_problem_gets_step_images() -> None:
    reply = _attach_guide(_reply(), "chek chiqmayapti", "uz")
    assert len(reply.guide_images) == 1, "printer muammosiga 1 ta yig'ma rasm-kartochka yuborilishi kerak"
    assert "bitta rasmda" in reply.text or "одной картинке" in reply.text


def test_freeze_gets_guide_images() -> None:
    reply = _attach_guide(_reply(), "F-Kassa не отвечает, закрыть программу", "ru")
    assert reply.guide_images


def test_printer_queue_gets_no_cable_images() -> None:
    reply = _attach_guide(_reply(), "Printerda zadacha qolib ketgan", "uz")
    assert reply.guide_images == []


def test_greeting_gets_no_guide() -> None:
    reply = _attach_guide(_reply("Salom!"), "salom", "uz")
    assert reply.guide_images == []
    assert reply.text == "Salom!"
