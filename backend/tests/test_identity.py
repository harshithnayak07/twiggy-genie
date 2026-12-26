from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from uuid import uuid4

import jwt
import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select, text
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session
from sqlalchemy.schema import CreateSchema, DropSchema

from app.core.config import PROJECT_ROOT
from app.core.security import JWT_ISSUER
from app.main import app
from app.models import User
from app.schemas.identity import Login
from app.services import identity

TEST_SECRET = "test signing key for identity tests, with at least 48 bytes"
PASSWORD = "a long sample password for tests"


@pytest.fixture
def client(test_database_url, monkeypatch):
    schema = f"test_identity_{uuid4().hex}"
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
            monkeypatch.setenv("JWT_SECRET", TEST_SECRET)
            monkeypatch.setenv("JWT_EXPIRY_MINUTES", "12")
            with TestClient(app) as test_client:
                yield test_client
        finally:
            with engine.begin() as connection:
                connection.execute(DropSchema(schema, cascade=True))
    finally:
        engine.dispose()


def register(client, email: str) -> dict[str, str]:
    response = client.post("/api/auth/register", json={"email": email, "password": PASSWORD})
    assert response.status_code == 201
    assert response.headers["cache-control"] == "no-store"
    assert set(response.json()) == {"access_token", "token_type"}
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


def test_registration_normalizes_email_and_hashes_password(client):
    headers = register(client, "  Person@Example.com ")
    with app.state.db_engine.connect() as connection:
        user = connection.execute(select(User.__table__)).mappings().one()
    assert user["email"] == "person@example.com"
    assert user["password_hash"].startswith("$argon2id$")
    assert PASSWORD not in user["password_hash"]
    claims = jwt.decode(headers["Authorization"][7:], TEST_SECRET, algorithms=["HS256"], issuer=JWT_ISSUER)
    assert claims["sub"] == str(user["id"])
    assert claims["exp"] - claims["iat"] == 12 * 60

    credentials = {"email": "PERSON@example.com", "password": PASSWORD}
    assert client.post("/api/auth/register", json=credentials).status_code == 409
    login = client.post("/api/auth/login", json=credentials)
    assert login.status_code == 200 and login.headers["cache-control"] == "no-store"
    wrong = client.post("/api/auth/login", json=credentials | {"password": "wrong"})
    unknown = client.post("/api/auth/login", json=credentials | {"email": "unknown@example.com"})
    assert wrong.status_code == unknown.status_code == 401
    assert wrong.json() == unknown.json()


def test_profile_updates_are_validated_and_isolated(client):
    alice = register(client, "alice@example.com")
    bob = register(client, "bob@example.com")
    fields = {
        "name": " Alice ",
        "delivery_address": "21 Market Street",
        "city": "Pune",
        "latitude": "18.520430",
        "longitude": "73.856744",
        "diet": "jain",
        "allergens": [" Peanut ", "peanut"],
        "budget": "350.50",
    }
    result = client.patch("/api/profile", headers=alice, json=fields)
    assert result.status_code == 200
    assert result.headers["cache-control"] == "no-store"
    assert result.json() == fields | {"name": "Alice", "allergens": ["peanut"]}
    saved = client.get("/api/profile", headers=alice)
    assert saved.json() == result.json()
    assert saved.headers["cache-control"] == "no-store"
    assert client.get("/api/profile", headers=bob).json()["name"] is None
    invalid_updates = (
        {"user_id": str(uuid4())}, {"latitude": None}, {"budget": -1}, {"diet": "egg"}, {"name": "a\0b"}
    )
    for update in invalid_updates:
        assert client.patch("/api/profile", headers=alice, json=update).status_code == 422
    assert client.get("/api/profile", headers=alice).json() == result.json()
    cleared = client.patch("/api/profile", headers=alice, json={"latitude": None, "longitude": None})
    assert cleared.status_code == 200
    assert cleared.json()["latitude"] is None and cleared.json()["longitude"] is None


def test_validation_and_invalid_tokens_do_not_leak_credentials(client):
    invalid = client.post("/api/auth/register", json={"email": "bad", "password": "private"})
    assert invalid.status_code == 422 and "private" not in invalid.text
    assert client.post(
        "/api/auth/register", json={"email": "valid@example.com", "password": " " * 15}
    ).status_code == 422
    assert client.get("/api/profile").status_code == 401
    assert client.patch("/api/profile", json={}).status_code == 401

    headers = register(client, "person@example.com")
    claims = jwt.decode(headers["Authorization"][7:], TEST_SECRET, algorithms=["HS256"])
    expired = claims | {"exp": datetime.now(timezone.utc) - timedelta(seconds=1)}
    tokens = (
        jwt.encode(expired, TEST_SECRET, algorithm="HS256"),
        jwt.encode(claims, "wrong signing key of more than 32 bytes", algorithm="HS256"),
        jwt.encode(claims, TEST_SECRET, algorithm="HS384"),
        jwt.encode(claims | {"sub": "not-a-uuid"}, TEST_SECRET, algorithm="HS256"),
        jwt.encode({k: v for k, v in claims.items() if k != "exp"}, TEST_SECRET, algorithm="HS256"),
    )
    for token in tokens:
        response = client.get("/api/profile", headers={"Authorization": f"Bearer {token}"})
        assert response.status_code == 401
        assert response.headers["www-authenticate"] == "Bearer"
        assert token not in response.text


def test_concurrent_registrations_create_one_account(client):
    def attempt(email: str) -> int:
        return client.post("/api/auth/register", json={"email": email, "password": PASSWORD}).status_code

    with ThreadPoolExecutor(max_workers=2) as workers:
        statuses = workers.map(attempt, ("Race@example.com", "race@EXAMPLE.COM"))
        assert sorted(statuses) == [201, 409]


def test_login_releases_connection_before_argon2(client, monkeypatch):
    register(client, "pool@example.com")
    original_verify = identity.verify_password
    with Session(app.state.db_engine) as session:
        def verify_after_checkout_ends(password: str, password_hash: str) -> bool:
            assert not session.in_transaction()
            return original_verify(password, password_hash)

        monkeypatch.setattr(identity, "verify_password", verify_after_checkout_ends)
        assert identity.authenticate(session, Login(email="pool@example.com", password=PASSWORD))


def test_database_error_response_hides_private_details(client, monkeypatch):
    register(client, "error@example.com")

    def fail_lookup(*_args):
        raise OperationalError(None, None, Exception("sensitive database detail"))

    monkeypatch.setattr(identity, "find_user", fail_lookup)
    response = client.post("/api/auth/login", json={"email": "error@example.com", "password": PASSWORD})
    assert response.status_code == 503
    assert response.json() == {"detail": "Database operation unavailable."}
