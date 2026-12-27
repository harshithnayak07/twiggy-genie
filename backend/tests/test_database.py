import json
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from uuid import UUID, uuid4

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import CheckConstraint, Connection, Executable, create_engine, inspect, select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.schema import CreateSchema

from app.core.config import PROJECT_ROOT, Settings
from app.main import app
from app.models import (
    Base,
    Cart,
    CartItem,
    ChatMessage,
    ChatSession,
    Dish,
    Order,
    OrderItem,
    Restaurant,
    User,
    UserProfile,
)
from app.scripts.seed import DATASET_DIR, seed_catalog


@pytest.fixture
def database(test_database_url):
    engine = create_engine(test_database_url, connect_args={"connect_timeout": 5})
    try:
        with engine.connect() as connection, connection.begin() as transaction:
            schema = f"test_{uuid4().hex}"
            connection.execute(CreateSchema(schema))
            connection.execute(text(f"SET LOCAL search_path TO {schema}"))
            config = Config(str(PROJECT_ROOT / "backend" / "alembic.ini"))
            config.attributes["connection"] = connection
            try:
                yield connection, config
            finally:
                transaction.rollback()
    finally:
        engine.dispose()


def test_migration_round_trip(database):
    connection, config = database
    assert connection.scalar(text("SELECT 1")) == 1
    command.upgrade(config, "head")

    schema = inspect(connection)
    tables = set(schema.get_table_names()) - {"alembic_version"}
    assert tables == set(Base.metadata.tables)
    assert len(tables) == 10
    for table in Base.metadata.sorted_tables:
        expected_checks = {c.name for c in table.constraints if isinstance(c, CheckConstraint)}
        assert {c["name"] for c in schema.get_check_constraints(table.name)} == expected_checks
    command.check(config)

    command.downgrade(config, "base")
    assert set(inspect(connection).get_table_names()) == {"alembic_version"}
    command.upgrade(config, "head")
    assert set(inspect(connection).get_table_names()) == tables | {"alembic_version"}


def test_migration_preserves_existing_account(database):
    connection, config = database
    command.upgrade(config, "0001")
    user_id = connection.scalar(text(
        "INSERT INTO users (email, password_hash) VALUES ('Legacy@Example.COM', 'old-hash') RETURNING id"
    ))
    connection.execute(
        text("INSERT INTO user_profiles (user_id, diet, city) VALUES (:id, 'egg', 'Pune')"),
        {"id": user_id},
    )
    command.upgrade(config, "head")
    user = connection.execute(select(User.__table__).where(User.id == user_id)).mappings().one()
    profile = connection.execute(select(UserProfile.__table__).where(UserProfile.user_id == user_id)).mappings().one()
    assert (user["email"], user["password_hash"]) == ("legacy@example.com", "old-hash")
    assert (profile["diet"], profile["city"], profile["name"]) == ("eggetarian", "Pune", None)


def test_application_startup_on_test_database(database, monkeypatch):
    connection, _ = database
    expected_database = connection.scalar(text("SELECT current_database()"))
    monkeypatch.setenv("DATABASE_URL", Settings().test_database_url)
    monkeypatch.setenv("JWT_SECRET", "test signing key only with at least 32 bytes")
    with TestClient(app) as client:
        assert client.get("/api/health").json() == {"status": "ok"}
        engine = app.state.db_engine
        with engine.connect() as startup_connection:
            assert startup_connection.scalar(text("SELECT current_database()")) == expected_database
    assert not hasattr(app.state, "db_engine")


def assert_rejected(connection: Connection, statement: Executable, sqlstate: str) -> None:
    with pytest.raises(IntegrityError) as error, connection.begin_nested():
        connection.execute(statement)
    assert error.value.orig.sqlstate == sqlstate


def test_seed_preserves_catalog_and_enforces_constraints(database):
    connection, config = database
    command.upgrade(config, "head")
    assert seed_catalog(connection) == (120, 3000)
    assert seed_catalog(connection) == (120, 3000)

    for table, count in ((Restaurant.__table__, 120), (Dish.__table__, 3000)):
        expected = json.loads(
            (DATASET_DIR / f"{table.name}.json").read_text(encoding="utf-8"),
            parse_float=Decimal,
        )
        actual = connection.execute(select(table).order_by(table.c.id)).mappings().all()
        assert len(actual) == len({row["id"] for row in actual}) == count
        assert actual == sorted(expected, key=lambda row: row["id"])

    restaurants = Restaurant.__table__
    dishes = Dish.__table__
    dish = dict(connection.execute(select(dishes).limit(1)).mappings().one())
    orphans = dishes.outerjoin(restaurants, restaurants.c.id == dishes.c.restaurant_id)
    orphan_ids = select(dishes.c.id).select_from(orphans).where(restaurants.c.id.is_(None))
    assert connection.scalar(orphan_ids) is None
    assert_rejected(connection, dishes.insert().values(dish), "23505")
    orphan = dish | {"id": "D9999", "restaurant_id": "R999"}
    assert_rejected(connection, dishes.insert().values(orphan), "23503")
    invalid_spice = dish | {"id": "D9999", "spice_level": -1}
    assert_rejected(connection, dishes.insert().values(invalid_spice), "23514")


