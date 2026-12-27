from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, StrictBool, StringConstraints

from app.schemas.commerce import ConfirmationToken


class MessageInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    message: Annotated[str, StringConstraints(
        strip_whitespace=True, min_length=1, max_length=3000, pattern=r"^[^\x00]+$",
    )]


class GenieApproval(BaseModel):
    model_config = ConfigDict(extra="forbid")
    order_id: UUID
    confirmation_token: ConfirmationToken
    approved: StrictBool
    stage: Literal["confirm", "high_total"] = "confirm"


class ToolEvent(BaseModel):
    name: str
    ok: bool
    result: dict


class PendingApproval(BaseModel):
    order_id: UUID
    confirmation_token: ConfirmationToken
    expires_at: datetime
    high_total_approval_required: bool


class GenieReply(BaseModel):
    conversation_id: UUID
    message: str
    tools: list[ToolEvent]
    approval: PendingApproval | None = None


class ConversationCreated(BaseModel):
    id: UUID


class ConversationRead(ConversationCreated):
    messages: list[dict]
