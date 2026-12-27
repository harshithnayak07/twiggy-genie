from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query

from app.core.dependencies import CurrentUser, Database, prevent_caching
from app.schemas.commerce import (
    AddItem, Approval, CartRead, DishDetail, DishId, MenuFilters, MenuRead, OrderRead, OrderToken,
    PreviewRead, QuantityChange, RestaurantFilters, RestaurantId, RestaurantRead,
)
from app.services import commerce

router = APIRouter(prefix="/api", dependencies=[Depends(prevent_caching)])


@router.get("/restaurants")
def search_restaurants(
    filters: Annotated[RestaurantFilters, Query()], user_id: CurrentUser, session: Database,
) -> list[RestaurantRead]:
    return commerce.search_restaurants(session, user_id, filters)


@router.get("/restaurants/{restaurant_id}/menu")
def get_menu(
    restaurant_id: RestaurantId, filters: Annotated[MenuFilters, Query()],
    user_id: CurrentUser, session: Database,
) -> MenuRead:
    return commerce.get_menu(session, user_id, restaurant_id, filters)


@router.get("/dishes/{dish_id}")
def get_dish(dish_id: DishId, user_id: CurrentUser, session: Database) -> DishDetail:
    return commerce.get_dish(session, user_id, dish_id)


@router.post("/cart")
def create_cart(user_id: CurrentUser, session: Database) -> CartRead:
    return commerce.view_cart(session, user_id, create=True)


@router.get("/cart")
def view_cart(user_id: CurrentUser, session: Database) -> CartRead:
    return commerce.view_cart(session, user_id)


@router.post("/cart/items")
def add_item(body: AddItem, user_id: CurrentUser, session: Database) -> CartRead:
    return commerce.change_cart(session, user_id, body.dish_id, "add", body.quantity)


@router.patch("/cart/items/{dish_id}")
def update_item(dish_id: DishId, body: QuantityChange, user_id: CurrentUser, session: Database) -> CartRead:
    return commerce.change_cart(session, user_id, dish_id, "set", body.quantity)


@router.delete("/cart/items/{dish_id}")
def remove_item(dish_id: DishId, user_id: CurrentUser, session: Database) -> CartRead:
    return commerce.change_cart(session, user_id, dish_id, "remove")


@router.post("/orders/preview", status_code=201)
def preview_order(user_id: CurrentUser, session: Database) -> PreviewRead:
    return commerce.preview_order(session, user_id)


@router.post("/orders/{order_id}/confirm")
def confirm_order(order_id: UUID, body: Approval, user_id: CurrentUser, session: Database) -> OrderRead:
    return commerce.approve_order(session, user_id, order_id, body.confirmation_token, approved=body.approved)


@router.post("/orders/{order_id}/approve-high-total")
def approve_high_total(order_id: UUID, body: Approval, user_id: CurrentUser, session: Database) -> OrderRead:
    return commerce.approve_order(
        session, user_id, order_id, body.confirmation_token, approved=body.approved, high_total=True
    )


@router.post("/orders/{order_id}/place")
def place_order(order_id: UUID, body: OrderToken, user_id: CurrentUser, session: Database) -> OrderRead:
    return commerce.place_order(session, user_id, order_id, body.confirmation_token)


@router.get("/orders")
def list_orders(
    user_id: CurrentUser, session: Database,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    offset: Annotated[int, Query(ge=0, le=1000)] = 0,
) -> list[OrderRead]:
    return commerce.list_orders(session, user_id, limit=limit, offset=offset)


@router.get("/orders/{order_id}")
def track_order(order_id: UUID, user_id: CurrentUser, session: Database) -> OrderRead:
    return commerce.track_order(session, user_id, order_id)


@router.post("/orders/{order_id}/cancel")
def cancel_order(order_id: UUID, user_id: CurrentUser, session: Database) -> OrderRead:
    return commerce.cancel_order(session, user_id, order_id)
