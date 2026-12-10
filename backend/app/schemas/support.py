from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field

TicketStatusValue = Literal[
    "NEW",
    "IN_PROGRESS",
    "HUMAN_SUPPORT",
    "WAITING_FOR_EMPLOYEE",
    "RESOLVED",
    "CLOSED",
    "REOPENED",
]
TicketPriorityValue = Literal["LOW", "MEDIUM", "HIGH", "CRITICAL"]


class AttachmentOut(BaseModel):
    id: UUID
    kind: str
    mime_type: str | None
    original_name: str | None
    size_bytes: int
    is_quarantined: bool

    model_config = {"from_attributes": True}


class MessageOut(BaseModel):
    id: UUID
    conversation_id: UUID
    sender_type: str
    content_text: str | None
    content_type: str
    created_at: datetime
    attachments: list[AttachmentOut] = []

    model_config = {"from_attributes": True}


class ConversationOut(BaseModel):
    id: UUID
    branch_id: UUID
    employee_id: UUID
    status: str
    ai_enabled: bool
    taken_over_by: UUID | None
    subject: str | None
    last_message_at: datetime | None
    created_at: datetime
    employee_name: str | None = None
    employee_phone: str | None = None
    branch_name: str | None = None
    branch_code: str | None = None
    topic_summary: str | None = None
    message_count: int = 0

    model_config = {"from_attributes": True}


class ConversationDetailOut(ConversationOut):
    messages: list[MessageOut] = []


class AdminReplyIn(BaseModel):
    text: str = Field(min_length=1, max_length=4000)
    idempotency_key: str | None = None


class BroadcastIn(BaseModel):
    text: str = Field(min_length=1, max_length=4000)


class BroadcastOut(BaseModel):
    total: int
    sent: int
    failed: int


class AiToggleIn(BaseModel):
    ai_enabled: bool


class TicketOut(BaseModel):
    id: UUID
    public_code: str
    branch_id: UUID
    employee_id: UUID
    conversation_id: UUID | None
    category: str
    priority: str
    status: str
    title: str
    description: str | None
    assigned_to: UUID | None
    created_at: datetime
    updated_at: datetime | None = None
    resolved_at: datetime | None = None
    closed_at: datetime | None = None
    employee_name: str | None = None
    employee_phone: str | None = None
    branch_name: str | None = None
    branch_code: str | None = None
    assigned_to_name: str | None = None

    model_config = {"from_attributes": True}


class TicketEventOut(BaseModel):
    id: UUID
    actor_type: str
    actor_name: str | None = None
    event_type: str
    from_status: str | None = None
    to_status: str | None = None
    comment: str | None = None
    visibility: str
    created_at: datetime

    model_config = {"from_attributes": True}


class TicketDetailOut(TicketOut):
    ai_diagnosis: str | None = None
    events: list[TicketEventOut] = []


class TicketAssignIn(BaseModel):
    assignee_id: UUID


class TicketEscalateIn(BaseModel):
    comment: str | None = None


class TicketStatusIn(BaseModel):
    status: TicketStatusValue
    comment: str | None = Field(default=None, max_length=1000)
    notify_employee: bool = True


class TicketPriorityIn(BaseModel):
    priority: TicketPriorityValue


class TicketNoteIn(BaseModel):
    text: str = Field(min_length=1, max_length=2000)


class CountItem(BaseModel):
    key: str
    count: int


class DailyPoint(BaseModel):
    date: str
    conversations: int
    tickets: int


class HourPoint(BaseModel):
    hour: int
    count: int


class BranchStat(BaseModel):
    branch_id: UUID
    name: str
    code: str | None = None
    conversations: int


class StatsOverviewOut(BaseModel):
    generated_at: datetime
    # Suhbatlar
    conversations_total: int
    conversations_open: int
    conversations_today: int
    people_today: int
    ai_enabled: int
    operator_mode: int
    # Murojaatlar
    tickets_total: int
    tickets_open: int
    tickets_in_progress: int
    tickets_resolved_today: int
    tickets_critical_open: int
    avg_resolution_minutes: float | None = None
    # Taqsimotlar
    tickets_by_status: list[CountItem]
    tickets_by_category: list[CountItem]
    tickets_by_priority: list[CountItem]
    daily: list[DailyPoint]
    hourly: list[HourPoint]
    top_branches: list[BranchStat]
