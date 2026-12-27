from datetime import datetime, timedelta
from decimal import Decimal
from hashlib import sha256
from hmac import compare_digest
from secrets import token_urlsafe
from typing import Literal
from uuid import UUID

from sqlalchemy.orm import Session

from app.guardrails.commerce import CommerceError, check_budget, check_item, has_allergen, matches_diet
from app.models import Cart, CartItem, Dish, Order, OrderItem, Restaurant, UserProfile
from app.models.commerce import HIGH_TOTAL
from app.repositories import commerce as repo
from app.schemas.commerce import (
    CartRead, DishDetail, DishRead, Line, MenuFilters, MenuRead, OrderRead, PreviewRead, RestaurantFilters,
    RestaurantRead,
)
from app.services.delivery import delivery_location, estimate_delivery, simulated_status, travel_minutes

Catalog = dict[str, tuple[Dish, Restaurant]]


def require_profile(session: Session, user_id: UUID, *, lock: bool = False) -> UserProfile:
    profile = repo.get_profile(session, user_id, lock=lock)
    if profile is None:
        raise CommerceError(404, "profile_not_found", "Profile not found.")
    return profile


def search_restaurants(session: Session, user_id: UUID, filters: RestaurantFilters) -> list[RestaurantRead]:
    profile = require_profile(session, user_id)
    rows = repo.search_restaurants(session, filters)
    if filters.max_eta_minutes is not None:
        destination, _ = delivery_location(session, profile)
        if destination is None:
            raise CommerceError(422, "delivery_location_required", "Set your city or delivery coordinates to filter by ETA.")
        matched = []
        for restaurant in rows:
            if not restaurant.is_open or not in_delivery_city(restaurant, profile):
                continue
            travel = travel_minutes(restaurant, destination)
            if any(eligible(dish, profile) and dish.prep_minutes + travel <= filters.max_eta_minutes
                   for dish in restaurant.dishes):
                matched.append(restaurant)
        rows = matched[filters.offset:filters.offset + filters.limit]
    return [RestaurantRead.model_validate(row) for row in rows]


def in_delivery_city(restaurant: Restaurant, profile: UserProfile) -> bool:
    return not profile.city or restaurant.city.casefold() == profile.city.casefold()


def eligible(dish: Dish, profile: UserProfile) -> bool:
    return (
        matches_diet(dish, profile.diet)
        and not has_allergen(dish, profile.allergens)
        and (profile.budget is None or dish.price <= profile.budget)
    )


def get_menu(session: Session, user_id: UUID, restaurant_id: str, filters: MenuFilters) -> MenuRead:
    profile = require_profile(session, user_id)
    restaurant = session.get(Restaurant, restaurant_id)
    if restaurant is None:
        raise CommerceError(404, "restaurant_not_found", "Restaurant not found.")
    if filters.min_spice > filters.max_spice:
        raise CommerceError(422, "invalid_spice_range", "Minimum spice cannot exceed maximum spice.")
    destination, basis = delivery_location(session, profile) if in_delivery_city(restaurant, profile) else (None, None)
    travel = travel_minutes(restaurant, destination) if destination is not None and restaurant.is_open else None
    dishes = []
    for dish in repo.menu_dishes(session, restaurant_id):
        if (
            not eligible(dish, profile)
            or not matches_diet(dish, filters.diet)
            or has_allergen(dish, filters.exclude_allergens)
            or not filters.min_spice <= dish.spice_level <= filters.max_spice
            or (filters.max_price is not None and dish.price > filters.max_price)
            or (filters.q is not None and filters.q.casefold() not in dish.name.casefold())
        ):
            continue
        eta = dish.prep_minutes + travel if travel is not None else None
        if filters.max_eta_minutes is not None and (eta is None or eta > filters.max_eta_minutes):
            continue
        dishes.append(DishRead.model_validate(dish).model_copy(update={"eta_minutes": eta}))
    return MenuRead(restaurant=restaurant, dishes=dishes, eta_basis=basis if travel is not None else None)


def get_dish(session: Session, user_id: UUID, dish_id: str) -> DishDetail:
    require_profile(session, user_id)
    dish = repo.get_dish(session, dish_id)
    if dish is None:
        raise CommerceError(404, "dish_not_found", "Dish not found.")
    return DishDetail(
        **DishRead.model_validate(dish).model_dump(),
        restaurant_id=dish.restaurant_id,
        restaurant_name=dish.restaurant.name,
    )


def require_cart(session: Session, user_id: UUID, *, create: bool = False, write: bool = False) -> Cart:
    cart = repo.get_cart(session, user_id, create=create, write=write)
    if cart is None:
        raise CommerceError(404, "cart_not_found", "Cart not found.")
    return cart


