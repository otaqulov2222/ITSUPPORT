import logging
from pathlib import Path
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import FileResponse
from fastapi.security import HTTPAuthorizationCredentials
from sqlalchemy.ext.asyncio import AsyncSession
from telegram import Bot

from app.api.deps import bearer_scheme, get_access_context
from app.core.config import get_settings
from app.core.security import decode_token
from app.db.models import Attachment, Message, User
from app.db.session import get_db
from app.schemas.support import (
    AdminReplyIn,
    AiToggleIn,
    BroadcastIn,
    BroadcastOut,
    ConversationDetailOut,
    ConversationOut,
    MessageOut,
)
from app.services import conversation as conversation_service
from app.services.rbac import AccessContext, load_access_context

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/conversations", tags=["conversations"])


@router.get("", response_model=list[ConversationOut])
async def list_conversations(
    limit: int = Query(default=50, ge=1, le=200),
    db: AsyncSession = Depends(get_db),
    access: AccessContext = Depends(get_access_context),
):
    return await conversation_service.list_conversations_for_actor(db, access, limit=limit)


@router.post("/broadcast", response_model=BroadcastOut)
async def broadcast_message(
    payload: BroadcastIn,
    db: AsyncSession = Depends(get_db),
    access: AccessContext = Depends(get_access_context),
):
    if not access.has_permission("conversations.reply"):
        raise HTTPException(status_code=403, detail="Ruxsat yo'q")

    settings = get_settings()
    if not settings.telegram_bot_token:
        raise HTTPException(status_code=400, detail="Telegram bot token sozlanmagan")

    from sqlalchemy import select
    from app.db.models import TelegramAccount

    res = await db.execute(
        select(TelegramAccount.telegram_chat_id)
        .where(TelegramAccount.employee_id.is_not(None))
        .distinct()
    )
    chat_ids = [cid for (cid,) in res.all() if cid]
    bot = Bot(settings.telegram_bot_token)
    sent = 0
    failed = 0
    for cid in chat_ids:
        try:
            await bot.send_message(chat_id=cid, text=payload.text)
            sent += 1
        except Exception:
            failed += 1
    return BroadcastOut(total=len(chat_ids), sent=sent, failed=failed)


@router.get("/attachments/{attachment_id}")
async def get_attachment_file(
    attachment_id: UUID,
    token: str | None = Query(default=None),
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: AsyncSession = Depends(get_db),
):
    raw_token = (credentials.credentials if credentials else None) or token
    if not raw_token:
        raise HTTPException(status_code=401, detail="Token kerak")
    try:
        payload = decode_token(raw_token)
        if payload.get("type") != "access":
            raise HTTPException(status_code=401, detail="Noto'g'ri token")
        user_id = UUID(payload["sub"])
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(status_code=401, detail="Token yaroqsiz")

    user = await db.get(User, user_id)
    if not user or user.deleted_at is not None or not user.is_active:
        raise HTTPException(status_code=401, detail="Foydalanuvchi topilmadi")
    access = await load_access_context(db, user)
    if not access.has_permission("conversations.read"):
        raise HTTPException(status_code=403, detail="Ruxsat yo'q")

    att = await db.get(Attachment, attachment_id)
    if not att:
        raise HTTPException(status_code=404, detail="Fayl topilmadi")

    msg = await db.get(Message, att.message_id)
    if not msg:
        raise HTTPException(status_code=404, detail="Fayl topilmadi")
    await conversation_service.get_conversation_for_actor(db, msg.conversation_id, access)

    file_path = Path(att.storage_key)
    if not file_path.is_file():
        raise HTTPException(status_code=404, detail="Fayl diskda topilmadi")

    return FileResponse(
        path=str(file_path),
        media_type=att.mime_type or "application/octet-stream",
        filename=att.original_name or file_path.name,
    )


@router.get("/{conversation_id}", response_model=ConversationDetailOut)
async def get_conversation(
    conversation_id: UUID,
    db: AsyncSession = Depends(get_db),
    access: AccessContext = Depends(get_access_context),
):
    conversation = await conversation_service.get_conversation_for_actor(
        db, conversation_id, access
    )
    return conversation


@router.post("/{conversation_id}/reply", response_model=MessageOut)
async def reply_to_conversation(
    conversation_id: UUID,
    payload: AdminReplyIn,
    db: AsyncSession = Depends(get_db),
    access: AccessContext = Depends(get_access_context),
):
    if not access.has_permission("conversations.reply"):
        from fastapi import HTTPException

        raise HTTPException(status_code=403, detail="Ruxsat yo'q")

    conversation = await conversation_service.get_conversation_for_actor(
        db, conversation_id, access
    )
    message = await conversation_service.add_message(
        db,
        conversation=conversation,
        sender_type="ADMIN",
        content_text=payload.text,
        content_type="TEXT",
        sender_user_id=access.user.id,
        idempotency_key=payload.idempotency_key or f"admin:{conversation_id}:{uuid4()}",
    )

    # Pause AI on human reply by default
    conversation.ai_enabled = False
    conversation.taken_over_by = access.user.id
    await db.commit()
    await db.refresh(message)

    settings = get_settings()
    if settings.telegram_bot_token and conversation.telegram_account_id:
        from app.db.models import TelegramAccount

        account = await db.get(TelegramAccount, conversation.telegram_account_id)
        if account:
            try:
                bot = Bot(settings.telegram_bot_token)
                sent = await bot.send_message(chat_id=account.telegram_chat_id, text=payload.text)
                message.telegram_message_id = sent.message_id
                await db.commit()
                await db.refresh(message)
            except Exception:
                logger.warning("Admin javobini Telegramga yuborib bo'lmadi: conv=%s", conversation_id, exc_info=True)

    await conversation_service.publish_message_event(conversation, message)
    return MessageOut(
        id=message.id,
        conversation_id=message.conversation_id,
        sender_type=message.sender_type,
        content_text=message.content_text,
        content_type=message.content_type,
        created_at=message.created_at,
        attachments=[],
    )


@router.post("/{conversation_id}/ai", response_model=ConversationOut)
async def toggle_ai(
    conversation_id: UUID,
    payload: AiToggleIn,
    db: AsyncSession = Depends(get_db),
    access: AccessContext = Depends(get_access_context),
):
    conversation = await conversation_service.get_conversation_for_actor(
        db, conversation_id, access
    )
    return await conversation_service.set_ai_enabled(
        db, conversation, payload.ai_enabled, access
    )
