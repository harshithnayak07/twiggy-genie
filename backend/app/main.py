from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy.exc import SQLAlchemyError
from starlette.concurrency import run_in_threadpool
from starlette.routing import Route

from app.core.config import Settings
from app.core.db import check_database, create_database_engine
from app.core.security import validate_jwt_settings
from app.guardrails.commerce import CommerceError
from app.mcp.server import MCPEndpoint, create_mcp_manager
from app.routers.commerce import router as commerce_router
from app.routers.evaluation import router as evaluation_router
from app.routers.genie import router as genie_router
from app.routers.identity import router as identity_router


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
        settings = Settings()
        try:
            validate_jwt_settings(settings)
        except ValueError as error:
            raise RuntimeError(str(error)) from None
        app.state.db_engine = engine
        app.state.settings = settings
        app.state.mcp_manager = create_mcp_manager(engine, settings)
        async with app.state.mcp_manager.run():
            yield
    finally:
        if hasattr(app.state, "db_engine"):
            del app.state.db_engine
            del app.state.settings
        if hasattr(app.state, "mcp_manager"):
            del app.state.mcp_manager
        await run_in_threadpool(engine.dispose)


app = FastAPI(title="Twiggy Genie", lifespan=lifespan)
app.include_router(identity_router)
app.include_router(commerce_router)
app.include_router(evaluation_router)
app.include_router(genie_router)
app.router.routes.append(Route("/mcp", MCPEndpoint()))


@app.exception_handler(CommerceError)
async def commerce_error(_request: Request, error: CommerceError) -> JSONResponse:
    return JSONResponse(status_code=error.status, content={"detail": {"code": error.code, "message": str(error)}})


@app.exception_handler(RequestValidationError)
async def invalid_request(_request: Request, _error: RequestValidationError) -> JSONResponse:
    return JSONResponse(status_code=422, content={"detail": "Invalid request fields."})


@app.exception_handler(SQLAlchemyError)
async def database_error(_request: Request, _error: SQLAlchemyError) -> JSONResponse:
    return JSONResponse(status_code=503, content={"detail": "Database operation unavailable."})


@app.get("/api/health")
def health() -> dict[str, str]:
    return {"status": "ok"}
