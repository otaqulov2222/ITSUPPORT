from __future__ import annotations

import logging
from pathlib import Path

from sqlalchemy import select
from telegram import (
    InlineKeyboardButton,
    InlineKeyboardMarkup,
    InlineQueryResultArticle,
    InputFile,
    InputTextMessageContent,
    KeyboardButton,
    ReplyKeyboardMarkup,
    ReplyKeyboardRemove,
    Update,
)
from telegram.ext import ContextTypes

from app.db.models import ProcessedTelegramUpdate
from app.db.session import SessionLocal
from app.services import conversation as conversation_service
from app.services.tickets import create_ticket_from_conversation

logger = logging.getLogger(__name__)

HELP_TEXT = (
    "VAKSINAMED IT yordam\n\n"
    "Muammoingizni oddiy tilida yozing yoki rasm yuboring.\n"
    "Buyruqlar:\n"
    "/start — ro'yxatdan o'tish\n"
    "/help — yordam\n"
    "/ticket — ticket ochish\n"
    "/operator — admin bilan bog'lanish\n"
)


async def _send_ai_reply(message, ai) -> int:
    """Send text + optional step images; return last telegram message id."""
    reply_text = ai.text
    if getattr(ai, "ask_screenshot", False):
        reply_text += (
            "\n\n📸 Iltimos, ekrandagi xato rasmini yuboring — aniqroq yordam beraman."
        )
    sent = await message.reply_text(reply_text[:4000], disable_web_page_preview=True)
    last_id = sent.message_id

    images = [gi for gi in (getattr(ai, "guide_images", None) or []) if Path(gi.path).is_file()]
    if not images:
        return last_id

    # One-by-one: har bir qadam alohida caption bilan aniqroq
    for gi in images[:8]:
        try:
            path = Path(gi.path)
            with path.open("rb") as fh:
                photo_msg = await message.reply_photo(
                    photo=InputFile(fh, filename=path.name),
                    caption=(gi.caption or "")[:1024],
                )
                last_id = photo_msg.message_id
        except Exception:
            logger.exception("Guide image send failed: %s", gi.path)
    return last_id


async def _mark_update(db, update_id: int) -> bool:
    existing = await db.get(ProcessedTelegramUpdate, update_id)
    if existing:
        return False
    db.add(ProcessedTelegramUpdate(update_id=update_id))
    await db.flush()
    return True


def _phone_keyboard():
    return ReplyKeyboardMarkup(
        [[KeyboardButton("Telefon raqamni ulashish", request_contact=True)]],
        resize_keyboard=True,
        one_time_keyboard=True,
    )


