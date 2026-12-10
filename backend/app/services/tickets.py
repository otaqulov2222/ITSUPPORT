from __future__ import annotations

import logging
from datetime import UTC, datetime
from uuid import UUID, uuid4

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload
from telegram import Bot

from app.core.config import get_settings
from app.core.realtime import realtime_hub
from app.db.models import Conversation, TelegramAccount, Ticket, TicketEvent, User
from app.domain.tickets import TicketStatus, classify_category, suggest_priority
from app.schemas.support import TicketDetailOut, TicketEventOut, TicketOut
from app.services.audit import write_audit
from app.services.rbac import AccessContext

logger = logging.getLogger(__name__)

# Xodimga Telegram orqali yuboriladigan holat xabarlari (o'zbekcha)
_EMPLOYEE_STATUS_TEXT: dict[str, str] = {
    "NEW": "🆕 Murojaatingiz qayta navbatga qo'yildi.",
    "IN_PROGRESS": "🔧 Murojaatingiz ustida ishlanmoqda.",
    "HUMAN_SUPPORT": "👨‍💻 Murojaatingiz operatorga yo'naltirildi.",
    "WAITING_FOR_EMPLOYEE": "⏳ Operator sizdan javob kutmoqda. Iltimos, chatga yozing.",
    "RESOLVED": "✅ Murojaatingiz hal qilindi.",
    "CLOSED": "🔒 Murojaat yopildi.",
    "REOPENED": "↩️ Murojaat qayta ochildi.",
}


def _public_code() -> str:
    stamp = datetime.now(UTC).strftime("%Y%m%d")
    return f"T-{stamp}-{uuid4().hex[:6].upper()}"


def _require_permission(actor: AccessContext, permission: str) -> None:
    if not actor.has_permission(permission):
        raise HTTPException(status_code=403, detail="Ruxsat yo'q")


def _ensure_branch_access(actor: AccessContext, ticket: Ticket) -> None:
    if actor.global_access:
        return
    if ticket.branch_id in actor.branch_ids or actor.region_ids:
        return
    raise HTTPException(status_code=403, detail="Murojaatga ruxsat yo'q")


async def create_ticket_from_conversation(
    db: AsyncSession,
    *,
    conversation: Conversation,
    title: str,
    description: str | None = None,
    actor_type: str = "SYSTEM",
    actor_id: str | None = None,
) -> Ticket:
    category = classify_category(f"{title} {description or ''}")
    priority = suggest_priority(f"{title} {description or ''}", category)
    ticket = Ticket(
        public_code=_public_code(),
        branch_id=conversation.branch_id,
        employee_id=conversation.employee_id,
        conversation_id=conversation.id,
        category=category.value,
        priority=priority.value,
        status=TicketStatus.NEW.value,
        title=title[:255],
        description=description,
    )
    db.add(ticket)
    await db.flush()
    db.add(
        TicketEvent(
            ticket_id=ticket.id,
            actor_type=actor_type,
            actor_id=actor_id,
            event_type="CREATED",
            to_status=TicketStatus.NEW.value,
            comment="Ticket yaratildi",
            visibility="EMPLOYEE",
        )
    )
    await db.flush()
    await realtime_hub.publish_ticket(
        ticket.id,
        {
            "type": "ticket.created",
            "ticket_id": str(ticket.id),
            "public_code": ticket.public_code,
            "status": ticket.status,
            "priority": ticket.priority,
            "branch_id": str(ticket.branch_id),
        },
    )
    return ticket


async def _fetch_ticket(db: AsyncSession, ticket_id: UUID) -> Ticket | None:
    # expire_on_commit=False bo'lgani uchun har safar yangi qiymatlarni yuklaymiz
    result = await db.execute(
        select(Ticket)
        .where(Ticket.id == ticket_id)
        .options(selectinload(Ticket.employee), selectinload(Ticket.branch))
        .execution_options(populate_existing=True)
    )
    return result.scalar_one_or_none()


