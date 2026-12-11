from __future__ import annotations

from app.ai.visual_guides import match_guide


def test_keyboard_problem_does_not_get_fom_guide() -> None:
    # «ishlamayapti» umumiy so'z: FOM ochilmaydi qo'llanmasini chaqirmasligi kerak
    assert match_guide("Klaviatura ishlamayapti", lang="uz") is None


def test_debt_payment_does_not_get_terminal_guide() -> None:
    # «to'lovi» qarz savoliga HUMO terminal rasmini yubormasligi kerak
    assert match_guide("Qarz abonent to'lovi chiqyapti, nima qilay?", lang="uz") is None


def test_slow_computer_still_gets_its_guide() -> None:
    matched = match_guide("Компьютер очень медленно работает", lang="ru")
    assert matched is not None
    assert matched.guide.id == "sekin_qotish"


def test_specific_terminal_question_still_gets_terminal_guide() -> None:
    matched = match_guide("Humo terminal to'lovni qabul qilmayapti", lang="uz")
    assert matched is not None
    assert matched.guide.id == "humo_terminal"
