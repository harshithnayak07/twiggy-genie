from sqlalchemy import Engine, create_engine, text
from sqlalchemy.engine import URL, make_url
from sqlalchemy.exc import ArgumentError

from app.core.config import Settings


def postgres_url(value: str, variable: str = "DATABASE_URL") -> URL:
    if not value.strip():
        raise ValueError(f"Set {variable} to a PostgreSQL connection URL.")

    try:
        url = make_url(value)
    except (ArgumentError, ValueError):
        raise ValueError(f"{variable} is not a valid PostgreSQL connection URL.") from None

    if url.drivername not in {"postgres", "postgresql", "postgresql+psycopg"}:
        raise ValueError(f"{variable} must use PostgreSQL with psycopg.")

    return url.set(drivername="postgresql+psycopg")


def create_database_engine() -> Engine:
    return create_engine(
        postgres_url(Settings().database_url),
        pool_pre_ping=True,
        hide_parameters=True,
        connect_args={"connect_timeout": 5},
    )


def check_database(engine: Engine) -> None:
    with engine.connect() as connection:
        connection.execute(text("SELECT 1"))
