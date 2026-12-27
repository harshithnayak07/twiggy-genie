from collections.abc import AsyncIterator
from contextlib import AsyncExitStack, asynccontextmanager
from datetime import timedelta

import httpx
from mcp import ClientSession
from mcp.client.streamable_http import streamable_http_client
from pydantic import ValidationError

from app.core.config import Settings
from app.guardrails.commerce import CommerceError
from app.mcp.tools import TOOLS
from app.schemas.genie import ToolEvent


class GenieMCP:
    def __init__(self, session: ClientSession, functions: list[dict]) -> None:
        self.session = session
        self.functions = functions

    async def call(self, name: str, arguments: dict) -> ToolEvent:
        try:
            result = await self.session.call_tool(name, arguments)
        except Exception:
            raise CommerceError(503, "mcp_unavailable", "The commerce service did not return a tool result.") from None
        payload = result.structuredContent
        if payload is None:
            raise CommerceError(503, "invalid_mcp_result", "The commerce service returned an invalid result.")
        if result.isError:
            error = payload.get("error")
            if not isinstance(error, dict) or not all(isinstance(error.get(key), str) for key in ("code", "message")):
                payload = {"error": {"code": "tool_failed", "message": "The commerce tool could not complete the request."}}
            else:
                payload = {"error": {"code": error["code"][:80], "message": error["message"][:400]}}
        else:
            try:
                payload = TOOLS[name].output.model_validate(payload).model_dump(mode="json")
            except (KeyError, ValidationError):
                raise CommerceError(503, "invalid_mcp_result", "The commerce service returned an invalid result.") from None
        return ToolEvent(name=name, ok=not result.isError, result=payload)


@asynccontextmanager
async def open_mcp(settings: Settings, bearer_token: str) -> AsyncIterator[GenieMCP]:
    url = settings.genie_mcp_url
    if url.username or url.password or url.query or url.fragment or (
        url.scheme != "https" and url.host not in {"localhost", "127.0.0.1", "[::1]"}
    ):
        raise CommerceError(503, "mcp_unconfigured", "Genie requires a trusted HTTPS commerce endpoint or loopback.")
    stack = AsyncExitStack()
    try:
        try:
            http = await stack.enter_async_context(httpx.AsyncClient(
                headers={"Authorization": f"Bearer {bearer_token}"}, timeout=8, trust_env=False,
            ))
            read, send, _ = await stack.enter_async_context(streamable_http_client(str(url), http_client=http))
            client = await stack.enter_async_context(ClientSession(read, send, timedelta(seconds=8)))
            await client.initialize()
            discovered = await client.list_tools()
            available = {tool.name: tool for tool in discovered.tools if tool.name in TOOLS}
            if set(available) != set(TOOLS):
                raise ValueError("Required commerce tools are missing.")
            functions = [
                {"type": "function", "function": {
                    "name": name, "description": tool.description, "parameters": tool.inputSchema,
                }}
                for name, tool in available.items() if name != "place_order"
            ]
        except Exception:
            raise CommerceError(503, "mcp_unavailable", "Genie could not connect to the commerce tools.") from None
        yield GenieMCP(client, functions)
    finally:
        await stack.aclose()
