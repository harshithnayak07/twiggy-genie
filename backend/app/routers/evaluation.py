from fastapi import APIRouter, Depends, Request

from app.core.dependencies import Database, prevent_caching
from app.core.security import issue_access_token
from app.schemas.evaluation import EvalProfile, EvalToken
from app.services.identity import create_eval_user

router = APIRouter(prefix="/api/eval", dependencies=[Depends(prevent_caching)])


@router.post("/token")
def eval_token(body: EvalProfile, request: Request, session: Database) -> EvalToken:
    return EvalToken(token=issue_access_token(create_eval_user(session, body), request.app.state.settings))