def test_user_data_and_order_snapshots(database):
    connection, config = database
    command.upgrade(config, "head")
    seed_catalog(connection)

    users = User.__table__
    profiles = UserProfile.__table__
    carts = Cart.__table__
    cart_items = CartItem.__table__
    orders = Order.__table__
    order_items = OrderItem.__table__
    dishes = Dish.__table__

    owner = connection.scalar(
        users.insert().values(email="owner@example.test", password_hash="unused").returning(users.c.id)
    )
    other = connection.scalar(
        users.insert().values(email="other@example.test", password_hash="unused").returning(users.c.id)
    )
    assert isinstance(owner, UUID) and isinstance(other, UUID)
    profile = {"user_id": owner, "city": "Pune", "diet": "veg", "budget": Decimal("300.50")}
    connection.execute(profiles.insert().values(profile))
    saved_budget = connection.scalar(select(profiles.c.budget).where(profiles.c.user_id == owner))
    assert saved_budget == Decimal("300.50")
    assert_rejected(connection, profiles.insert().values(profile), "23505")

    cart_id, version = connection.execute(
        carts.insert().values(user_id=owner).returning(carts.c.id, carts.c.version)
    ).one()
    assert version == 1
    assert_rejected(connection, carts.update().where(carts.c.id == cart_id).values(version=0), "23514")
    connection.execute(carts.update().where(carts.c.id == cart_id).values(version=version + 1))
    cart_item = {"cart_id": cart_id, "dish_id": "D0001", "quantity": 1}
    connection.execute(cart_items.insert().values(cart_item))
    assert_rejected(connection, cart_items.insert().values(cart_item), "23505")

    now = datetime.now(timezone.utc)
    values = {
        "user_id": owner,
        "cart_id": cart_id,
        "cart_version": version + 1,
        "total": Decimal("125.50"),
        "created_at": now,
        "confirmation_expires_at": now + timedelta(minutes=5),
        "confirmation_digest": "a" * 64,
    }
    wrong_owner = values | {"user_id": other}
    assert_rejected(connection, orders.insert().values(wrong_owner), "23503")
    order_id = connection.scalar(orders.insert().values(values).returning(orders.c.id))
    assert_rejected(connection, orders.insert().values(values), "23505")

    snapshot = {"order_id": order_id, "dish_id": "D0001", "quantity": 1, "unit_price": values["total"]}
    connection.execute(order_items.insert().values(snapshot))
    connection.execute(dishes.update().where(dishes.c.id == "D0001").values(price=Decimal("200.00")))
    saved_price = connection.scalar(select(order_items.c.unit_price).where(order_items.c.order_id == order_id))
    assert saved_price == Decimal("125.50")

    confirmed = {"confirmed_at": now, "status": "confirmed"}
    digest = values["confirmation_digest"]
    assert Order.claim_confirmation(connection, user_id=owner, digest=digest) is None
    connection.execute(orders.update().where(orders.c.id == order_id).values(approved_at=now))
    assert Order.claim_confirmation(connection, user_id=other, digest=digest) is None
    assert Order.claim_confirmation(connection, user_id=owner, digest=digest) == order_id
    assert Order.claim_confirmation(connection, user_id=owner, digest=digest) is None
    repeated = values | confirmed | {"confirmation_digest": "b" * 64}
    assert_rejected(connection, orders.insert().values(repeated), "23505")
    expired = values | {
        "confirmation_digest": "c" * 64,
        "created_at": now - timedelta(minutes=10),
        "confirmation_expires_at": now,
        "approved_at": now - timedelta(minutes=2),
    }
    assert_rejected(connection, orders.insert().values(expired | confirmed), "23514")
    connection.execute(orders.insert().values(expired))
    assert Order.claim_confirmation(connection, user_id=owner, digest=expired["confirmation_digest"]) is None

    stale = values | {"confirmation_digest": "d" * 64, "approved_at": now}
    connection.execute(orders.insert().values(stale))
    connection.execute(carts.update().where(carts.c.id == cart_id).values(version=version + 2))
    assert Order.claim_confirmation(connection, user_id=owner, digest=stale["confirmation_digest"]) is None


def test_conversation_belongs_to_user_and_preserves_message_order(database):
    connection, config = database
    command.upgrade(config, "head")
    users = User.__table__
    sessions = ChatSession.__table__
    messages = ChatMessage.__table__
    owner = connection.scalar(
        users.insert().values(email="chat@example.test", password_hash="unused").returning(users.c.id)
    )
    session_id = connection.scalar(sessions.insert().values(user_id=owner).returning(sessions.c.id))
    assert_rejected(connection, sessions.insert().values(user_id=uuid4()), "23503")

    conversation = [
        {"session_id": session_id, "role": "user", "content": {"text": "Show a menu"}},
        {"session_id": session_id, "role": "tool", "content": {"restaurant_id": "R001"}},
    ]
    connection.execute(messages.insert(), conversation)
    history = connection.execute(
        select(messages.c.session_id, messages.c.role, messages.c.content)
        .join(sessions, sessions.c.id == messages.c.session_id)
        .where(sessions.c.user_id == owner)
        .order_by(messages.c.id)
    ).mappings().all()
    assert history == conversation
