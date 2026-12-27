import asyncio
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import dataclass
from typing import Protocol

from groq import APIConnectionError, APIStatusError, AsyncGroq, GroqError

from app.core.config import Settings
from app.guardrails.commerce import CommerceError

PROVIDER_TIMEOUT = 10
RETRY_DELAY = 0.25


@dataclass(frozen=True)
class ToolCall:
    id: str
    name: str
    arguments: str


@dataclass(frozen=True)
class Completion:
    text: str
    calls: tuple[ToolCall, ...] = ()


class Provider(Protocol):
    async def complete(self, messages: list[dict], functions: list[dict]) -> Completion: ...


class ProviderError(Exception):
    def __init__(self, *, retryable: bool) -> None:
        self.retryable = retryable


class GroqProvider:
    def __init__(self, client: AsyncGroq, model: str) -> None:
        self.client = client
        self.model = model

    async def complete(self, messages: list[dict], functions: list[dict]) -> Completion:
        try:
            result = await self.client.chat.completions.create(
                model=self.model, messages=messages, tools=functions,
                tool_choice="auto", temperature=0, max_completion_tokens=1200,
            )
        except APIConnectionError:
            raise ProviderError(retryable=True) from None
        except APIStatusError as error:
            raise ProviderError(retryable=error.status_code in {408, 429} or error.status_code >= 500) from None
        except GroqError:
            raise ProviderError(retryable=False) from None
        if not result.choices:
            raise ProviderError(retryable=False)
        message = result.choices[0].message
        calls = tuple(
            ToolCall(call.id, call.function.name, call.function.arguments) for call in (message.tool_calls or [])
        )
        return Completion(message.content or "", calls)


@asynccontextmanager
async def open_provider(settings: Settings) -> AsyncIterator[Provider]:
    key = settings.groq_api_key.get_secret_value()
    if not key.strip():
        raise CommerceError(503, "provider_unconfigured", "Genie does not have an LLM provider configured.")
    async with AsyncGroq(api_key=key, timeout=8, max_retries=0) as client:
        yield GroqProvider(client, settings.groq_model)


async def complete_with_retry(provider: Provider, messages: list[dict], functions: list[dict]) -> Completion:
    for attempt in range(2):
        try:
            return await asyncio.wait_for(provider.complete(messages, functions), timeout=PROVIDER_TIMEOUT)
        except (ProviderError, asyncio.TimeoutError) as error:
            if attempt == 0 and (isinstance(error, asyncio.TimeoutError) or error.retryable):
                await asyncio.sleep(RETRY_DELAY)
                continue
            raise CommerceError(503, "provider_unavailable", "Genie could not reach its LLM provider.") from None
    raise AssertionError("Provider retry loop exhausted.")
