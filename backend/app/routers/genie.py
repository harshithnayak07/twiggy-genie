import asyncio
import json
from collections.abc import AsyncIterator
from contextlib import suppress
from typing import Annotated
from uuid import UUID

from anyio import CancelScope
from fastapi import APIRouter, Depends, Request
from fastapi.responses import StreamingResponse
from fastapi.security import HTTPAuthorizationCredentials
from starlette.concurrency import run_in_threadpool

from app.core.dependencies import CurrentUser, bearer, prevent_caching
from app.genie.agent import run_approval, run_message
from app.guardrails.commerce import CommerceError
from app.repositories.conversations import create_conversation, read_conversation
from app.schemas.genie import ConversationCreated, ConversationRead, GenieApproval, GenieReply, MessageInput

router = APIRouter(prefix="/api/genie/conversations", dependencies=[Depends(prevent_caching)])
Credentials = Annotated[HTTPAuthorizationCredentials, Depends(bearer)]


@router.post("", status_code=201)
def new_conversation(request: Request, user_id: CurrentUser) -> ConversationCreated:
    return ConversationCreated(id=create_conversation(request.app.state.db_engine, user_id))


@router.get("/{conversation_id}")
def get_conversation(conversation_id: UUID, request: Request, user_id: CurrentUser) -> ConversationRead:
    return ConversationRead(
        id=conversation_id,
        messages=read_conversation(request.app.state.db_engine, user_id, conversation_id),
    )


@router.post("/{conversation_id}/messages", response_model=GenieReply)
async def send_message(
    conversation_id: UUID, body: MessageInput, request: Request, user_id: CurrentUser, credentials: Credentials,
    stream: bool = False,
):
    state = request.app.state
    args = (state.db_engine, state.settings, user_id, credentials.credentials, conversation_id, body.message)
    if not stream:
        return await run_message(*args, emit=lambda _event: None)
    await run_in_threadpool(read_conversation, state.db_engine, user_id, conversation_id)
    return StreamingResponse(stream_turn(args), media_type="text/event-stream", headers={"Cache-Control": "no-store"})


async def stream_turn(args: tuple) -> AsyncIterator[str]:
    queue: asyncio.Queue[tuple[str, dict]] = asyncio.Queue()

    async def run() -> None:
        try:
            reply = await run_message(*args, emit=lambda event: queue.put_nowait(("tool", event.model_dump(mode="json"))))
            queue.put_nowait(("done", reply.model_dump(mode="json")))
        except CommerceError as error:
            queue.put_nowait(("error", {"code": error.code, "message": str(error)}))
        except Exception:
            queue.put_nowait(("error", {"code": "genie_failed", "message": "Genie could not complete this turn."}))

    task = asyncio.create_task(run())
    try:
        while True:
            event, value = await queue.get()
            yield f"event: {event}\ndata: {json.dumps(value)}\n\n"
            if event != "tool":
                break
    finally:
        if not task.done():
            task.cancel()
        with CancelScope(shield=True), suppress(asyncio.CancelledError):
            await task


@router.post("/{conversation_id}/approval")
async def approve(
    conversation_id: UUID, body: GenieApproval, request: Request, user_id: CurrentUser, credentials: Credentials,
) -> GenieReply:
    state = request.app.state
    return await run_approval(
        state.db_engine, state.settings, user_id, credentials.credentials, conversation_id, body,
    )