async def _enrich_tickets(db: AsyncSession, tickets: list[Ticket]) -> list[Ticket]:
    if not tickets:
        return tickets
    assignee_ids = {t.assigned_to for t in tickets if t.assigned_to}
    names: dict[UUID, str] = {}
    if assignee_ids:
        res = await db.execute(select(User.id, User.full_name).where(User.id.in_(assignee_ids)))
        names = {uid: name for uid, name in res.all()}
    for t in tickets:
        emp = getattr(t, "employee", None)
        br = getattr(t, "branch", None)
        t.employee_name = emp.full_name if emp else None
        t.employee_phone = emp.phone if emp else None
        t.branch_name = br.name if br else None
        t.branch_code = br.code if br else None
        t.assigned_to_name = names.get(t.assigned_to) if t.assigned_to else None
    return tickets


async def _enriched_one(db: AsyncSession, ticket_id: UUID) -> Ticket:
    ticket = await _fetch_ticket(db, ticket_id)
    if not ticket:
        raise HTTPException(status_code=404, detail="Murojaat topilmadi")
    await _enrich_tickets(db, [ticket])
    return ticket


async def _notify_employee(
    db: AsyncSession,
    ticket: Ticket,
    status: str,
    comment: str | None = None,
) -> None:
    """Xodimning Telegram chatiga holat o'zgarishi haqida xabar yuboradi (xato bo'lsa jim o'tadi)."""
    text = _EMPLOYEE_STATUS_TEXT.get(status)
    if not text:
        return
    settings = get_settings()
    if not settings.telegram_bot_token:
        return
    res = await db.execute(
        select(TelegramAccount.telegram_chat_id)
        .where(
            TelegramAccount.employee_id == ticket.employee_id,
            TelegramAccount.is_blocked.is_(False),
        )
        .limit(1)
    )
    chat_id = res.scalar_one_or_none()
    if not chat_id:
        return
    body = f"{text}\n🎫 Kod: {ticket.public_code}\n📌 {ticket.title}"
    if comment:
        body += f"\n💬 {comment}"
    try:
        bot = Bot(settings.telegram_bot_token)
        await bot.send_message(chat_id=chat_id, text=body)
    except Exception:
        logger.warning("Murojaat holati haqida xabar yuborib bo'lmadi: %s", ticket.public_code, exc_info=True)


async def list_tickets(db: AsyncSession, actor: AccessContext, limit: int = 50) -> list[Ticket]:
    _require_permission(actor, "tickets.read")

    stmt = (
        select(Ticket)
        .options(selectinload(Ticket.employee), selectinload(Ticket.branch))
        .order_by(Ticket.created_at.desc())
        .limit(limit)
    )
    result = await db.execute(stmt)
    tickets = list(result.scalars().all())
    if not actor.global_access:
        tickets = [t for t in tickets if t.branch_id in actor.branch_ids or bool(actor.region_ids)]
    return await _enrich_tickets(db, tickets)


