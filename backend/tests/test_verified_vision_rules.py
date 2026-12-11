from __future__ import annotations

from app.ai.orchestrator import _match_verified_vision_rule


def test_qarz_abonent_dative_and_uzbek_ocr_variants() -> None:
    ocr = (
        "📋 Ekrandagi matn: «F-KASSA. У вас имеется долг по Абонентской плате. "
        "Пожалуйста обратитесь в компанию FOM GROUP для оплаты задолженности. "
        "F-KASSA - Абонентка тош касса qarzingiz bor. Qarzni to'lash uchun FOM GROUP bilan bog'laning»"
    )
    res = _match_verified_vision_rule(ocr, "uz")
    assert res is not None
    assert "Проверить оплату" in res
    assert "Всё оплачено" in res
    assert "Продолжить" in res


def test_kontrol_chasy_unchecked_beats_10061() -> None:
    ocr = (
        "📋 Ekrandagi matn:\n«Контроль»\n«Часы» (galochka YO'Q)\n"
        "«Подключение к ФМ» (galochka BOR)\n"
        "«Ошибка ФМ http://127.0.0.1:3448/ipc/api Socket Error # 10061 Connection refused»"
    )
    res = _match_verified_vision_rule(ocr, "uz")
    assert res is not None
    assert "telefoningizdagi soat" in res
    assert "5 daqiqa" in res
    assert "Обновить" in res


def test_socket_10061_when_chasy_is_checked() -> None:
    ocr = (
        "📋 Ekrandagi matn:\n«Контроль»\n«Часы» (galochka BOR)\n"
        "«Подключение к ФМ» (galochka BOR)\n"
        "«Socket Error # 10061 Connection refused»"
    )
    res = _match_verified_vision_rule(ocr, "uz")
    assert res is not None
    assert "10061" in res
    assert "Обновить" in res


def test_all_other_verified_rules() -> None:
    assert "ESC" in (_match_verified_vision_rule("«Чек не фискализирован»", "uz") or "")
    assert "F-Kassa dasturini to'liq yoping" in (_match_verified_vision_rule("«Ошибка аутентификации»", "uz") or "")
    assert "Сброс настройки" in (_match_verified_vision_rule("«Аргументы имеют неверный тип»", "uz") or "")
    assert "Добавить ИКПУ" in (_match_verified_vision_rule("«Данный код маркировки выведен из оборота»", "uz") or "")
    assert "Skaner yoniq" in (_match_verified_vision_rule("«Не удается подключить сканер штрихкода»", "uz") or "")
    assert "Очистить очередь печати" in (_match_verified_vision_rule("«F-Kassa: Проблема с принтером»", "uz") or "")
    assert "MCR3500" in (_match_verified_vision_rule("«Контроль»\n«Подключение к ФМ» (galochka yo'q)", "uz") or "")


# --- Vision KOD (xato turi) bo'yicha tanlash -------------------------------

from app.ai.orchestrator import _CODE_CUES, _extract_code, _resolve_vision_rule  # noqa: E402


def test_extract_code_removes_kod_line() -> None:
    code, clean = _extract_code("📋 Ekrandagi matn: «X»\n\n🔍 Muammo: y\n\nKOD: arg_invalid")
    assert code == "ARG_INVALID"
    assert "KOD" not in clean
    assert clean.startswith("📋")


def test_extract_code_missing_returns_none() -> None:
    code, clean = _extract_code("📋 Ekrandagi matn: «X»")
    assert code is None
    assert clean == "📋 Ekrandagi matn: «X»"


def test_every_code_cue_has_a_verified_reply() -> None:
    for code, cue in _CODE_CUES.items():
        rule, _ = _resolve_vision_rule(cue, code, "uz")
        assert rule is not None, code


def test_arg_invalid_code_overrides_hallucinated_dialog_text() -> None:
    # Haqiqiy xato: «Аргументы имеют неверный тип...»; model esa noto'g'ri matn o'qigan.
    hallucinated = (
        "📋 Ekrandagi matn: «Файл уже используется в конфликте с другим»\n\n"
        "🔍 Muammo: Dorilar ro'yxati ochiq, Excel yoki Word ochilgan.\n\n"
        "✅ Yechim: Excelni yoping"
    )
    rule, read_line = _resolve_vision_rule(hallucinated, "ARG_INVALID", "uz")
    assert rule is not None
    assert "Сброс настройки" in rule
    assert "Excel" not in rule
    assert "Аргументы" in read_line


def test_readable_text_rule_wins_over_code() -> None:
    text = "📋 Ekrandagi matn: «Ошибка аутентификации»"
    rule, _ = _resolve_vision_rule(text, "ARG_INVALID", "uz")
    assert rule is not None
    assert "sessiya uzilgan" in rule


def test_other_code_without_known_text_returns_none() -> None:
    rule, read_line = _resolve_vision_rule("📋 Ekrandagi matn: «Noma'lum xato»", "OTHER", "uz")
    assert rule is None
    assert read_line == ""
