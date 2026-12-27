from uuid import uuid4

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text

from sqlalchemy.schema import CreateSchema, DropSchema

from app.core.config import PROJECT_ROOT, Settings
from app.core.db import postgres_url
from app.main import app

TEST_JWT_SECRET = "test signing key for API tests, with at least 48 bytes"


@pytest.fixture
def test_database_url():
    settings = Settings()
    development = postgres_url(settings.database_url)
    url = postgres_url(settings.test_database_url, "TEST_DATABASE_URL")
    if not development.database or not url.database or development.database == url.database:
        pytest.fail("Configure distinct named PostgreSQL databases for development and tests.")
    engine = create_engine(url, connect_args={"connect_timeout": 5}, hide_parameters=True)
    try:
        with engine.connect() as connection:
            if connection.scalar(text("SELECT current_database()")) != url.database:
                pytest.fail("The PostgreSQL test connection reached an unexpected database.")
    finally:
        engine.dispose()
    return url


@pytest.fixture
def isolated_api_database(test_database_url, monkeypatch):
    schema = f"test_api_{uuid4().hex}"
    engine = create_engine(test_database_url, hide_parameters=True)
    try:
        with engine.begin() as connection:
            connection.execute(CreateSchema(schema))
        try:
            with engine.begin() as connection:
                connection.execute(text(f"SET LOCAL search_path TO {schema}"))
                config = Config(str(PROJECT_ROOT / "backend" / "alembic.ini"))
                config.attributes["connection"] = connection
                command.upgrade(config, "head")
            url = test_database_url.update_query_dict({"options": f"-csearch_path={schema}"})
            monkeypatch.setenv("DATABASE_URL", url.render_as_string(hide_password=False))
            monkeypatch.setenv("JWT_SECRET", TEST_JWT_SECRET)
            monkeypatch.setenv("JWT_EXPIRY_MINUTES", "12")
            yield url
        finally:
            with engine.begin() as connection:
                connection.execute(DropSchema(schema, cascade=True))
    finally:
        engine.dispose()


@pytest.fixture
def client(isolated_api_database):
    with TestClient(app) as test_client:
        yield test_client
