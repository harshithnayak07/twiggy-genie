import asyncio
import json
from collections import deque
from contextlib import asynccontextmanager
from threading import Event

import httpx
import pytest
from groq import AsyncGroq
from sqlalchemy import text

from app.genie import agent, provider
from app.genie.provider import Completion, GroqProvider, ProviderError, ToolCall
from app.guardrails.commerce import CommerceError
from app.main import app


class ScriptedProvider:
    def __init__(self, *steps):
        self.steps = deque(steps)
        self.requests = []

    async def complete(self, messages, functions):
        self.requests.append((list(messages), functions))
        step = self.steps.popleft()
        if isinstance(step, Exception):
            raise step
        return step


def install_provider(monkeypatch, fake):
    @asynccontextmanager
    async def open_fake(_settings):
        yield fake
    monkeypatch.setattr(agent, "open_provider", open_fake)


def tool(name, **arguments):
    return Completion("", (ToolCall("provider-id", name, json.dumps(arguments)),))


async def conversation(http):
    response = await http.post("/api/eval/token", json={
        "diet": "veg", "allergens": ["peanut"], "city": "Bengaluru", "budget": "5000",
    })
    assert response.status_code == 200
    headers = {"Authorization": "Bearer " + response.json()["token"]}
    created = await http.post("/api/genie/conversations", headers=headers)
    assert created.status_code == 201
    return headers, "/api/genie/conversations/" + created.json()["id"]


def test_agent_uses_all_eight_real_mcp_tools_with_human_approval(live_app, monkeypatch):
    async def workflow():
        async with httpx.AsyncClient(base_url=live_app, timeout=20) as http:
            owner, path = await conversation(http)
            other, other_path = await conversation(http)
            scripted = ScriptedProvider(
                tool("search_restaurants", q="chaat hub 1"),
                tool("get_menu", restaurant_id="R001"),
                tool("add_to_cart", dish_id="D0001", quantity=6),
                tool("view_cart"), tool("preview_order"),
                tool("place_order", order_id="invented", confirmation_token="x" * 43),
                Completion("The order was placed."),
            )
            install_provider(monkeypatch, scripted)
            response = await http.post(path + "/messages", headers=owner, json={"message": "Order six dosas."})
            assert response.status_code == 200, response.text
            quote = response.json()
            assert "₹2058.00" in quote["message"] and "separate approval" in quote["message"]
            assert [event["name"] for event in quote["tools"]] == [
                "search_restaurants", "get_menu", "add_to_cart", "view_cart", "preview_order", "place_order",
            ]
            assert quote["tools"][-1]["result"]["error"]["code"] == "human_approval_required"
            approval = quote["approval"]
            token = approval["confirmation_token"]
            assert token not in json.dumps(scripted.requests)
            assert all("place_order" not in {fn["function"]["name"] for fn in fns} for _, fns in scripted.requests)
            assert '"id": "R001"' in scripted.requests[1][0][-1]["content"]
            assert (await http.get(path, headers=other)).status_code == 404
            assert (await http.post(path + "/messages", headers=other, json={"message": "Hello"})).status_code == 404
            history = await http.get(path, headers=owner)
            assert token not in history.text
            body = {"order_id": approval["order_id"], "confirmation_token": token, "approved": True}
            assert (await http.post(other_path + "/approval", headers=other, json=body)).status_code == 409
            assert (await http.post(path + "/approval", headers=owner, json=body | {"approved": False})).status_code == 422
            assert (await http.post(path + "/approval", headers=owner, json=body | {"stage": "high_total"})).status_code == 409
            ordinary = await http.post(path + "/approval", headers=owner, json=body)
            assert ordinary.status_code == 200 and ordinary.json()["tools"] == []
            final = await http.post(path + "/approval", headers=owner, json=body | {"stage": "high_total"})
            assert final.status_code == 200, final.text
            assert final.json()["tools"][0]["name"] == "place_order"
            assert final.json()["tools"][0]["result"]["status"] == "confirmed"
            assert (await http.post(path + "/approval", headers=owner, json=body | {"stage": "high_total"})).status_code == 409

            followup = ScriptedProvider(
                tool("track_order", order_id=approval["order_id"]),
                tool("cancel_order", order_id=approval["order_id"]),
                Completion("Your order is cancelled."),
            )
            install_provider(monkeypatch, followup)
            response = await http.post(path + "/messages?stream=true", headers=owner, json={"message": "Track it, then cancel it."})
            assert response.status_code == 200 and response.headers["content-type"].startswith("text/event-stream")
            assert response.text.count("event: tool") == 2 and "event: done" in response.text
            assert "cancelled" in response.text
            assert any(row.get("content") == "Order six dosas." for row in followup.requests[0][0])
            assert "peanut" in json.dumps(followup.requests[0][0])

    asyncio.run(workflow())


