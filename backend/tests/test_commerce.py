from concurrent.futures import ThreadPoolExecutor
from decimal import Decimal

import pytest
from sqlalchemy import text
from sqlalchemy.exc import OperationalError

from app.main import app
from app.scripts.seed import seed_catalog
from app.services import commerce


@pytest.fixture
def shop(client):
    with app.state.db_engine.begin() as connection:
        assert seed_catalog(connection) == (120, 3000)
    return client


def shopper(client, email="shopper@example.com", **profile):
    account = client.post("/api/auth/register", json={"email": email, "password": "sample shopping password"})
    assert account.status_code == 201
    headers = {"Authorization": f"Bearer {account.json()['access_token']}"}
    saved = client.patch(
        "/api/profile", headers=headers,
        json={"latitude": "13.042210", "longitude": "77.613550", **profile},
    )
    assert saved.status_code == 200
    return headers


def add(client, headers, dish_id="D0001", quantity=1):
    return client.post("/api/cart/items", headers=headers, json={"dish_id": dish_id, "quantity": quantity})


def preview(client, headers):
    result = client.post("/api/orders/preview", headers=headers)
    assert result.status_code == 201, result.text
    return "/api/orders/" + result.json()["id"], result.json()


def order_action(client, path, headers, action, quote, **fields):
    return client.post(
        f"{path}/{action}", headers=headers,
        json={"confirmation_token": quote["confirmation_token"], **fields},
    )


def error_code(response, status):
    assert response.status_code == status, response.text
    return response.json()["detail"]["code"]


def test_search_menu_and_cart_guardrails(shop):
    headers = shopper(shop, diet="veg", allergens=["gluten"], budget="700")
    assert shop.get("/api/restaurants").status_code == 401
    result = shop.get(
        "/api/restaurants", headers=headers, params={"city": "bengaluru", "q": "chaat hub 1", "limit": 1}
    )
    assert result.status_code == 200
    assert result.json()[0]["id"] == "R001" and "description" not in result.json()[0]
    closed = shop.get("/api/restaurants", headers=headers, params={"q": "13", "open_only": "false"})
    assert any(row["id"] == "R013" and not row["is_open"] for row in closed.json())
    menu = shop.get(
        "/api/restaurants/R001/menu", headers=headers,
        params={"max_price": "300", "exclude_allergens": "peanut", "diet": "jain"},
    )
    assert menu.status_code == 200
    rows = menu.json()["dishes"]
    assert "D0005" in {row["id"] for row in rows}
    assert all(row["jain_friendly"] and Decimal(row["price"]) <= 300 for row in rows)
    assert all(not {"gluten", "peanut"}.intersection(row["allergens"]) for row in rows)
    assert error_code(shop.get("/api/restaurants/R999/menu", headers=headers), 404) == "restaurant_not_found"
    assert error_code(add(shop, headers, "D0002"), 422) == "diet_restricted"
    assert error_code(add(shop, headers, "D0003"), 422) == "allergen_restricted"
    assert error_code(add(shop, headers, "D0301"), 409) == "restaurant_closed"
    assert error_code(add(shop, headers, "D9999"), 404) == "dish_not_found"
    assert add(shop, headers, quantity=True).status_code == 422
    assert error_code(add(shop, headers, quantity=3), 422) == "budget_exceeded"

    cart = shop.post("/api/cart", headers=headers).json()
    assert cart["items"] == [] and cart["version"] == 1
    assert add(shop, headers).json()["total"] == "343.00"
    updated = shop.patch("/api/cart/items/D0001", headers=headers, json={"quantity": 2}).json()
    assert (updated["total"], updated["version"]) == ("686.00", 3)
    assert shop.get("/api/cart", headers=headers).json() == updated
    removed = shop.delete("/api/cart/items/D0001", headers=headers).json()
    assert (removed["total"], removed["items"], removed["version"]) == ("0.00", [], 4)