def cart_summary(cart: Cart, catalog: Catalog) -> CartRead:
    lines = [
        Line(dish_id=item.dish_id, quantity=item.quantity, unit_price=catalog[item.dish_id][0].price)
        for item in sorted(cart.items, key=lambda row: row.dish_id)
    ]
    return CartRead(
        id=cart.id, version=cart.version, items=lines,
        total=sum((line.unit_price * line.quantity for line in lines), Decimal("0.00")),
    )


def check_delivery_city(catalog: Catalog, profile: UserProfile) -> None:
    cities = {restaurant.city.casefold() for _, restaurant in catalog.values()}
    if len(cities) > 1 or any(not in_delivery_city(restaurant, profile) for _, restaurant in catalog.values()):
        raise CommerceError(422, "delivery_city_mismatch", "Cart items must be from the same delivery city.")


def view_cart(session: Session, user_id: UUID, *, create: bool = False) -> CartRead:
    with session.begin():
        if create:
            require_profile(session, user_id)
        cart = require_cart(session, user_id, create=create, write=create)
        return cart_summary(cart, repo.load_catalog(session, {item.dish_id for item in cart.items}, lock=False))


def change_cart(
    session: Session, user_id: UUID, dish_id: str,
    operation: Literal["add", "set", "remove"], quantity: int | None = None,
) -> CartRead:
    if operation != "remove" and (type(quantity) is not int or not 1 <= quantity <= 100):
        raise CommerceError(422, "invalid_quantity", "Quantity must be an integer from 1 to 100.")
    with session.begin():
        profile = require_profile(session, user_id, lock=True)
        cart = require_cart(session, user_id, create=operation == "add", write=True)
        items = {item.dish_id: item for item in cart.items}
        item = items.get(dish_id)
        if item is None and operation != "add":
            raise CommerceError(404, "cart_item_not_found", "Cart item not found.")
        catalog = repo.load_catalog(session, set(items) | {dish_id}, lock=True)
        if dish_id not in catalog:
            raise CommerceError(404, "dish_not_found", "Dish not found.")

        if operation == "remove":
            cart.items.remove(item)
        else:
            previous = item.quantity if item else 0
            target = previous + quantity if operation == "add" else quantity
            if target == previous:
                return cart_summary(cart, catalog)
            if target > previous:
                check_item(*catalog[dish_id], profile, target)
                check_delivery_city(catalog, profile)
            if item:
                item.quantity = target
            else:
                cart.items.append(CartItem(dish_id=dish_id, quantity=target))
            if target > previous:
                check_budget(cart_summary(cart, catalog).total, profile.budget)
        cart.version += 1
        return cart_summary(cart, catalog)


def checkout_cart(session: Session, cart: Cart, profile: UserProfile) -> tuple[CartRead, Catalog]:
    catalog = repo.load_catalog(session, {item.dish_id for item in cart.items}, lock=True)
    if not catalog:
        raise CommerceError(409, "empty_cart", "Add at least one item before checkout.")
    check_delivery_city(catalog, profile)
    for item in cart.items:
        check_item(*catalog[item.dish_id], profile, item.quantity)
    summary = cart_summary(cart, catalog)
    check_budget(summary.total, profile.budget)
    return summary, catalog


def order_summary(order: Order) -> OrderRead:
    delivery_at = None
    if order.confirmed_at is not None and order.eta_minutes is not None and order.status != "cancelled":
        delivery_at = order.confirmed_at + timedelta(minutes=order.eta_minutes)
    return OrderRead(
        id=order.id, status=order.status, cart_version=order.cart_version,
        total=order.total, eta_minutes=order.eta_minutes, estimated_delivery_at=delivery_at,
        confirmed_at=order.confirmed_at, created_at=order.created_at,
        items=[
            Line(dish_id=item.dish_id, quantity=item.quantity, unit_price=item.unit_price)
            for item in sorted(order.items, key=lambda row: row.dish_id)
        ],
    )


def token_digest(token: str) -> str:
    return sha256(token.encode()).hexdigest()


def preview_order(session: Session, user_id: UUID) -> PreviewRead:
    with session.begin():
        profile = require_profile(session, user_id, lock=True)
        cart = require_cart(session, user_id, write=True)
        summary, catalog = checkout_cart(session, cart, profile)
        destination, basis = delivery_location(session, profile)
        if destination is None:
            raise CommerceError(422, "delivery_location_required", "Set a supported city or delivery coordinates before checkout.")
        prep, eta = estimate_delivery(destination, catalog)
        token = token_urlsafe(32)
        order = Order(
            user_id=user_id, cart_id=cart.id, cart_version=cart.version, total=summary.total,
            confirmation_digest=token_digest(token),
            confirmation_expires_at=repo.database_now(session) + timedelta(minutes=5),
            prep_minutes=prep, eta_minutes=eta,
            items=[OrderItem(**line.model_dump()) for line in summary.items],
        )
        session.add(order)
        session.flush()
        return PreviewRead(
            **order_summary(order).model_dump(), confirmation_token=token,
            confirmation_expires_at=order.confirmation_expires_at,
            high_total_approval_required=order.total > HIGH_TOTAL, eta_basis=basis,
        )