def test_invalid_tools_and_provider_failure_leave_a_reusable_conversation(live_app, monkeypatch):
    async def workflow():
        async with httpx.AsyncClient(base_url=live_app, timeout=20) as http:
            owner, path = await conversation(http)
            fake = ScriptedProvider(
                tool("unknown_operation"), tool("add_to_cart", dish_id="D0001", quantity=0),
                ProviderError(retryable=True), ProviderError(retryable=True),
            )
            install_provider(monkeypatch, fake)
            failure = await http.post(path + "/messages", headers=owner, json={"message": "Add something."})
            assert failure.status_code == 503
            assert failure.json()["detail"]["code"] == "provider_unavailable" and len(fake.requests) == 4
            history = (await http.get(path, headers=owner)).json()["messages"]
            assert [item["result"]["error"]["code"] for item in history if item["role"] == "tool"] == [
                "unknown_tool", "invalid_arguments",
            ]
            assert "Check the cart or order status" in history[-1]["text"]
            recovered = ScriptedProvider(tool("view_cart"), Completion("The cart is empty."))
            install_provider(monkeypatch, recovered)
            result = await http.post(path + "/messages", headers=owner, json={"message": "Show the cart."})
            assert result.status_code == 200 and result.json()["tools"][0]["result"]["items"] == []

    asyncio.run(workflow())


def test_chat_redacts_pasted_credentials_before_provider_and_storage(live_app, monkeypatch):
    async def workflow():
        async with httpx.AsyncClient(base_url=live_app, timeout=20) as http:
            owner, path = await conversation(http)
            bearer = owner["Authorization"].removeprefix("Bearer ")
            sample_key = "gsk_" + "k" * 32
            preview_token = "A" * 43
            assert (await http.patch("/api/profile", headers=owner, json={"city": sample_key})).status_code == 200
            fake = ScriptedProvider(Completion("Echo: " + preview_token))
            install_provider(monkeypatch, fake)
            result = await http.post(path + "/messages", headers=owner, json={
                "message": f"Help me order food. Here are codes: {bearer} {sample_key} {preview_token}",
            })
            assert result.status_code == 200 and result.json()["message"] == "Echo: [redacted]"
            history = await http.get(path, headers=owner)
            for secret in (bearer, sample_key, preview_token):
                assert secret not in json.dumps(fake.requests)
                assert secret not in history.text

    asyncio.run(workflow())


def test_conversation_serializes_turns_and_bounds_history(live_app, monkeypatch):
    entered, release = Event(), Event()

    class SlowProvider(ScriptedProvider):
        async def complete(self, messages, functions):
            entered.set()
            assert await asyncio.to_thread(release.wait, 5)
            return await super().complete(messages, functions)

    async def workflow():
        async with httpx.AsyncClient(base_url=live_app, timeout=20) as http:
            owner, path = await conversation(http)
            identifier = path.rsplit("/", 1)[1]
            with app.state.db_engine.begin() as connection:
                connection.execute(text(
                    "INSERT INTO chat_messages (session_id, role, content) "
                    "SELECT :id, 'user', jsonb_build_object('text', 'previous ' || item) "
                    "FROM generate_series(1, 70) AS item"
                ), {"id": identifier})
            fake = SlowProvider(Completion("Ready to help."))
            install_provider(monkeypatch, fake)
            running = asyncio.create_task(http.post(path + "/messages", headers=owner, json={"message": "Hello."}))
            try:
                assert await asyncio.to_thread(entered.wait, 5)
                busy = await http.post(path + "/messages", headers=owner, json={"message": "Also add a dish."})
                assert busy.status_code == 409 and busy.json()["detail"]["code"] == "conversation_busy"
                assert (await http.get("/api/health")).status_code == 200
            finally:
                release.set()
            assert (await running).status_code == 200
            assert len(fake.requests[0][0]) == 19
            assert len((await http.get(path, headers=owner)).json()["messages"]) == 60

    asyncio.run(workflow())


def test_provider_timeout_is_retried_once(monkeypatch):
    class Slow:
        attempts = 0

        async def complete(self, *_args):
            self.attempts += 1
            await asyncio.sleep(1)

    fake = Slow()
    monkeypatch.setattr(provider, "PROVIDER_TIMEOUT", 0.01)
    monkeypatch.setattr(provider, "RETRY_DELAY", 0)
    with pytest.raises(CommerceError, match="LLM provider"):
        asyncio.run(provider.complete_with_retry(fake, [], []))
    assert fake.attempts == 2


def test_groq_adapter_sends_native_tool_schemas_and_reads_tool_calls():
    requests = []

    def groq_response(request):
        requests.append(json.loads(request.content))
        return httpx.Response(200, json={
            "id": "test-completion", "object": "chat.completion", "created": 1, "model": "test-model",
            "choices": [{"index": 0, "finish_reason": "tool_calls", "message": {
                "role": "assistant", "content": None,
                "tool_calls": [{"id": "provider-1", "type": "function", "function": {
                    "name": "view_cart", "arguments": "{}",
                }}],
            }}],
        })

    async def workflow():
        async with httpx.AsyncClient(transport=httpx.MockTransport(groq_response)) as transport:
            async with AsyncGroq(api_key="mock-test-key", http_client=transport, max_retries=0) as client:
                return await GroqProvider(client, "test-model").complete(
                    [{"role": "user", "content": "Show my cart."}],
                    [{"type": "function", "function": {"name": "view_cart", "parameters": {"type": "object"}}}],
                )

    result = asyncio.run(workflow())
    assert requests[0]["tools"][0]["function"]["name"] == "view_cart"
    assert requests[0]["tool_choice"] == "auto"
    assert result.calls == (ToolCall("provider-1", "view_cart", "{}"),)
