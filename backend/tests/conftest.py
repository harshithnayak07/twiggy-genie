import pytest
from sqlalchemy import create_engine, text

from app.core.config import Settings
from app.core.db import postgres_url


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
