import asyncio
import socket
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from threading import Event, Thread
from time import monotonic, sleep

import httpx
import jwt
import pytest
import uvicorn
from mcp import ClientSession
from mcp.client.streamable_http import streamable_http_client
from sqlalchemy import create_engine, text
from sqlalchemy.exc import OperationalError

from app.main import app
from app.mcp import tools
from app.scripts.seed import seed_catalog
from conftest import TEST_JWT_SECRET

EXPECTED_TOOLS = {
    "search_restaurants", "get_menu", "add_to_cart", "view_cart",
    "preview_order", "place_order", "track_order", "cancel_order",
}
PROFILE = {"diet": "veg", "allergens": ["peanut"], "city": "Bengaluru", "budget": "5000"}


@pytest.fixture
def live_app(isolated_api_database, monkeypatch):
    monkeypatch.setenv("MCP_ALLOWED_HOSTS", "mcp.example.test")
    monkeypatch.setenv("MCP_ALLOWED_ORIGINS", "https://assistant.example.test")
    engine = create_engine(isolated_api_database, hide_parameters=True)
    try:
        with engine.begin() as connection:
            assert seed_catalog(connection) == (120, 3000)
    finally:
        engine.dispose()

    with socket.socket() as listener:
        listener.bind(("127.0.0.1", 0))
        base = f"http://127.0.0.1:{listener.getsockname()[1]}"
        server = uvicorn.Server(uvicorn.Config(app, log_level="error", timeout_graceful_shutdown=3))
        worker = Thread(target=server.run, kwargs={"sockets": [listener]}, daemon=True)
        worker.start()
        try:
            deadline = monotonic() + 10
            while not server.started and worker.is_alive() and monotonic() < deadline:
                sleep(0.02)
            assert server.started
            yield base
        finally:
            server.should_exit = True
            worker.join(10)
            assert not worker.is_alive()
            assert not hasattr(app.state, "mcp_manager")
            assert not hasattr(app.state, "db_engine")


async def eval_account(http: httpx.AsyncClient, **profile) -> dict[str, str]:
    response = await http.post("/api/eval/token", json=PROFILE | profile)
    assert response.status_code == 200 and set(response.json()) == {"token"}
    assert response.headers["cache-control"] == "no-store"
    return {"Authorization": f"Bearer {response.json()['token']}"}


@asynccontextmanager
async def connected(base: str, headers: dict[str, str]):
    async with httpx.AsyncClient(headers=headers, timeout=10) as client:
        async with streamable_http_client(f"{base}/mcp", http_client=client) as (read, send, _session_id):
            async with ClientSession(read, send) as session:
                initialized = await session.initialize()
                assert initialized.serverInfo.name == "Twiggy Genie"
                yield session


async def call(session, name, arguments=None, *, error=None):
    result = await session.call_tool(name, arguments)
    assert result.structuredContent is not None, result.content
    if error is not None:
        assert result.isError and result.structuredContent["error"]["code"] == error, result.content
    else:
        assert not result.isError, result.content
    return result.structuredContent