async def cmd_start(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    if not update.effective_user or not update.message:
        return
    async with SessionLocal() as db:
        if update.update_id and not await _mark_update(db, update.update_id):
            await db.commit()
            return
        account = await conversation_service.get_or_create_telegram_account(
            db,
            telegram_user_id=update.effective_user.id,
            chat_id=update.effective_chat.id if update.effective_chat else update.effective_user.id,
            username=update.effective_user.username,
            language_code=update.effective_user.language_code,
        )
        await db.commit()

        if account.registration_state == "VERIFIED" and account.employee_id:
            from app.db.models import Conversation
            convs = (
                await db.execute(
                    select(Conversation).where(Conversation.telegram_account_id == account.id)
                )
            ).scalars().all()
            for c in convs:
                c.ai_enabled = True
            await db.commit()
            await update.message.reply_text(
                "Xush kelibsiz! 👋\n\n"
                "Muammoni aniq tarzda matn ko'rinishida yozing yoki tiniq bo'lgan rasmni tashlang "
                "(rasmda muammo aniq ko'ringan bo'lsin).\n"
                "Rasmni muammoning izohi bilan birga yuborishingiz ham mumkin.",
                reply_markup=ReplyKeyboardRemove(),
            )
        else:
            await update.message.reply_text(
                "Assalomu alaykum! Davom etish uchun telefon raqamingizni ulashing.",
                reply_markup=_phone_keyboard(),
            )


async def handle_inline_query(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    """Live letter-by-letter branch search (Latin & Cyrillic) right inside Telegram."""
    iq = update.inline_query
    if not iq:
        return
    raw_q = (iq.query or "").strip()
    q = _norm_uz(raw_q)

    async with SessionLocal() as db:
        from app.db.models import Branch

        all_branches = _filter_visible_branches(
            (await db.execute(select(Branch).order_by(Branch.code.asc()))).scalars().all()
        )

    if q:
        matches = [
            b
            for b in all_branches
            if q in _norm_uz(b.name)
            or q in _norm_uz(b.code)
            or (raw_q.isdigit() and str(_branch_num(b.code) or "").startswith(raw_q))
        ]
    else:
        matches = all_branches

    offset = int(iq.offset) if (iq.offset and iq.offset.isdigit()) else 0
    page = matches[offset : offset + 50]
    next_offset = str(offset + 50) if (offset + 50) < len(matches) else ""

    results = []
    for b in page:
        num = _branch_num(b.code)
        title = f"🏥 {num}. {b.name}" if num else f"🏥 {b.code} — {b.name}"
        results.append(
            InlineQueryResultArticle(
                id=str(b.id),
                title=title,
                description=f"Kod: {b.code} • Tanlash uchun bosing",
                input_message_content=InputTextMessageContent(title),
            )
        )

    await iq.answer(results, cache_time=5, is_personal=False, next_offset=next_offset)


async def cmd_help(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    if update.message:
        await update.message.reply_text(HELP_TEXT)


def _normalize_uz_phone(raw: str) -> str | None:
    digits = "".join(ch for ch in (raw or "") if ch.isdigit())
    if len(digits) == 9:
        return f"+998{digits}"
    if len(digits) == 12 and digits.startswith("998"):
        return f"+{digits}"
    return None


async def cmd_reset(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    """Qayta ro'yxatdan o'tish (telefon -> ism -> filial)."""
    if not update.effective_user or not update.message:
        return
    async with SessionLocal() as db:
        if update.update_id and not await _mark_update(db, update.update_id):
            await db.commit()
            return
        account = await conversation_service.get_or_create_telegram_account(
            db,
            telegram_user_id=update.effective_user.id,
            chat_id=update.effective_chat.id if update.effective_chat else update.effective_user.id,
            username=update.effective_user.username,
            language_code=update.effective_user.language_code,
        )
        account.registration_state = "AWAITING_PHONE"
        account.employee_id = None
        account.phone = None
        account.pending_full_name = "__RESET__"
        from app.db.models import Conversation
        convs = (
            await db.execute(
                select(Conversation).where(Conversation.telegram_account_id == account.id)
            )
        ).scalars().all()
        for c in convs:
            c.ai_enabled = True
        await db.commit()
    await update.message.reply_text(
        "Ro'yxatdan o'tish qayta boshlandi.\n"
        "Telefon raqamingizni pastdagi tugma orqali ulashing yoki qo'lda yozing "
        "(masalan: `901234567` yoki `+998941234567`):",
        reply_markup=_phone_keyboard(),
    )


_CYR_TO_LAT = {
    "а": "a", "б": "b", "в": "v", "г": "g", "д": "d", "е": "e", "ё": "yo",
    "ж": "j", "з": "z", "и": "i", "й": "y", "к": "k", "л": "l", "м": "m",
    "н": "n", "о": "o", "п": "p", "р": "r", "с": "s", "т": "t", "у": "u",
    "ф": "f", "х": "x", "ц": "ts", "ч": "ch", "ш": "sh", "щ": "sh",
    "ъ": "", "ы": "i", "ь": "", "э": "e", "ю": "yu", "я": "ya",
    "ў": "o", "қ": "q", "ғ": "g", "ҳ": "h",
}


def _norm_uz(text: str) -> str:
    """Normalize Uzbek/Russian text (Cyrillic & Latin) for tolerant search."""
    s = (text or "").lower().strip()
    out = []
    for ch in s:
        out.append(_CYR_TO_LAT.get(ch, ch))
    res = "".join(out)
    for old, new in (("o'", "o"), ("g'", "g"), ("ʻ", ""), ("ʼ", ""), ("'", ""), ("h", "x"), ("-", " "), (".", " ")):
        res = res.replace(old, new)
    return " ".join(res.split())


def _branch_num(code: str) -> int | None:
    if code and code.upper().startswith("F-"):
        part = code[2:].lstrip("0") or "0"
        if part.isdigit():
            return int(part)
    return None


def _branch_label(b) -> str:
    num = _branch_num(b.code)
    if num is not None and num > 0:
        num_str = f"{num:03d}"
        raw = f"🏥 {num_str}. {b.name}"
    else:
        raw = f"🏥 {b.code} — {b.name}"
    # Telegram trims trailing spaces and centers button text.
    # Braille blank (\u2800) is NOT trimmed by Telegram, so padding with it aligns icons/numbers vertically.
    target_len = 24
    if len(raw) < target_len:
        raw = raw + ("\u2800" * (target_len - len(raw)))
    return raw[:64]


def _filter_visible_branches(branches):
    real = [b for b in branches if b.code != "F-000" and not b.code.startswith("TAS-")]
    return real if real else list(branches)


def _branch_keyboard(branches, include_all_btn: bool = False) -> ReplyKeyboardMarkup:
    visible = _filter_visible_branches(branches)
    rows = [[KeyboardButton("🔎 Filial qidirish")]]
    row = []
    for b in visible:
        row.append(KeyboardButton(_branch_label(b)))
        if len(row) == 2:
            rows.append(row)
            row = []
    if row:
        rows.append(row)
    if include_all_btn:
        rows.append([KeyboardButton("📋 Barcha filiallar")])
    if len(rows) == 1:
        rows.append([KeyboardButton("🏥   1. Аския")])
    return ReplyKeyboardMarkup(rows, resize_keyboard=True, one_time_keyboard=True)


async def handle_contact(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    if not update.message or not update.message.contact or not update.effective_user:
        return
    contact = update.message.contact
    if not contact.user_id or contact.user_id != update.effective_user.id:
        await update.message.reply_text("Faqat o'z telefon raqamingizni tugma orqali ulashing.")
        return

    async with SessionLocal() as db:
        if update.update_id and not await _mark_update(db, update.update_id):
            await db.commit()
            return
        account = await conversation_service.get_or_create_telegram_account(
            db,
            telegram_user_id=update.effective_user.id,
            chat_id=update.effective_chat.id if update.effective_chat else update.effective_user.id,
            username=update.effective_user.username,
            language_code=update.effective_user.language_code,
        )
        try:
            force_rereg = account.pending_full_name == "__RESET__"
            state, employee = await conversation_service.start_phone_registration(
                db, account, contact.phone_number, via_contact=True
            )
            if force_rereg:
                account.registration_state = "AWAITING_NAME"
                account.employee_id = None
                account.pending_full_name = None
                state = "AWAITING_NAME"
            await db.commit()
            if state == "VERIFIED" and employee:
                await update.message.reply_text(
                    f"Xush kelibsiz, {employee.full_name}! 👋\n\n"
                    "Muammoni aniq tarzda matn ko'rinishida yozing yoki tiniq bo'lgan rasmni tashlang "
                    "(rasmda muammo aniq ko'ringan bo'lsin).\n"
                    "Rasmni muammoning izohi bilan birga yuborishingiz ham mumkin.",
                    reply_markup=ReplyKeyboardRemove(),
                )
            else:
                await update.message.reply_text(
                    "Telefon qabul qilindi.\nIltimos, to'liq ismingizni yozing (masalan: Ali Valiyev).",
                    reply_markup=ReplyKeyboardRemove(),
                )
        except Exception as exc:
            await db.rollback()
            await update.message.reply_text(str(getattr(exc, "detail", exc)))


async def _ensure_verified(update: Update):
    if not update.effective_user or not update.message:
        return None, None
    async with SessionLocal() as db:
        account = await conversation_service.get_or_create_telegram_account(
            db,
            telegram_user_id=update.effective_user.id,
            chat_id=update.effective_chat.id if update.effective_chat else update.effective_user.id,
            username=update.effective_user.username,
            language_code=update.effective_user.language_code,
        )
        await db.commit()
        if account.registration_state != "VERIFIED" or not account.employee_id:
            await update.message.reply_text(
                "Avval telefon raqamingizni tasdiqlang: /start",
                reply_markup=_phone_keyboard(),
            )
            return None, None
        return account, db


async def handle_text(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    if not update.message or not update.message.text or not update.effective_user:
        return
    text = update.message.text.strip()
    if text.startswith("/"):
        return

    async with SessionLocal() as db:
        if update.update_id and not await _mark_update(db, update.update_id):
            await db.commit()
            return

        account = await conversation_service.get_or_create_telegram_account(
            db,
            telegram_user_id=update.effective_user.id,
            chat_id=update.effective_chat.id if update.effective_chat else update.effective_user.id,
            username=update.effective_user.username,
            language_code=update.effective_user.language_code,
        )

        # Self-registration steps
        if account.registration_state == "AWAITING_PHONE" or not account.phone:
            normalized = _normalize_uz_phone(text)
            if not normalized:
                await db.commit()
                await update.message.reply_text(
                    "Telefon raqamingizni pastdagi tugma orqali ulashing yoki qo'lda yozing "
                    "(masalan: `901234567` yoki `+998941234567`):",
                    reply_markup=_phone_keyboard(),
                )
                return
            try:
                force_rereg = account.pending_full_name == "__RESET__"
                state, employee = await conversation_service.start_phone_registration(
                    db, account, normalized
                )
                if force_rereg:
                    account.registration_state = "AWAITING_NAME"
                    account.employee_id = None
                    account.pending_full_name = None
                    state = "AWAITING_NAME"
                await db.commit()
                if state == "VERIFIED" and employee:
                    await update.message.reply_text(
                        f"Xush kelibsiz, {employee.full_name}! 👋\n\n"
                        "Muammoni aniq tarzda matn ko'rinishida yozing yoki tiniq bo'lgan rasmni tashlang "
                        "(rasmda muammo aniq ko'ringan bo'lsin).\n"
                        "Rasmni muammoning izohi bilan birga yuborishingiz ham mumkin.",
                        reply_markup=ReplyKeyboardRemove(),
                    )
                else:
                    await update.message.reply_text(
                        "Telefon qabul qilindi.\nIltimos, to'liq ismingizni yozing (masalan: Ali Valiyev).",
                        reply_markup=ReplyKeyboardRemove(),
                    )
            except Exception as exc:
                await db.rollback()
                await update.message.reply_text(str(getattr(exc, "detail", exc)))
            return

        if account.registration_state == "AWAITING_NAME":
            try:
                await conversation_service.complete_name_registration(db, account, text)
                await db.commit()
                inline_kb = InlineKeyboardMarkup(
                    [
                        [
                            InlineKeyboardButton(
                                "🔎 Filial qidirish va tanlash (jonli qidiruv)",
                                switch_inline_query_current_chat="",
                            )
                        ]
                    ]
                )
                await update.message.reply_text(
                    "🏥 Filialingizni tanlang:\n\n"
                    "Pastdagi «🔎 Filial qidirish va tanlash» tugmasini bosing — "
                    "barcha dorixonalar chapdan tekis ro'yxatda chiqadi va harf yozishingiz "
                    "bilan (lotin yoki kirillchada) jonli ravishda saralanib boradi.\n\n"
                    "Yoki filial raqamini/nomini to'g'ridan-to'g'ri yozib yuboring (masalan: 22 yoki Chilonzor).",
                    reply_markup=inline_kb,
                )
            except Exception as exc:
                await db.rollback()
                await update.message.reply_text(str(getattr(exc, "detail", exc)))
            return

        if account.registration_state == "AWAITING_BRANCH":
            try:
                from app.db.models import Branch

                all_branches = _filter_visible_branches(
                    (await db.execute(select(Branch).order_by(Branch.code.asc()))).scalars().all()
                )
                if text.strip() == "🔎 Filial qidirish":
                    await db.commit()
                    await update.message.reply_text(
                        "🔎 Qidirmoqchi bo'lgan filial nomini (lotin yoki kirillchada) "
                        "yoki raqamini yozing:\n"
                        "Masalan: `Chilonzor`, `Чилонзор`, `Askiya` yoki `22`",
                        reply_markup=ReplyKeyboardRemove(),
                    )
                    return

                if text.strip() == "📋 Barcha filiallar":
                    await db.commit()
                    await update.message.reply_text(
                        "🏥 Barcha filiallar ro'yxati — tanlang yoki nomini/raqamini yozing:",
                        reply_markup=_branch_keyboard(all_branches),
                    )
                    return

                clean = text.replace("🏥", "").replace("\u2800", "").strip()
                selected_branch = None

                # 1. Exact button tap ("001. Аския") or pure number ("22")
                if clean.isdigit():
                    target_code = f"F-{int(clean):03d}"
                    selected_branch = next((b for b in all_branches if b.code == target_code), None)
                if not selected_branch and "." in clean:
                    left = clean.split(".", 1)[0].strip()
                    if left.isdigit():
                        target_code = f"F-{int(left):03d}"
                        selected_branch = next((b for b in all_branches if b.code == target_code), None)

                # 2. Latin/Cyrillic tolerant search — ALWAYS show matching buttons so user can tap to select
                if not selected_branch:
                    q = _norm_uz(clean)
                    matches = [
                        b for b in all_branches
                        if q and (q in _norm_uz(b.name) or q in _norm_uz(b.code))
                    ]
                    if matches:
                        await db.commit()
                        await update.message.reply_text(
                            f"🔎 «{clean}» bo'yicha {len(matches)} ta filial topildi.\n"
                            "Pastdan kerakli dorixonani bosib tanlang:",
                            reply_markup=_branch_keyboard(matches, include_all_btn=True),
                        )
                        return

                full_name = account.pending_full_name or update.effective_user.full_name or "Xodim"
                employee = await conversation_service.complete_branch_registration(
                    db,
                    account,
                    branch_id=selected_branch.id if selected_branch else None,
                    branch_code_or_name=None if selected_branch else clean,
                    full_name=full_name,
                )
                branch = await db.get(Branch, employee.branch_id)
                await db.commit()
                b_num = _branch_num(branch.code) if branch else None
                b_title = f"{b_num}. {branch.name}" if (branch and b_num) else (branch.name if branch else "")
                await update.message.reply_text(
                    f"✅ Ro'yxatdan o'tdingiz: {employee.full_name}\n"
                    f"🏥 Filial: {b_title}\n\n"
                    "Endi muammoni aniq tarzda matn ko'rinishida yozing yoki tiniq bo'lgan rasmni tashlang "
                    "(rasmda muammo aniq ko'ringan bo'lsin).\n"
                    "Rasmni muammoning izohi bilan birga yuborishingiz ham mumkin.",
                    reply_markup=ReplyKeyboardRemove(),
                )
            except Exception as exc:
                await db.rollback()
                await update.message.reply_text(str(getattr(exc, "detail", exc)))
            return

        if account.registration_state != "VERIFIED" or not account.employee_id:
            await db.commit()
            await update.message.reply_text(
                "Avval telefon raqamingizni ulashing: /start",
                reply_markup=_phone_keyboard(),
            )
            return

        from app.db.models import Employee

        employee = await db.get(Employee, account.employee_id)
        if not employee:
            await db.commit()
            await update.message.reply_text("Xodim topilmadi. /start qilib qayta ro'yxatdan o'ting.")
            return

        conversation = await conversation_service.get_open_conversation(
            db,
            employee_id=employee.id,
            branch_id=employee.branch_id,
            telegram_account_id=account.id,
        )
        message = await conversation_service.add_message(
            db,
            conversation=conversation,
            sender_type="EMPLOYEE",
            content_text=text,
            content_type="TEXT",
            sender_employee_id=employee.id,
            telegram_message_id=update.message.message_id,
            telegram_update_id=update.update_id,
            idempotency_key=f"tg:{update.update_id}",
            language=account.language_code,
        )
        await db.commit()
        await conversation_service.publish_message_event(conversation, message)

        if conversation.ai_enabled:
            await update.message.chat.send_action("typing")
            async with SessionLocal() as db2:
                from app.ai.orchestrator import generate_support_reply

                conv = await db2.get(type(conversation), conversation.id)
                if not conv:
                    return
                ai = await generate_support_reply(
                    db2,
                    conversation_id=conv.id,
                    user_text=text,
                )
                if getattr(ai, "guide_images", None):
                    await update.message.chat.send_action("upload_photo")
                last_id = await _send_ai_reply(update.message, ai)
                store_text = ai.text
                if ai.ask_screenshot:
                    store_text += (
                        "\n\n📸 Iltimos, ekrandagi xato rasmini yuboring — aniqroq yordam beraman."
                    )
                ai_msg = await conversation_service.add_message(
                    db2,
                    conversation=conv,
                    sender_type="AI",
                    content_text=store_text,
                    content_type="IMAGE" if getattr(ai, "guide_images", None) else "TEXT",
                    telegram_message_id=last_id,
                    idempotency_key=f"ai:{update.update_id}",
                    ai_confidence=ai.confidence,
                    ai_model=ai.model,
                )
                await db2.commit()
                await conversation_service.publish_message_event(conv, ai_msg)
        else:
            await update.message.reply_text(
                "Xabaringiz administratorga yuborildi. Tez orada javob berishadi."
            )


async def handle_photo(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    if not update.message or not update.message.photo or not update.effective_user:
        return

    async with SessionLocal() as db:
        if update.update_id and not await _mark_update(db, update.update_id):
            await db.commit()
            return
        account = await conversation_service.get_or_create_telegram_account(
            db,
            telegram_user_id=update.effective_user.id,
            chat_id=update.effective_chat.id if update.effective_chat else update.effective_user.id,
            username=update.effective_user.username,
            language_code=update.effective_user.language_code,
        )
        if account.registration_state != "VERIFIED" or not account.employee_id:
            await db.commit()
            await update.message.reply_text("Avval /start orqali telefonni tasdiqlang.")
            return

        from app.db.models import Employee

        employee = await db.get(Employee, account.employee_id)
        conversation = await conversation_service.get_open_conversation(
            db,
            employee_id=employee.id,
            branch_id=employee.branch_id,
            telegram_account_id=account.id,
        )
        caption = update.message.caption or "Screenshot yuborildi"
        message = await conversation_service.add_message(
            db,
            conversation=conversation,
            sender_type="EMPLOYEE",
            content_text=caption,
            content_type="IMAGE",
            sender_employee_id=employee.id,
            telegram_message_id=update.message.message_id,
            telegram_update_id=update.update_id,
            idempotency_key=f"tg:{update.update_id}",
        )

        photo = update.message.photo[-1]
        tg_file = await context.bot.get_file(photo.file_id)
        data = bytes(await tg_file.download_as_bytearray())
        await conversation_service.save_attachment_bytes(
            db,
            message=message,
            data=data,
            kind="IMAGE",
            mime_type="image/jpeg",
            original_name=f"{photo.file_unique_id}.jpg",
        )
        await db.commit()
        await conversation_service.publish_message_event(conversation, message)

        if conversation.ai_enabled:
            await update.message.chat.send_action("typing")
            async with SessionLocal() as db2:
                from app.ai.orchestrator import generate_support_reply

                conv = await db2.get(type(conversation), conversation.id)
                if not conv:
                    return
                ai = await generate_support_reply(
                    db2,
                    conversation_id=conv.id,
                    user_text=caption,
                    image_bytes=data,
                    image_mime="image/jpeg",
                )
                if getattr(ai, "guide_images", None):
                    await update.message.chat.send_action("upload_photo")
                last_id = await _send_ai_reply(update.message, ai)
                ai_msg = await conversation_service.add_message(
                    db2,
                    conversation=conv,
                    sender_type="AI",
                    content_text=ai.text,
                    content_type="IMAGE" if getattr(ai, "guide_images", None) else "TEXT",
                    telegram_message_id=last_id,
                    idempotency_key=f"ai-img:{update.update_id}",
                    ai_confidence=ai.confidence,
                    ai_model=ai.model,
                )
                await db2.commit()
                await conversation_service.publish_message_event(conv, ai_msg)
        else:
            await update.message.reply_text("Rasm administratorga yuborildi.")


async def handle_document(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    if not update.message or not update.message.document or not update.effective_user:
        return
    doc = update.message.document
    async with SessionLocal() as db:
        if update.update_id and not await _mark_update(db, update.update_id):
            await db.commit()
            return
        account = await conversation_service.get_or_create_telegram_account(
            db,
            telegram_user_id=update.effective_user.id,
            chat_id=update.effective_chat.id if update.effective_chat else update.effective_user.id,
            username=update.effective_user.username,
            language_code=update.effective_user.language_code,
        )
        if account.registration_state != "VERIFIED" or not account.employee_id:
            await db.commit()
            await update.message.reply_text("Avval /start orqali telefonni tasdiqlang.")
            return

        from app.db.models import Employee

        employee = await db.get(Employee, account.employee_id)
        conversation = await conversation_service.get_open_conversation(
            db,
            employee_id=employee.id,
            branch_id=employee.branch_id,
            telegram_account_id=account.id,
        )
        message = await conversation_service.add_message(
            db,
            conversation=conversation,
            sender_type="EMPLOYEE",
            content_text=update.message.caption or doc.file_name,
            content_type="DOCUMENT",
            sender_employee_id=employee.id,
            telegram_message_id=update.message.message_id,
            telegram_update_id=update.update_id,
            idempotency_key=f"tg:{update.update_id}",
        )
        tg_file = await context.bot.get_file(doc.file_id)
        data = bytes(await tg_file.download_as_bytearray())
        await conversation_service.save_attachment_bytes(
            db,
            message=message,
            data=data,
            kind="DOCUMENT",
            mime_type=doc.mime_type,
            original_name=doc.file_name,
        )
        await db.commit()
        await conversation_service.publish_message_event(conversation, message)

        # Agar hujjat rasm bo'lsa (masalan Telegram Desktop'dan siqilmasdan yuborilgan skrinshot) — Vision AI tahlil qiladi
        if conversation.ai_enabled and (doc.mime_type or "").startswith("image/"):
            await update.message.chat.send_action("typing")
            async with SessionLocal() as db2:
                from app.ai.orchestrator import generate_support_reply

                conv = await db2.get(type(conversation), conversation.id)
                if not conv:
                    return
                ai = await generate_support_reply(
                    db2,
                    conversation_id=conv.id,
                    user_text=update.message.caption or "Screenshot yuborildi",
                    image_bytes=data,
                    image_mime=doc.mime_type or "image/jpeg",
                )
                last_id = await _send_ai_reply(update.message, ai)
                ai_msg = await conversation_service.add_message(
                    db2,
                    conversation=conv,
                    sender_type="AI",
                    content_text=ai.text,
                    content_type="TEXT",
                    telegram_message_id=last_id,
                    idempotency_key=f"ai-doc:{update.update_id}",
                    ai_confidence=ai.confidence,
                    ai_model=ai.model,
                )
                await db2.commit()
                await conversation_service.publish_message_event(conv, ai_msg)
            return

        await update.message.reply_text("Hujjat qabul qilindi.")


async def handle_voice(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    """Ovozli xabarlar hozircha o'chirilgan — token tejash uchun faqat matn va rasm qabul qilinadi."""
    if not update.message or not update.message.voice or not update.effective_user:
        return
    await update.message.reply_text(
        "Hozircha ovozli xabarlar qabul qilinmaydi.\n"
        "Iltimos, muammoni matn ko'rinishida yozib yuboring yoki ekran rasmini (skrinshot) jo'nating."
    )
    return


async def _handle_voice_disabled_legacy(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    if not update.message or not update.message.voice or not update.effective_user:
        return
    voice = update.message.voice
    async with SessionLocal() as db:
        if update.update_id and not await _mark_update(db, update.update_id):
            await db.commit()
            return
        account = await conversation_service.get_or_create_telegram_account(
            db,
            telegram_user_id=update.effective_user.id,
            chat_id=update.effective_chat.id if update.effective_chat else update.effective_user.id,
            username=update.effective_user.username,
            language_code=update.effective_user.language_code,
        )
        if account.registration_state != "VERIFIED" or not account.employee_id:
            await db.commit()
            await update.message.reply_text("Avval /start orqali telefonni tasdiqlang.")
            return

        from app.db.models import Employee

        employee = await db.get(Employee, account.employee_id)
        conversation = await conversation_service.get_open_conversation(
            db,
            employee_id=employee.id,
            branch_id=employee.branch_id,
            telegram_account_id=account.id,
        )
        tg_file = await context.bot.get_file(voice.file_id)
        data = bytes(await tg_file.download_as_bytearray())

        from app.ai.orchestrator import generate_support_reply, transcribe_voice

        transcript = await transcribe_voice(
            db,
            audio_bytes=data,
            filename=f"{voice.file_unique_id}.ogg",
            language_hint=account.language_code,
        )
        content = transcript.strip() if transcript.strip() else "[Ovozli xabar — matnga o'girilmadi]"
        message = await conversation_service.add_message(
            db,
            conversation=conversation,
            sender_type="EMPLOYEE",
            content_text=content,
            content_type="VOICE",
            sender_employee_id=employee.id,
            telegram_message_id=update.message.message_id,
            telegram_update_id=update.update_id,
            idempotency_key=f"tg:{update.update_id}",
        )
        await conversation_service.save_attachment_bytes(
            db,
            message=message,
            data=data,
            kind="VOICE",
            mime_type=voice.mime_type or "audio/ogg",
            original_name=f"{voice.file_unique_id}.ogg",
        )
        await db.commit()
        await conversation_service.publish_message_event(conversation, message)

        if not transcript.strip():
            await update.message.reply_text(
                "Ovozni matnga aylantirib bo'lmadi. Iltimos, muammoni yozma yuboring."
            )
            return

        if conversation.ai_enabled:
            await update.message.chat.send_action("typing")
            async with SessionLocal() as db2:
                conv = await db2.get(type(conversation), conversation.id)
                if not conv:
                    return
                ai = await generate_support_reply(
                    db2, conversation_id=conv.id, user_text=transcript
                )
                if getattr(ai, "guide_images", None):
                    await update.message.chat.send_action("upload_photo")
                last_id = await _send_ai_reply(update.message, ai)
                ai_msg = await conversation_service.add_message(
                    db2,
                    conversation=conv,
                    sender_type="AI",
                    content_text=ai.text,
                    content_type="IMAGE" if getattr(ai, "guide_images", None) else "TEXT",
                    telegram_message_id=last_id,
                    idempotency_key=f"ai-voice:{update.update_id}",
                    ai_confidence=ai.confidence,
                    ai_model=ai.model,
                )
                await db2.commit()
                await conversation_service.publish_message_event(conv, ai_msg)
        else:
            await update.message.reply_text("Ovoz qabul qilindi. Administrator ko'radi.")


async def cmd_ticket(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    if not update.message or not update.effective_user:
        return
    async with SessionLocal() as db:
        if update.update_id and not await _mark_update(db, update.update_id):
            await db.commit()
            return
        account = await conversation_service.get_or_create_telegram_account(
            db,
            telegram_user_id=update.effective_user.id,
            chat_id=update.effective_chat.id if update.effective_chat else update.effective_user.id,
            username=update.effective_user.username,
            language_code=update.effective_user.language_code,
        )
        if account.registration_state != "VERIFIED" or not account.employee_id:
            await db.commit()
            await update.message.reply_text("Avval /start orqali telefonni tasdiqlang.")
            return
        from app.db.models import Employee

        employee = await db.get(Employee, account.employee_id)
        conversation = await conversation_service.get_open_conversation(
            db,
            employee_id=employee.id,
            branch_id=employee.branch_id,
            telegram_account_id=account.id,
        )
        title = "Telegram orqali yordam so'rovi"
        if conversation.last_message_at:
            result = await db.execute(
                select_last_employee_message(conversation.id)
            )
            last = result.scalar_one_or_none()
            if last and last.content_text:
                title = last.content_text[:120]
        ticket = await create_ticket_from_conversation(
            db,
            conversation=conversation,
            title=title,
            description="Xodim /ticket buyrug'i orqali ochdi",
            actor_type="EMPLOYEE",
            actor_id=str(employee.id),
        )
        await db.commit()
        await update.message.reply_text(
            f"Ticket ochildi: {ticket.public_code}\nHolat: {ticket.status}\nKategoriya: {ticket.category}"
        )


def select_last_employee_message(conversation_id):
    from app.db.models import Message

    return (
        select(Message)
        .where(
            Message.conversation_id == conversation_id,
            Message.sender_type == "EMPLOYEE",
        )
        .order_by(Message.created_at.desc())
        .limit(1)
    )


async def cmd_operator(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    if not update.message or not update.effective_user:
        return
    async with SessionLocal() as db:
        if update.update_id and not await _mark_update(db, update.update_id):
            await db.commit()
            return
        account = await conversation_service.get_or_create_telegram_account(
            db,
            telegram_user_id=update.effective_user.id,
            chat_id=update.effective_chat.id if update.effective_chat else update.effective_user.id,
            username=update.effective_user.username,
            language_code=update.effective_user.language_code,
        )
        if account.registration_state != "VERIFIED" or not account.employee_id:
            await db.commit()
            await update.message.reply_text("Avval /start orqali telefonni tasdiqlang.")
            return
        from app.db.models import Employee

        employee = await db.get(Employee, account.employee_id)
        conversation = await conversation_service.get_open_conversation(
            db,
            employee_id=employee.id,
            branch_id=employee.branch_id,
            telegram_account_id=account.id,
        )
        conversation.ai_enabled = False
        ticket = await create_ticket_from_conversation(
            db,
            conversation=conversation,
            title="Operator so'rovi",
            description="Xodim real administrator so'radi",
            actor_type="EMPLOYEE",
            actor_id=str(employee.id),
        )
        ticket.status = "HUMAN_SUPPORT"
        await db.commit()
        await update.message.reply_text(
            f"Administratorga ulandik. Ticket: {ticket.public_code}\n"
            "AI pauza qilindi. Tez orada javob berishadi.\n\n"
            "Shoshilinch murojaat uchun:\n"
            "✈️ Telegram: https://t.me/Abduraximovkozim\n"
            "📞 Telefon: +998 94 645 49 53"
        )
