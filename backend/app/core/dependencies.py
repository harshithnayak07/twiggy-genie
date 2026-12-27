from collections.abc import Iterator
from typing import Annotated
from uuid import UUID

from fastapi import Depends, HTTPException, Request, Response
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from app.core.security import read_access_token

bearer = HTTPBearer(auto_error=False)


def get_session(request: Request) -> Iterator[Session]:
    with Session(request.app.state.db_engine, expire_on_commit=False) as session:
        yield session


def current_user_id(
    request: Request,
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)],
) -> UUID:
    user_id = read_access_token(credentials.credentials, request.app.state.settings) if credentials else None
    if user_id is None:
        raise HTTPException(401, "Invalid or missing access token.", headers={"WWW-Authenticate": "Bearer"})
    return user_id


def prevent_caching(response: Response) -> None:
    response.headers["Cache-Control"] = "no-store"


Database = Annotated[Session, Depends(get_session)]
CurrentUser = Annotated[UUID, Depends(current_user_id)]
