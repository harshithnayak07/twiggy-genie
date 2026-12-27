from uuid import UUID

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.models import User, UserProfile


def create_user(
    session: Session, email: str, password_hash: str, *, profile_fields: dict | None = None,
) -> UUID | None:
    statement = (
        insert(User)
        .values(email=email, password_hash=password_hash)
        .on_conflict_do_nothing(index_elements=[User.email])
        .returning(User.id)
    )
    user_id = session.scalar(statement)
    if user_id is not None:
        session.add(UserProfile(user_id=user_id, **(profile_fields or {})))
    return user_id


def find_user(session: Session, email: str) -> User | None:
    return session.scalar(select(User).where(User.email == email))


def find_profile(session: Session, user_id: UUID, *, lock: bool = False) -> UserProfile | None:
    statement = select(UserProfile).where(UserProfile.user_id == user_id)
    if lock:
        statement = statement.with_for_update()
    return session.scalar(statement)