def test_checkout_extra_approval_ownership_and_replay(shop):
    owner = shopper(shop)
    other = shopper(shop, "other@example.com")
    shop.post("/api/cart", headers=other)
    assert add(shop, owner, quantity=6).status_code == 200
    path, quote = preview(shop, owner)
    assert quote["total"] == "2058.00" and quote["high_total_approval_required"]
    assert quote["eta_minutes"] > 10
    assert error_code(shop.get(path, headers=other), 404) == "order_not_found"
    assert error_code(order_action(shop, path, other, "confirm", quote, approved=True), 404) == "order_not_found"
    assert error_code(shop.post(path + "/cancel", headers=owner), 409) == "order_not_cancellable"
    assert error_code(order_action(shop, path, owner, "place", quote), 409) == "approval_required"
    assert error_code(order_action(shop, path, owner, "confirm", quote, approved=False), 422) == "explicit_approval_required"
    assert order_action(shop, path, owner, "confirm", quote, approved=1).status_code == 422
    assert error_code(order_action(shop, path, owner, "approve-high-total", quote, approved=True), 409) == "extra_approval_unavailable"
    assert order_action(shop, path, owner, "confirm", quote, approved=True).status_code == 200
    assert error_code(order_action(shop, path, owner, "place", quote), 409) == "extra_approval_required"
    assert order_action(shop, path, owner, "approve-high-total", quote, approved=True).status_code == 200
    placed = order_action(shop, path, owner, "place", quote)
    assert placed.status_code == 200
    assert placed.json()["status"] == "confirmed" and placed.json()["estimated_delivery_at"]
    assert "confirmation_token" not in shop.get(path, headers=owner).json()
    assert error_code(order_action(shop, path, owner, "place", quote), 409) == "confirmation_used"
    assert shop.get("/api/cart", headers=owner).json()["items"] == []
    assert shop.post(path + "/cancel", headers=owner).json()["status"] == "cancelled"
    assert shop.get(path, headers=owner).json()["status"] == "cancelled"


def test_checkout_revalidates_cart_profile_price_and_expiry(shop):
    headers = shopper(shop)
    add(shop, headers)
    path, quote = preview(shop, headers)
    add(shop, headers)
    assert error_code(order_action(shop, path, headers, "confirm", quote, approved=True), 409) == "stale_cart"
    path, quote = preview(shop, headers)
    with app.state.db_engine.begin() as connection:
        connection.execute(text(
            "UPDATE orders SET created_at = now() - interval '10 minutes', "
            "confirmation_expires_at = now() - interval '5 minutes' WHERE id = :id"
        ), {"id": quote["id"]})
    assert error_code(order_action(shop, path, headers, "confirm", quote, approved=True), 409) == "confirmation_expired"
    path, quote = preview(shop, headers)
    forged = quote | {"confirmation_token": "x" * 43}
    assert error_code(order_action(shop, path, headers, "confirm", forged, approved=True), 403) == "invalid_confirmation"
    assert order_action(shop, path, headers, "confirm", quote, approved=True).status_code == 200
    assert shop.patch("/api/profile", headers=headers, json={"diet": "jain"}).status_code == 200
    assert error_code(order_action(shop, path, headers, "place", quote), 422) == "diet_restricted"
    assert shop.patch("/api/profile", headers=headers, json={"diet": "veg"}).status_code == 200
    assert shop.patch("/api/profile", headers=headers, json={"budget": "600"}).status_code == 200
    assert error_code(order_action(shop, path, headers, "place", quote), 422) == "budget_exceeded"
    assert shop.patch("/api/profile", headers=headers, json={"budget": None}).status_code == 200
    with app.state.db_engine.begin() as connection:
        connection.execute(text("UPDATE dishes SET price = price + 1 WHERE id = 'D0001'"))
    assert error_code(order_action(shop, path, headers, "place", quote), 409) == "quote_changed"
    assert shop.get("/api/cart", headers=headers).json()["items"][0]["quantity"] == 2


def test_missing_coordinates_and_placement_failure_roll_back(shop, monkeypatch):
    headers = shopper(shop, latitude=None, longitude=None)
    assert add(shop, headers).status_code == 200
    assert error_code(shop.post("/api/orders/preview", headers=headers), 422) == "delivery_location_required"
    assert shop.patch(
        "/api/profile", headers=headers, json={"latitude": "13.042210", "longitude": "77.613550"}
    ).status_code == 200
    path, quote = preview(shop, headers)
    assert order_action(shop, path, headers, "confirm", quote, approved=True).status_code == 200
    summarize = commerce.order_summary

    def fail_after_claim(order):
        if order.confirmed_at is not None:
            raise OperationalError(None, None, RuntimeError("simulated persistence failure"))
        return summarize(order)

    with monkeypatch.context() as patch:
        patch.setattr(commerce, "order_summary", fail_after_claim)
        assert order_action(shop, path, headers, "place", quote).status_code == 503
    assert shop.get(path, headers=headers).json()["status"] == "pending_confirmation"
    assert shop.get("/api/cart", headers=headers).json()["items"][0]["quantity"] == 1
    assert order_action(shop, path, headers, "place", quote).status_code == 200