async def change_ticket_status(
    db: AsyncSession,
    ticket_id: UUID,
    actor: AccessContext,
    *,
    status: str,
    comment: str | None = None,
    notify: bool = True,
) -> Ticket:
    _require_permission(actor, "tickets.assign")
    ticket = await _fetch_ticket(db, ticket_id)
    if not ticket:
        raise HTTPException(status_code=404, detail="Murojaat topilmadi")
    _ensure_branch_access(actor, ticket)

    previous = ticket.status
    now = datetime.now(UTC)
    if status == previous and not comment:
        return await _enriched_one(db, ticket_id)

    ticket.status = status
    if status == TicketStatus.RESOLVED.value:
        ticket.resolved_at = now
        ticket.closed_at = None
    elif status == TicketStatus.CLOSED.value:
        ticket.closed_at = now
        ticket.resolved_at = ticket.resolved_at or now
    else:
        # Qayta ochilgan yoki jarayondagi murojaat — yopilish vaqtlarini tozalaymiz
        ticket.resolved_at = None
        ticket.closed_at = None

    db.add(
        TicketEvent(
            ticket_id=ticket.id,
            actor_type="ADMIN",
            actor_id=str(actor.user.id),
            event_type="STATUS_CHANGED",
            from_status=previous,
            to_status=status,
            comment=comment,
            visibility="EMPLOYEE" if notify else "INTERNAL",
        )
    )
    await write_audit(
        db,
        action="ticket.status",
        resource_type="ticket",
        resource_id=ticket.id,
        actor_user_id=actor.user.id,
        branch_id=ticket.branch_id,
        before={"status": previous},
        after={"status": status},
    )
    await db.commit()

    ticket = await _enriched_one(db, ticket_id)
    if notify:
        await _notify_employee(db, ticket, status, comment)
    await realtime_hub.publish_ticket(
        ticket.id,
        {"type": "ticket.status_changed", "ticket_id": str(ticket.id), "status": status},
    )
    return ticket


async def change_ticket_priority(
    db: AsyncSession,
    ticket_id: UUID,
    actor: AccessContext,
    *,
    priority: str,
) -> Ticket:
    _require_permission(actor, "tickets.assign")
    ticket = await _fetch_ticket(db, ticket_id)
    if not ticket:
        raise HTTPException(status_code=404, detail="Murojaat topilmadi")
    _ensure_branch_access(actor, ticket)

    previous = ticket.priority
    if previous == priority:
        return await _enriched_one(db, ticket_id)

    ticket.priority = priority
    db.add(
        TicketEvent(
            ticket_id=ticket.id,
            actor_type="ADMIN",
            actor_id=str(actor.user.id),
            event_type="PRIORITY_CHANGED",
            comment=f"Muhimlik: {previous} → {priority}",
            visibility="INTERNAL",
        )
    )
    await db.commit()
    return await _enriched_one(db, ticket_id)


async def add_ticket_note(
    db: AsyncSession,
    ticket_id: UUID,
    actor: AccessContext,
    *,
    text: str,
) -> None:
    _require_permission(actor, "tickets.assign")
    ticket = await _fetch_ticket(db, ticket_id)
    if not ticket:
        raise HTTPException(status_code=404, detail="Murojaat topilmadi")
    _ensure_branch_access(actor, ticket)

    db.add(
        TicketEvent(
            ticket_id=ticket.id,
            actor_type="ADMIN",
            actor_id=str(actor.user.id),
            event_type="NOTE",
            comment=text.strip(),
            visibility="INTERNAL",
        )
    )
    await db.commit()


async def get_ticket_detail(db: AsyncSession, ticket_id: UUID, actor: AccessContext) -> TicketDetailOut:
    _require_permission(actor, "tickets.read")
    ticket = await _fetch_ticket(db, ticket_id)
    if not ticket:
        raise HTTPException(status_code=404, detail="Murojaat topilmadi")
    _ensure_branch_access(actor, ticket)
    await _enrich_tickets(db, [ticket])

    events_res = await db.execute(
        select(TicketEvent)
        .where(TicketEvent.ticket_id == ticket.id)
        .order_by(TicketEvent.created_at.asc())
    )
    events = list(events_res.scalars().all())

    admin_ids: set[UUID] = set()
    for e in events:
        if e.actor_type == "ADMIN" and e.actor_id:
            try:
                admin_ids.add(UUID(e.actor_id))
            except ValueError:
                pass
    admin_names: dict[str, str] = {}
    if admin_ids:
        res = await db.execute(select(User.id, User.full_name).where(User.id.in_(admin_ids)))
        admin_names = {str(uid): name for uid, name in res.all()}

    def actor_name(e: TicketEvent) -> str:
        if e.actor_type == "ADMIN":
            return admin_names.get(e.actor_id or "", "Operator")
        if e.actor_type == "EMPLOYEE":
            return ticket.employee_name or "Xodim"
        if e.actor_type == "AI":
            return "AI yordamchi"
        return "Tizim"

    base = TicketOut.model_validate(ticket).model_dump()
    return TicketDetailOut(
        **base,
        ai_diagnosis=ticket.ai_diagnosis,
        events=[
            TicketEventOut(
                id=e.id,
                actor_type=e.actor_type,
                actor_name=actor_name(e),
                event_type=e.event_type,
                from_status=e.from_status,
                to_status=e.to_status,
                comment=e.comment,
                visibility=e.visibility,
                created_at=e.created_at,
            )
            for e in events
        ],
    )


