from __future__ import annotations

from collections import Counter
from datetime import UTC, datetime, timedelta
from uuid import UUID
from zoneinfo import ZoneInfo

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import Branch, Conversation, Ticket
from app.schemas.support import (
    BranchStat,
    CountItem,
    DailyPoint,
    HourPoint,
    StatsOverviewOut,
)
from app.services.rbac import AccessContext

LOCAL_TZ = ZoneInfo("Asia/Tashkent")
CLOSED_TICKET_STATUSES = {"RESOLVED", "CLOSED", "CANCELLED"}
CLOSED_CONVERSATION_STATUSES = {"CLOSED", "RESOLVED"}


def _aware(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=UTC)


def _local_date(dt: datetime | None) -> str | None:
    aware = _aware(dt)
    return aware.astimezone(LOCAL_TZ).date().isoformat() if aware else None


def _top_counts(values: list[str | None], limit: int | None = None) -> list[CountItem]:
    counter = Counter(v or "UNKNOWN" for v in values)
    items = [CountItem(key=k, count=c) for k, c in counter.most_common(limit)]
    return items


async def build_overview(db: AsyncSession, actor: AccessContext) -> StatsOverviewOut:
    if not (actor.has_permission("conversations.read") or actor.has_permission("tickets.read")):
        raise HTTPException(status_code=403, detail="Ruxsat yo'q")

    now = datetime.now(UTC)
    local_now = now.astimezone(LOCAL_TZ)
    today_start_local = local_now.replace(hour=0, minute=0, second=0, microsecond=0)
    today_start_utc = today_start_local.astimezone(UTC)
    week_start_local = today_start_local - timedelta(days=6)
    month_start_utc = (now - timedelta(days=30)).astimezone(UTC)

    conv_stmt = select(
        Conversation.id,
        Conversation.branch_id,
        Conversation.employee_id,
        Conversation.status,
        Conversation.ai_enabled,
        Conversation.created_at,
        Conversation.last_message_at,
    )
    ticket_stmt = select(
        Ticket.id,
        Ticket.branch_id,
        Ticket.status,
        Ticket.category,
        Ticket.priority,
        Ticket.created_at,
        Ticket.resolved_at,
    )
    if not actor.global_access:
        conv_stmt = conv_stmt.where(Conversation.branch_id.in_(list(actor.branch_ids)))
        ticket_stmt = ticket_stmt.where(Ticket.branch_id.in_(list(actor.branch_ids)))

    conv_rows = (await db.execute(conv_stmt)).all()
    ticket_rows = (await db.execute(ticket_stmt)).all()

    # --- Suhbatlar ---
    conv_open = [r for r in conv_rows if (r.status or "").upper() not in CLOSED_CONVERSATION_STATUSES]
    conv_today = [
        r for r in conv_rows if _aware(r.last_message_at or r.created_at) and _aware(r.last_message_at or r.created_at) >= today_start_utc
    ]
    people_today = len({r.employee_id for r in conv_today})
    ai_enabled = sum(1 for r in conv_rows if r.ai_enabled)

    # --- Murojaatlar ---
    ticket_open = [r for r in ticket_rows if (r.status or "").upper() not in CLOSED_TICKET_STATUSES]
    tickets_in_progress = sum(1 for r in ticket_open if (r.status or "").upper() == "IN_PROGRESS")
    resolved_today = sum(
        1
        for r in ticket_rows
        if _aware(r.resolved_at) and _aware(r.resolved_at) >= today_start_utc
    )
    critical_open = sum(1 for r in ticket_open if (r.priority or "").upper() == "CRITICAL")

    resolution_minutes = [
        (_aware(r.resolved_at) - _aware(r.created_at)).total_seconds() / 60
        for r in ticket_rows
        if r.resolved_at and r.created_at
    ]
    avg_resolution = (
        round(sum(resolution_minutes) / len(resolution_minutes), 1) if resolution_minutes else None
    )

    # --- So'nggi 7 kun (kunlik dinamika) ---
    days = [(week_start_local + timedelta(days=i)).date().isoformat() for i in range(7)]
    conv_by_day: Counter[str] = Counter()
    ticket_by_day: Counter[str] = Counter()
    for r in conv_rows:
        d = _local_date(r.created_at)
        if d:
            conv_by_day[d] += 1
    for r in ticket_rows:
        d = _local_date(r.created_at)
        if d:
            ticket_by_day[d] += 1
    daily = [
        DailyPoint(date=d, conversations=conv_by_day.get(d, 0), tickets=ticket_by_day.get(d, 0))
        for d in days
    ]

    # --- Soatlar bo'yicha (oxirgi 30 kun) ---
    hour_counter: Counter[int] = Counter()
    for r in conv_rows:
        created = _aware(r.created_at)
        if created and created >= month_start_utc:
            hour_counter[created.astimezone(LOCAL_TZ).hour] += 1
    hourly = [HourPoint(hour=h, count=hour_counter.get(h, 0)) for h in range(24)]

    # --- Filiallar bo'yicha (top 8) ---
    branch_counter = Counter(r.branch_id for r in conv_rows)
    top_ids = [bid for bid, _ in branch_counter.most_common(8)]
    branch_names: dict[UUID, tuple[str, str | None]] = {}
    if top_ids:
        res = await db.execute(select(Branch.id, Branch.name, Branch.code).where(Branch.id.in_(top_ids)))
        branch_names = {bid: (name, code) for bid, name, code in res.all()}
    top_branches = [
        BranchStat(
            branch_id=bid,
            name=branch_names.get(bid, ("Noma'lum filial", None))[0],
            code=branch_names.get(bid, ("", None))[1],
            conversations=branch_counter[bid],
        )
        for bid in top_ids
    ]

    return StatsOverviewOut(
        generated_at=now,
        conversations_total=len(conv_rows),
        conversations_open=len(conv_open),
        conversations_today=len(conv_today),
        people_today=people_today,
        ai_enabled=ai_enabled,
        operator_mode=len(conv_rows) - ai_enabled,
        tickets_total=len(ticket_rows),
        tickets_open=len(ticket_open),
        tickets_in_progress=tickets_in_progress,
        tickets_resolved_today=resolved_today,
        tickets_critical_open=critical_open,
        avg_resolution_minutes=avg_resolution,
        tickets_by_status=_top_counts([r.status for r in ticket_rows]),
        tickets_by_category=_top_counts([r.category for r in ticket_rows]),
        tickets_by_priority=_top_counts([r.priority for r in ticket_rows]),
        daily=daily,
        hourly=hourly,
        top_branches=top_branches,
    )