def test_city_only_eta_filters_and_multi_restaurant_cart(shop):
    headers = shopper(shop, city="Bengaluru", latitude=None, longitude=None, budget="500")
    assert add(shop, headers, "D0001").status_code == 200
    assert error_code(add(shop, headers, "D0026"), 422) == "delivery_city_mismatch"
    assert add(shop, headers, "D0151").status_code == 200
    assert error_code(add(shop, headers, "D0151"), 422) == "budget_exceeded"

    etas = []
    for restaurant_id, dish_id in (("R001", "D0001"), ("R007", "D0151")):
        response = shop.get(f"/api/restaurants/{restaurant_id}/menu", headers=headers)
        assert response.status_code == 200
        assert response.json()["eta_basis"] == "city_centroid"
        eta = next(row["eta_minutes"] for row in response.json()["dishes"] if row["id"] == dish_id)
        etas.append(eta)
        filtered = shop.get(
            f"/api/restaurants/{restaurant_id}/menu", headers=headers, params={"max_eta_minutes": eta - 1}
        ).json()
        assert all(row["eta_minutes"] < eta for row in filtered["dishes"])
        assert dish_id not in {row["id"] for row in filtered["dishes"]}
    found = shop.get("/api/restaurants", headers=headers, params={"max_eta_minutes": max(etas), "limit": 100})
    assert {"R001", "R007"} <= {row["id"] for row in found.json()}
    assert shop.get("/api/restaurants", headers=headers, params={"max_eta_minutes": 1}).json() == []
    path, quote = preview(shop, headers)
    assert quote["eta_basis"] == "city_centroid" and quote["eta_minutes"] == max(etas)
    assert quote["total"] == "491.00"
    assert order_action(shop, path, headers, "confirm", quote, approved=True).status_code == 200
    assert order_action(shop, path, headers, "place", quote).status_code == 200


def test_order_history_isolation_status_and_cancellation(shop):
    owner = shopper(shop)
    other = shopper(shop, "history-other@example.com")
    assert shop.get("/api/orders", headers=owner).json() == []
    add(shop, owner)
    # A preview draft must never appear in order history.
    preview(shop, owner)
    path, quote = preview(shop, owner)
    assert order_action(shop, path, owner, "confirm", quote, approved=True).status_code == 200
    placed = order_action(shop, path, owner, "place", quote).json()
    history = shop.get("/api/orders", headers=owner)
    assert history.status_code == 200
    assert [row["id"] for row in history.json()] == [placed["id"]]
    assert history.json()[0]["items"][0]["dish_id"] == "D0001"
    assert history.json()[0]["created_at"]
    assert shop.get("/api/orders", headers=other).json() == []
    assert shop.get("/api/orders/not-a-uuid", headers=owner).status_code == 422
    with app.state.db_engine.begin() as connection:
        connection.execute(text(
            "UPDATE orders SET created_at = now() - interval '1 hour', "
            "confirmed_at = now() - interval '2 minutes' WHERE id = :id"
        ), {"id": placed["id"]})
    assert shop.get("/api/orders", headers=owner).json()[0]["status"] == "preparing"
    cancelled = shop.post(path + "/cancel", headers=owner)
    assert cancelled.status_code == 200 and cancelled.json()["status"] == "cancelled"
    assert shop.get("/api/orders", headers=owner).json()[0]["status"] == "cancelled"
    assert shop.post(path + "/cancel", headers=other).status_code == 404


def test_simulator_and_concurrent_placement(shop):
    headers = shopper(shop)
    with ThreadPoolExecutor(max_workers=2) as workers:
        adds = list(workers.map(lambda _: add(shop, headers).status_code, range(2)))
    assert adds == [200, 200]
    assert shop.get("/api/cart", headers=headers).json()["items"][0]["quantity"] == 2
    drafts = [preview(shop, headers), preview(shop, headers)]
    for path, quote in drafts:
        assert order_action(shop, path, headers, "confirm", quote, approved=True).status_code == 200

    def place(draft):
        path, quote = draft
        return order_action(shop, path, headers, "place", quote)

    with ThreadPoolExecutor(max_workers=2) as workers:
        results = list(workers.map(place, drafts))
    assert sorted(response.status_code for response in results) == [200, 409]
    order = next(response.json() for response in results if response.status_code == 200)
    path = "/api/orders/" + order["id"]
    with app.state.db_engine.begin() as connection:
        assert connection.scalar(text("SELECT count(*) FROM orders WHERE confirmed_at IS NOT NULL")) == 1
    for elapsed, expected in ((2, "preparing"), (10, "out_for_delivery"), (order["eta_minutes"], "delivered")):
        with app.state.db_engine.begin() as connection:
            connection.execute(text(
                "UPDATE orders SET created_at = now() - interval '1 hour', "
                "confirmed_at = now() - make_interval(mins => :elapsed) WHERE id = :id"
            ), {"elapsed": elapsed, "id": order["id"]})
        assert shop.get(path, headers=headers).json()["status"] == expected
        if expected == "out_for_delivery":
            assert error_code(shop.post(path + "/cancel", headers=headers), 409) == "order_not_cancellable"