def test_mcp_tools_checkout_and_isolation_over_streamable_http(live_app):
    async def workflow():
        async with httpx.AsyncClient(base_url=live_app, timeout=10) as http:
            owner = await eval_account(http)
            other = await eval_account(http, diet="jain", budget="200")
            assert owner != other
            profile = await http.get("/api/profile", headers=other)
            assert profile.json()["diet"] == "jain" and profile.json()["budget"] == "200.00"
            async with connected(live_app, owner) as session, connected(live_app, other) as other_session:
                discovered = await session.list_tools()
                assert len(discovered.tools) == 8
                assert {tool.name for tool in discovered.tools} == EXPECTED_TOOLS
                assert all(tool.description and tool.inputSchema and tool.outputSchema for tool in discovered.tools)
                results = await call(session, "search_restaurants", {"city": "Bengaluru", "q": "chaat hub 1"})
                assert results["restaurants"][0]["id"] == "R001"
                assert "description" not in results["restaurants"][0]
                menu = await call(session, "get_menu", {"restaurant_id": "R001", "max_eta_minutes": 90})
                assert menu["eta_basis"] == "city_centroid"
                assert "D0001" in {row["id"] for row in menu["dishes"]}
                assert all(row["veg_type"] == "veg" and "peanut" not in row["allergens"] for row in menu["dishes"])
                await call(session, "add_to_cart", {"dish_id": "D0002"}, error="diet_restricted")
                await call(session, "add_to_cart", {"dish_id": "D0010"}, error="allergen_restricted")
                await call(other_session, "add_to_cart", {"dish_id": "D0005"}, error="budget_exceeded")
                assert (await call(session, "view_cart"))["items"] == []
                await call(session, "add_to_cart", {"dish_id": "D0001"})
                await call(session, "add_to_cart", {"dish_id": "D0001", "operation": "remove"})
                await call(session, "add_to_cart", {"dish_id": "D0001", "quantity": 2})
                await call(session, "add_to_cart", {"dish_id": "D0001", "operation": "set", "quantity": 6})
                assert (await call(other_session, "view_cart"))["items"] == []
                quote = await call(session, "preview_order")
                assert quote["high_total_approval_required"]
                token = quote["confirmation_token"]
                order = {"order_id": quote["id"]}
                placement = order | {"confirmation_token": token}
                path = "/api/orders/" + quote["id"]
                await call(other_session, "track_order", order, error="order_not_found")
                await call(other_session, "cancel_order", order, error="order_not_found")
                await call(other_session, "place_order", placement, error="order_not_found")
                await call(session, "place_order", placement, error="approval_required")
                await call(session, "place_order", placement | {"approved": True}, error="invalid_arguments")
                approval = {"confirmation_token": token, "approved": True}
                assert (await http.post(path + "/confirm", headers=owner, json=approval)).status_code == 200
                await call(session, "place_order", placement, error="extra_approval_required")
                assert (await http.post(path + "/approve-high-total", headers=owner, json=approval)).status_code == 200
                concurrent = await asyncio.gather(
                    session.call_tool("place_order", placement), session.call_tool("place_order", placement),
                )
                assert sum(result.isError for result in concurrent) == 1
                replay = next(result for result in concurrent if result.isError)
                assert replay.structuredContent["error"]["code"] == "confirmation_used"
                placed = next(result.structuredContent for result in concurrent if not result.isError)
                assert placed["status"] == "confirmed" and "confirmation_token" not in placed
                await call(session, "place_order", placement, error="confirmation_used")
                assert (await call(session, "track_order", order))["status"] == "confirmed"
                assert (await call(session, "cancel_order", order))["status"] == "cancelled"
                assert (await call(session, "view_cart"))["items"] == []

    asyncio.run(workflow())


def test_mcp_auth_transport_and_sanitized_tool_failures(live_app, monkeypatch):
    async def workflow():
        async with httpx.AsyncClient(base_url=live_app, timeout=10) as http:
            for headers in ({}, {"Authorization": "Bearer private-invalid-value"}):
                response = await http.post("/mcp", headers=headers, json={})
                assert response.status_code == 401 and response.headers["www-authenticate"] == "Bearer"
                assert "private-invalid-value" not in response.text
            assert (await http.post("/api/eval/token", json=PROFILE | {"diet": "invalid"})).status_code == 422
            owner = await eval_account(http)
            claims = jwt.decode(owner["Authorization"][7:], TEST_JWT_SECRET, algorithms=["HS256"])
            expired = jwt.encode(
                claims | {"exp": datetime.now(timezone.utc) - timedelta(seconds=1)},
                TEST_JWT_SECRET, algorithm="HS256",
            )
            assert (await http.post("/mcp", headers={"Authorization": f"Bearer {expired}"}, json={})).status_code == 401
            accept = {"Accept": "application/json, text/event-stream"}
            bad = await http.post("/mcp", headers=owner | accept, json={"private-field": "private transport value"})
            assert bad.status_code == 400 and "private transport value" not in bad.text
            rejected = await http.post("/mcp", headers=owner | accept | {"Origin": "https://untrusted.invalid"}, json={})
            assert rejected.status_code == 403

            async with connected(live_app, owner) as session:
                await call(session, "add_to_cart", {"dish_id": "D0001", "quantity": 0}, error="invalid_arguments")
                await call(session, "add_to_cart", {"dish_id": "D0001", "quantity": None}, error="invalid_arguments")
                await call(session, "add_to_cart", {"dish_id": "D0301"}, error="restaurant_closed")
                await call(session, "get_menu", {"restaurant_id": "R999"}, error="restaurant_not_found")
                await call(session, "not_a_tool", error="unknown_tool")
                await call(session, "add_to_cart", {"dish_id": "D0001"})
                quote = await call(session, "preview_order")
                await call(session, "add_to_cart", {"dish_id": "D0001"})
                await call(
                    session, "place_order", {"order_id": quote["id"], "confirmation_token": quote["confirmation_token"]},
                    error="stale_cart",
                )
                quote = await call(session, "preview_order")
                with app.state.db_engine.begin() as connection:
                    connection.execute(text(
                        "UPDATE orders SET created_at = now() - interval '10 minutes', "
                        "confirmation_expires_at = now() - interval '5 minutes' WHERE id = :id"
                    ), {"id": quote["id"]})
                await call(
                    session, "place_order", {"order_id": quote["id"], "confirmation_token": quote["confirmation_token"]},
                    error="confirmation_expired",
                )

                def unavailable(*_args, **_kwargs):
                    raise OperationalError(None, None, RuntimeError("private database value"))

                monkeypatch.setattr(tools.commerce, "view_cart", unavailable)
                failure = await call(session, "view_cart", error="database_unavailable")
                assert "private database value" not in str(failure)

    asyncio.run(workflow())


