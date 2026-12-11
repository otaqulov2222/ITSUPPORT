from __future__ import annotations

from app.ai.orchestrator import _smalltalk_reply


def test_greeting_and_how_are_you_get_short_reply_without_footer() -> None:
    text = _smalltalk_reply("salom qalisan", "uz")
    assert text is not None
    assert "Yaxshiman" in text
    assert "Telegram" not in text and "Telefon" not in text


def test_plain_greeting() -> None:
    assert _smalltalk_reply("salom", "uz") == "Salom! Qanday yordam bera olaman?"


def test_how_are_you_alone() -> None:
    assert _smalltalk_reply("qalisan", "uz") is not None


def test_thanks() -> None:
    assert _smalltalk_reply("rahmat", "uz") == "Arzimaydi! Yana savol bo'lsa yozing."


def test_how_are_you_without_greeting_does_not_start_with_salom() -> None:
    # Foydalanuvchi salomlashmagan — javobda «Salom» bo'lmasligi kerak
    text = _smalltalk_reply("qandaysan", "uz")
    assert text is not None
    assert "Salom" not in text
    assert text.startswith("Yaxshiman")


def test_acknowledgement_is_short_and_has_no_footer() -> None:
    text = _smalltalk_reply("ajoyib", "uz")
    assert text == "Xursandman! Yana savol bo'lsa yozing."


def test_thanks_with_closing_phrase() -> None:
    text = _smalltalk_reply("boldi muammo bolsa etaman rahmat", "uz")
    assert text == "Arzimaydi! Muammo bo'lsa, bemalol yozing."


def test_farewell() -> None:
    assert _smalltalk_reply("xayr", "uz") is not None


def test_feedback_with_technical_word_goes_to_llm() -> None:
    assert _smalltalk_reply("ajoyib lekin biroz ishlash kerak", "uz") is None


def test_bare_problem_statement_goes_to_llm() -> None:
    assert _smalltalk_reply("muammo bor", "uz") is None


def test_russian_greeting_and_how() -> None:
    assert _smalltalk_reply("Здравствуйте, как дела?", "ru") is not None


def test_technical_message_is_not_smalltalk() -> None:
    assert _smalltalk_reply("salom, printer ishlamayapti", "uz") is None
    assert _smalltalk_reply("qalisan chek chiqmayapti", "uz") is None
    assert _smalltalk_reply("Компьютер очень медленно работает", "ru") is None


def test_long_message_is_not_smalltalk() -> None:
    assert _smalltalk_reply("salom men bugun ertalab kassaga kirganimdan beri hamma narsa boshqacha", "uz") is None
