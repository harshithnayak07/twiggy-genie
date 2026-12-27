from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from uuid import UUID

from sqlalchemy import Engine, delete, select
from sqlalchemy.orm import Session

from app.guardrails.commerce import CommerceError
from app.models import ChatMessage, ChatSession, UserProfile

HISTORY_LIMIT = 60
CONTEXT_LIMIT = 16
CONTEXT_CHAR_LIMIT = 12000
LEASE_SECONDS = 120


@dataclass
class Turn:
    marker_id: int
    history: list[dict]
    preferences: dict
    preview: dict | None


def owned_conversation(session: Session, user_id: UUID, conversation_id: UUID, *, lock: bool = False) -> ChatSession:
    query = select(ChatSession).where(ChatSession.id == conversation_id, ChatSession.user_id == user_id)
    conversation = session.scalar(query.with_for_update() if lock else query)
    if conversation is None:
        raise CommerceError(404, "conversation_not_found", "Conversation not found.")
    return conversation


def create_conversation(engine: Engine, user_id: UUID) -> UUID:
    with Session(engine) as session, session.begin():
        if session.get(UserProfile, user_id) is None:
            raise CommerceError(404, "profile_not_found", "Profile not found.")
        row = ChatSession(user_id=user_id)
        session.add(row)
        session.flush()
        return row.id


def read_conversation(engine: Engine, user_id: UUID, conversation_id: UUID) -> list[dict]:
    with Session(engine) as session:
        owned_conversation(session, user_id, conversation_id)
        rows = session.scalars(select(ChatMessage).where(
            ChatMessage.session_id == conversation_id, ChatMessage.role != "system",
        ).order_by(ChatMessage.id.desc()).limit(HISTORY_LIMIT)).all()
        return [{"role": row.role, **row.content} for row in reversed(rows)]


def begin_turn(engine: Engine, user_id: UUID, conversation_id: UUID) -> Turn:
    with Session(engine) as session, session.begin():
        owned_conversation(session, user_id, conversation_id, lock=True)
        now = datetime.now(timezone.utc)
        query = select(ChatMessage).where(ChatMessage.session_id == conversation_id)
        active = session.scalar(query.where(ChatMessage.role == "system").order_by(ChatMessage.id.desc()).limit(1))
        if active is not None and "lease_until" in active.content:
            if datetime.fromisoformat(active.content["lease_until"]) > now:
                raise CommerceError(409, "conversation_busy", "This conversation already has an active turn.")
            session.delete(active)
        rows = session.scalars(query.where(ChatMessage.role.in_(["user", "assistant"]))
                               .order_by(ChatMessage.id.desc()).limit(CONTEXT_LIMIT)).all()
        history = []
        remaining = CONTEXT_CHAR_LIMIT
        for row in rows:
            value = row.content.get("text", "")
            if not value:
                continue
            if len(value) > remaining:
                break
            history.append({"role": row.role, "content": value})
            remaining -= len(value)
        history.reverse()
        preview = session.scalar(query.where(
            ChatMessage.role == "tool", ChatMessage.content["name"].as_string() == "preview_order",
            ChatMessage.content["ok"].as_boolean().is_(True),
        ).order_by(ChatMessage.id.desc()).limit(1))
        profile = session.get(UserProfile, user_id)
        preferences = {
            "diet": profile.diet, "allergens": profile.allergens, "city": profile.city,
            "budget": str(profile.budget) if profile.budget is not None else None,
        } if profile else {}
        marker = ChatMessage(
            session_id=conversation_id, role="system",
            content={"lease_until": (now + timedelta(seconds=LEASE_SECONDS)).isoformat()},
        )
        session.add(marker)
        session.flush()
        return Turn(marker.id, history, preferences, preview.content["result"] if preview else None)


def finish_turn(
    engine: Engine, user_id: UUID, conversation_id: UUID, marker_id: int,
    records: list[tuple[str, dict]],
) -> None:
    with Session(engine) as session, session.begin():
        owned_conversation(session, user_id, conversation_id, lock=True)
        marker = session.scalar(select(ChatMessage).where(
            ChatMessage.id == marker_id, ChatMessage.session_id == conversation_id,
            ChatMessage.role == "system",
        ))
        if marker is None:
            raise CommerceError(409, "conversation_changed", "The conversation turn is no longer active.")
        session.delete(marker)
        session.add_all(ChatMessage(session_id=conversation_id, role=role, content=body) for role, body in records)
        session.flush()
        old = select(ChatMessage.id).where(ChatMessage.session_id == conversation_id).order_by(
            ChatMessage.id.desc()
        ).offset(HISTORY_LIMIT)
        session.execute(delete(ChatMessage).where(ChatMessage.id.in_(old)))