def test_mcp_allowlists_and_transport_limits(live_app):
    async def workflow():
        async with httpx.AsyncClient(base_url=live_app, timeout=10) as http:
            response = await http.post("/api/eval/token", json={"diet": "veg", "city": "Bengaluru"})
            assert response.status_code == 200
            token = response.json()["token"]
            headers = {"Authorization": f"Bearer {token}"}
            profile = (await http.get("/api/profile", headers=headers)).json()
            assert profile["budget"] is None and profile["allergens"] == []
            claims = jwt.decode(token, TEST_JWT_SECRET, algorithms=["HS256"])
            with app.state.db_engine.connect() as connection:
                assert connection.scalar(
                    text("SELECT password_hash FROM users WHERE id = :id"), {"id": claims["sub"]}
                ) == "!"
            wire = headers | {"Accept": "application/json, text/event-stream", "Content-Type": "application/json"}
            request = {"jsonrpc": "2.0", "id": 1, "method": "tools/list"}
            assert (await http.post("/mcp", headers=wire | {"Host": "mcp.example.test.bad.invalid"},
                                    json=request)).status_code == 421
            origin = ("Origin", "https://assistant.example.test")
            repeated = [*wire.items(), origin, ("Origin", "https://untrusted.invalid")]
            assert (await http.post("/mcp", headers=repeated, json=request)).status_code == 400
            oversized = await http.post("/mcp", headers=wire, content=b" " * 65537)
            assert oversized.status_code == 413
            malformed = await http.post("/mcp", headers=wire, content=b'{"private text":')
            assert malformed.status_code == 400
            assert malformed.json()["error"]["code"] == -32700
            assert "private text" not in malformed.text
            async with connected(
                live_app, headers | {"Host": "mcp.example.test", origin[0]: origin[1]}
            ) as session:
                assert {tool.name for tool in (await session.list_tools()).tools} == EXPECTED_TOOLS
                assert (await call(session, "search_restaurants", {"limit": 1}))["restaurants"]

    asyncio.run(workflow())


def test_slow_tool_leaves_http_event_loop_responsive(live_app, monkeypatch):
    entered, release = Event(), Event()
    original = tools.commerce.search_restaurants

    def paused(*args, **kwargs):
        entered.set()
        if not release.wait(5):
            raise RuntimeError("Test timed out waiting to resume the tool.")
        return original(*args, **kwargs)

    monkeypatch.setattr(tools.commerce, "search_restaurants", paused)

    async def workflow():
        async with httpx.AsyncClient(base_url=live_app, timeout=10) as http:
            owner = await eval_account(http)
            async with connected(live_app, owner) as session:
                running = asyncio.create_task(call(session, "search_restaurants", {"limit": 1}))
                try:
                    assert await asyncio.to_thread(entered.wait, 2)
                    assert (await http.get("/api/health", timeout=1)).status_code == 200
                finally:
                    release.set()
                    await running

    asyncio.run(workflow())
