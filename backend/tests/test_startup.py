from unittest.mock import Mock

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.exc import OperationalError

from app import main


@pytest.mark.parametrize("value", ["", "sqlite:///db", "postgresql://user:private@localhost:bad/db"])
def test_invalid_database_settings_fail_startup(monkeypatch, value):
    monkeypatch.setenv("DATABASE_URL", value)
    with pytest.raises(RuntimeError, match="DATABASE_URL") as error, TestClient(main.app):
        pytest.fail("Startup accepted invalid database settings.")
    assert "private" not in str(error.value)


def test_connection_failure_is_redacted_and_disposes_engine(monkeypatch):
    engine = Mock()
    monkeypatch.setattr(main, "create_database_engine", lambda: engine)
    engine.connect.side_effect = OperationalError(None, None, Exception("private connection details"))

    with pytest.raises(RuntimeError, match="PostgreSQL startup check failed") as error, TestClient(main.app):
        pytest.fail("Startup accepted an unavailable database.")
    assert "private" not in str(error.value)
    engine.dispose.assert_called_once_with()


def test_short_jwt_secret_fails_startup_and_disposes_engine(monkeypatch):
    engine = Mock()
    monkeypatch.setattr(main, "create_database_engine", lambda: engine)
    monkeypatch.setattr(main, "check_database", Mock())
    monkeypatch.setenv("JWT_SECRET", "private-short-value")

    with pytest.raises(RuntimeError, match="JWT_SECRET") as error, TestClient(main.app):
        pytest.fail("Startup accepted a short JWT secret.")
    assert "private-short-value" not in str(error.value)
    engine.dispose.assert_called_once_with()
