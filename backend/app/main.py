from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from sqlalchemy.exc import SQLAlchemyError
from starlette.concurrency import run_in_threadpool

from app.core.db import check_database, create_database_engine


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    try:
        engine = create_database_engine()
    except ValueError as error:
        raise RuntimeError(str(error)) from None

    try:
        try:
            await run_in_threadpool(check_database, engine)
        except SQLAlchemyError:
            raise RuntimeError("PostgreSQL startup check failed. Verify DATABASE_URL and database access.") from None
        app.state.db_engine = engine
        yield
    finally:
        if hasattr(app.state, "db_engine"):
            del app.state.db_engine
        await run_in_threadpool(engine.dispose)


app = FastAPI(title="Twiggy Genie", lifespan=lifespan)


@app.get("/api/health")
def health() -> dict[str, str]:
    return {"status": "ok"}