async def resolve_ticket(db: AsyncSession, ticket_id: UUID, actor: AccessContext) -> Ticket:
    return await change_ticket_status(
        db,
        ticket_id,
        actor,
        status=TicketStatus.RESOLVED.value,
        comment=None,
        notify=True,
    )


async def assign_ticket(
    db: AsyncSession,
    ticket_id: UUID,
    assignee_id: UUID,
    actor: AccessContext,
) -> Ticket:
    _require_permission(actor, "tickets.assign")
    ticket = await _fetch_ticket(db, ticket_id)
    if not ticket:
        raise HTTPException(status_code=404, detail="Ticket topilmadi")
    _ensure_branch_access(actor, ticket)

    previous = ticket.status
    ticket.assigned_to = assignee_id
    ticket.status = TicketStatus.IN_PROGRESS.value
    ticket.resolved_at = None
    ticket.closed_at = None
    db.add(
        TicketEvent(
            ticket_id=ticket.id,
            actor_type="ADMIN",
            actor_id=str(actor.user.id),
            event_type="ASSIGNED",
            from_status=previous,
            to_status=ticket.status,
            comment="Operatorga biriktirildi",
            visibility="INTERNAL",
        )
    )
    await write_audit(
        db,
        action="ticket.assign",
        resource_type="ticket",
        resource_id=ticket.id,
        actor_user_id=actor.user.id,
        branch_id=ticket.branch_id,
        after={"assigned_to": str(assignee_id), "status": ticket.status},
    )
    await db.commit()

    ticket = await _enriched_one(db, ticket_id)
    if previous != TicketStatus.IN_PROGRESS.value:
        await _notify_employee(db, ticket, TicketStatus.IN_PROGRESS.value)
    await realtime_hub.publish_ticket(
        ticket.id,
        {
            "type": "ticket.assigned",
            "ticket_id": str(ticket.id),
            "assigned_to": str(assignee_id),
            "status": ticket.status,
        },
    )
    return ticket


async def escalate_ticket(
    db: AsyncSession,
    ticket_id: UUID,
    actor: AccessContext,
    comment: str | None = None,
) -> Ticket:
    _require_permission(actor, "tickets.assign")
    ticket = await _fetch_ticket(db, ticket_id)
    if not ticket:
        raise HTTPException(status_code=404, detail="Ticket topilmadi")
    _ensure_branch_access(actor, ticket)

    previous = ticket.status
    ticket.status = TicketStatus.HUMAN_SUPPORT.value
    ticket.priority = "HIGH" if ticket.priority != "CRITICAL" else ticket.priority
    db.add(
        TicketEvent(
            ticket_id=ticket.id,
            actor_type="ADMIN",
            actor_id=str(actor.user.id),
            event_type="ESCALATED",
            from_status=previous,
            to_status=ticket.status,
            comment=comment or "Insonga eskalatsiya",
            visibility="EMPLOYEE",
        )
    )
    await db.commit()
    ticket = await _enriched_one(db, ticket_id)
    await realtime_hub.publish_ticket(
        ticket.id,
        {"type": "ticket.escalated", "ticket_id": str(ticket.id), "status": ticket.status},
    )
    return ticket
