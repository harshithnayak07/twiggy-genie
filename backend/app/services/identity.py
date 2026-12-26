from uuid import UUID

from sqlalchemy.orm import Session

from app.core.security import DUMMY_HASH, hash_password, verify_password
from app.models import UserProfile
from app.repositories.identity import create_user, find_profile, find_user
from app.schemas.identity import Login, ProfilePatch, Registration


def register(session: Session, registration: Registration) -> UUID | None:
    password_hash = hash_password(registration.password.get_secret_value())
    with session.begin():
        return create_user(session, registration.email, password_hash)


def authenticate(session: Session, login: Login) -> UUID | None:
    with session.begin():
        user = find_user(session, login.email)
        user_id = user.id if user is not None else None
        password_hash = user.password_hash if user is not None else DUMMY_HASH
    verified = verify_password(login.password.get_secret_value(), password_hash)
    return user_id if verified else None


def update_profile(session: Session, user_id: UUID, patch: ProfilePatch) -> UserProfile | None:
    with session.begin():
        profile = find_profile(session, user_id, lock=True)
        if profile is None:
            return None
        fields = patch.model_dump(exclude_unset=True)
        latitude = fields.get("latitude", profile.latitude)
        longitude = fields.get("longitude", profile.longitude)
        if (latitude is None) != (longitude is None):
            raise ValueError("Provide both latitude and longitude, or clear both.")
        for name, value in fields.items():
            setattr(profile, name, value)
    return profile
