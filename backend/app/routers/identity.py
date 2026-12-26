from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from sqlalchemy.orm import Session

from app.core.dependencies import current_user_id, get_session
from app.core.security import issue_access_token
from app.repositories.identity import find_profile
from app.schemas.identity import AccessToken, Login, ProfilePatch, ProfileRead, Registration
from app.services.identity import authenticate, register, update_profile

def prevent_caching(response: Response) -> None:
    response.headers["Cache-Control"] = "no-store"


router = APIRouter(prefix="/api", dependencies=[Depends(prevent_caching)])
Database = Annotated[Session, Depends(get_session)]
CurrentUser = Annotated[UUID, Depends(current_user_id)]


@router.post("/auth/register", status_code=201)
def register_account(body: Registration, request: Request, session: Database) -> AccessToken:
    user_id = register(session, body)
    if user_id is None:
        raise HTTPException(409, "An account already exists for this email.")
    return AccessToken(access_token=issue_access_token(user_id, request.app.state.settings))


@router.post("/auth/login")
def login_account(body: Login, request: Request, session: Database) -> AccessToken:
    user_id = authenticate(session, body)
    if user_id is None:
        raise HTTPException(401, "Invalid email or password.")
    return AccessToken(access_token=issue_access_token(user_id, request.app.state.settings))


@router.get("/profile")
def get_profile(user_id: CurrentUser, session: Database) -> ProfileRead:
    profile = find_profile(session, user_id)
    if profile is None:
        raise HTTPException(404, "Profile not found.")
    return ProfileRead.model_validate(profile)


@router.patch("/profile")
def patch_profile(body: ProfilePatch, user_id: CurrentUser, session: Database) -> ProfileRead:
    try:
        profile = update_profile(session, user_id, body)
    except ValueError as error:
        raise HTTPException(422, str(error)) from None
    if profile is None:
        raise HTTPException(404, "Profile not found.")
    return ProfileRead.model_validate(profile)
