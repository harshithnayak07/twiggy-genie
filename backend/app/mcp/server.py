import json
import logging
from uuid import UUID

from mcp.server.lowlevel import Server
from mcp.server.streamable_http_manager import StreamableHTTPSessionManager
from mcp.server.transport_security import TransportSecuritySettings
from mcp.types import CallToolRequest, CallToolResult, ServerResult, TextContent, Tool
from pydantic import ValidationError
from sqlalchemy import Engine
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool
from starlette.datastructures import Headers
from starlette.responses import JSONResponse
from starlette.types import Receive, Scope, Send

from app.core.config import Settings
from app.core.security import read_access_token
from app.guardrails.commerce import CommerceError
from app.mcp.tools import TOOLS

LOCAL_HOSTS = ["localhost", "localhost:*", "127.0.0.1", "127.0.0.1:*", "[::1]", "[::1]:*"]
logger = logging.getLogger(__name__)


def tool_error(code: str, message: str) -> CallToolResult:
    return CallToolResult(
        isError=True,
        content=[TextContent(type="text", text=message)],
        structuredContent={"error": {"code": code, "message": message}},
    )


def execute_tool(engine: Engine, user_id: UUID, name: str, arguments: dict | None) -> dict | CallToolResult:
    spec = TOOLS.get(name)
    if spec is None:
        return tool_error("unknown_tool", "Tool not found.")
    try:
        params = spec.inputs.model_validate(arguments if arguments is not None else {})
    except ValidationError:
        return tool_error("invalid_arguments", "Invalid tool arguments.")
    try:
        with Session(engine, expire_on_commit=False) as session:
            result = spec.output.model_validate(spec.handler(session, user_id, params))
            return result.model_dump(mode="json")
    except CommerceError as error:
        return tool_error(error.code, str(error))
    except SQLAlchemyError:
        logger.warning("MCP database operation failed for %s", name)
        return tool_error("database_unavailable", "Database operation unavailable.")
    except Exception:
        logger.error("Unexpected MCP tool failure for %s", name)
        return tool_error("tool_failed", "The tool could not complete the request.")


def create_mcp_manager(engine: Engine, settings: Settings) -> StreamableHTTPSessionManager:
    server = Server("Twiggy Genie")
    definitions = [
        Tool(
            name=name, description=spec.description,
            inputSchema=spec.inputs.model_json_schema(),
            outputSchema=spec.output.model_json_schema(mode="serialization"),
        )
        for name, spec in TOOLS.items()
    ]

    @server.list_tools()
    async def list_tools() -> list[Tool]:
        return definitions

    async def call_tool(message: CallToolRequest) -> ServerResult:
        request = server.request_context.request
        user_id = request.scope.get("twiggy_mcp_user_id") if request is not None else None
        if not isinstance(user_id, UUID):
            return ServerResult(tool_error("unauthorized", "A valid bearer token is required."))
        result = await run_in_threadpool(
            execute_tool, engine, user_id, message.params.name, message.params.arguments,
        )
        if isinstance(result, CallToolResult):
            return ServerResult(result)
        return ServerResult(CallToolResult(
            content=[TextContent(type="text", text=json.dumps(result))], structuredContent=result,
        ))

    server.request_handlers[CallToolRequest] = call_tool
    security = TransportSecuritySettings(
        allowed_hosts=LOCAL_HOSTS + [host.strip() for host in settings.mcp_allowed_hosts.split(",") if host.strip()],
        allowed_origins=[origin.strip() for origin in settings.mcp_allowed_origins.split(",") if origin.strip()],
    )
    return StreamableHTTPSessionManager(
        app=server, stateless=True, json_response=True, security_settings=security, max_request_body_size=65536,
    )


class MCPEndpoint:
    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        state = scope["app"].state
        headers = Headers(scope=scope)
        auth = headers.getlist("authorization")
        scheme, _, token = auth[0].partition(" ") if len(auth) == 1 else ("", "", "")
        user_id = read_access_token(token, state.settings) if scheme.lower() == "bearer" and token else None
        if user_id is None:
            response = JSONResponse(
                {"detail": "Invalid or missing access token."}, status_code=401,
                headers={"WWW-Authenticate": "Bearer", "Cache-Control": "no-store"},
            )
            await response(scope, receive, send)
            return
        if len(headers.getlist("host")) != 1 or len(headers.getlist("origin")) > 1:
            response = JSONResponse(
                {"detail": "Invalid MCP transport headers."}, status_code=400,
                headers={"Cache-Control": "no-store"},
            )
            await response(scope, receive, send)
            return

        redact_body = False

        async def send_response(message):
            nonlocal redact_body
            if message["type"] == "http.response.start":
                redact_body = message["status"] == 400
                if redact_body:
                    return
                message["headers"] = [
                    *(pair for pair in message.get("headers", []) if pair[0].lower() != b"cache-control"),
                    (b"cache-control", b"no-store"),
                ]
            elif redact_body:
                if not message.get("more_body", False):
                    try:
                        code = json.loads(message["body"])["error"]["code"]
                    except (KeyError, TypeError, ValueError):
                        code = -32600
                    response = JSONResponse(
                        {"jsonrpc": "2.0", "id": None, "error": {"code": code, "message": "Invalid MCP request."}},
                        status_code=400, headers={"Cache-Control": "no-store"},
                    )
                    await response(scope, receive, send)
                return
            await send(message)

        await state.mcp_manager.handle_request(scope | {"twiggy_mcp_user_id": user_id}, receive, send_response)