def require_order(session: Session, user_id: UUID, order_id: UUID) -> Order:
    order = repo.get_order(session, user_id, order_id)
    if order is None:
        raise CommerceError(404, "order_not_found", "Order not found.")
    return order


def pending_order(
    session: Session, user_id: UUID, order_id: UUID, cart: Cart, token: str,
) -> tuple[Order, datetime]:
    order = require_order(session, user_id, order_id)
    if not compare_digest(order.confirmation_digest, token_digest(token)):
        raise CommerceError(403, "invalid_confirmation", "The confirmation token does not match this order.")
    if order.confirmed_at is not None:
        raise CommerceError(409, "confirmation_used", "This order has already been placed.")
    now = repo.database_now(session)
    if order.confirmation_expires_at <= now:
        raise CommerceError(409, "confirmation_expired", "The order preview has expired.")
    if order.cart_id != cart.id or order.cart_version != cart.version:
        raise CommerceError(409, "stale_cart", "The cart changed. Preview it again.")
    return order, now


def approve_order(
    session: Session, user_id: UUID, order_id: UUID, token: str, *, approved: bool, high_total: bool = False,
) -> OrderRead:
    if approved is not True:
        raise CommerceError(422, "explicit_approval_required", "Explicitly approve this order to continue.")
    with session.begin():
        cart = require_cart(session, user_id, write=True)
        order, now = pending_order(session, user_id, order_id, cart, token)
        if high_total:
            if order.total <= HIGH_TOTAL or order.approved_at is None:
                raise CommerceError(409, "extra_approval_unavailable", "Confirm an order above ₹2,000 first.")
            if order.high_total_approved_at is None:
                order.high_total_approved_at = now
        elif order.approved_at is None:
            order.approved_at = now
        return order_summary(order)


def place_order(session: Session, user_id: UUID, order_id: UUID, token: str) -> OrderRead:
    with session.begin():
        profile = require_profile(session, user_id, lock=True)
        cart = require_cart(session, user_id, write=True)
        order, _ = pending_order(session, user_id, order_id, cart, token)
        if order.approved_at is None:
            raise CommerceError(409, "approval_required", "Confirm this order before placing it.")
        if order.total > HIGH_TOTAL and order.high_total_approved_at is None:
            raise CommerceError(409, "extra_approval_required", "Approve the total above ₹2,000 separately.")
        summary, catalog = checkout_cart(session, cart, profile)
        if summary.items != order_summary(order).items or summary.total != order.total:
            raise CommerceError(409, "quote_changed", "The order price changed. Preview it again.")
        destination, _ = delivery_location(session, profile)
        if destination is None:
            raise CommerceError(422, "delivery_location_required", "Set a supported city or delivery coordinates before checkout.")
        prep, eta = estimate_delivery(destination, catalog)
        if (prep, eta) != (order.prep_minutes, order.eta_minutes):
            raise CommerceError(409, "quote_changed", "The delivery estimate changed. Preview the order again.")
        if Order.claim_confirmation(session.connection(), user_id=user_id, digest=token_digest(token)) != order.id:
            raise CommerceError(409, "confirmation_unavailable", "This confirmation is no longer available.")
        session.refresh(order)
        cart.items.clear()
        cart.version += 1
        return order_summary(order)


def list_orders(session: Session, user_id: UUID, limit: int = 50, offset: int = 0) -> list[OrderRead]:
    with session.begin():
        now = repo.database_now(session)
        orders = repo.list_orders(session, user_id, limit=limit, offset=offset)
        for order in orders:
            order.status = simulated_status(order, now)
        return [order_summary(order) for order in orders]


def track_order(session: Session, user_id: UUID, order_id: UUID) -> OrderRead:
    with session.begin():
        order = require_order(session, user_id, order_id)
        order.status = simulated_status(order, repo.database_now(session))
        return order_summary(order)


def cancel_order(session: Session, user_id: UUID, order_id: UUID) -> OrderRead:
    with session.begin():
        order = require_order(session, user_id, order_id)
        status = simulated_status(order, repo.database_now(session))
        if status not in {"confirmed", "preparing", "cancelled"}:
            raise CommerceError(409, "order_not_cancellable", "Only orders awaiting dispatch can be cancelled.")
        order.status = "cancelled"
        return order_summary(order)
