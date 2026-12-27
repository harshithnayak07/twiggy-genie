from collections.abc import Callable
from dataclasses import dataclass
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, model_validator
from sqlalchemy.orm import Session

from app.schemas.commerce import (
    CartRead, DishId, MenuFilters, MenuRead, OrderRead, OrderToken, PreviewRead,
    Quantity, RestaurantFilters, RestaurantId, RestaurantRead,
)
from app.services import commerce


class EmptyInput(BaseModel):
    model_config = ConfigDict(extra="forbid")


class MenuInput(MenuFilters):
    restaurant_id: RestaurantId


class CartChange(EmptyInput):
    dish_id: DishId
    operation: Literal["add", "set", "remove"] = "add"
    quantity: Quantity | None = None

    @model_validator(mode="after")
    def check_quantity(self) -> "CartChange":
        if self.quantity is None and "quantity" in self.model_fields_set:
            raise ValueError("Omit quantity or supply a positive integer.")
        if self.operation == "set" and self.quantity is None:
            raise ValueError("Set requires a quantity.")
        if self.operation == "remove" and self.quantity is not None:
            raise ValueError("Remove does not accept a quantity.")
        return self


class OrderInput(EmptyInput):
    order_id: UUID


class PlaceInput(OrderToken):
    order_id: UUID


class SearchResult(BaseModel):
    restaurants: list[RestaurantRead]


def search_restaurants(session: Session, user_id: UUID, params: RestaurantFilters) -> SearchResult:
    return SearchResult(restaurants=commerce.search_restaurants(session, user_id, params))


def get_menu(session: Session, user_id: UUID, params: MenuInput) -> MenuRead:
    filters = MenuFilters.model_validate(params.model_dump(exclude={"restaurant_id"}))
    return commerce.get_menu(session, user_id, params.restaurant_id, filters)


def add_to_cart(session: Session, user_id: UUID, params: CartChange) -> CartRead:
    quantity = (params.quantity or 1) if params.operation == "add" else params.quantity
    return commerce.change_cart(session, user_id, params.dish_id, params.operation, quantity)


def view_cart(session: Session, user_id: UUID, _params: EmptyInput) -> CartRead:
    return commerce.view_cart(session, user_id, create=True)


def preview_order(session: Session, user_id: UUID, _params: EmptyInput) -> PreviewRead:
    return commerce.preview_order(session, user_id)


def place_order(session: Session, user_id: UUID, params: PlaceInput) -> OrderRead:
    return commerce.place_order(session, user_id, params.order_id, params.confirmation_token)


def track_order(session: Session, user_id: UUID, params: OrderInput) -> OrderRead:
    return commerce.track_order(session, user_id, params.order_id)


def cancel_order(session: Session, user_id: UUID, params: OrderInput) -> OrderRead:
    return commerce.cancel_order(session, user_id, params.order_id)


@dataclass(frozen=True)
class ToolSpec:
    inputs: type[BaseModel]
    output: type[BaseModel]
    handler: Callable[..., BaseModel]
    description: str


TOOLS = {
    "search_restaurants": ToolSpec(
        RestaurantFilters, SearchResult, search_restaurants,
        "Search by city, cuisine, name, open status, rating, price band or maximum ETA. Supports pagination.",
    ),
    "get_menu": ToolSpec(
        MenuInput, MenuRead, get_menu,
        "Get an official restaurant's menu. The user's restrictions apply. Filter by dish name, diet, "
        "excluded allergens, price, spice or ETA.",
    ),
    "add_to_cart": ToolSpec(
        CartChange, CartRead, add_to_cart,
        "Change an item in your cart. Add increments quantity and defaults to one. "
        "Set requires a quantity and replaces the current quantity. Omit quantity for remove.",
    ),
    "view_cart": ToolSpec(
        EmptyInput, CartRead, view_cart, "View your cart and total. Creates an empty cart on first use.",
    ),
    "preview_order": ToolSpec(
        EmptyInput, PreviewRead, preview_order,
        "Quote your current cart and return an expiring token. Show the quote to the user for explicit approval.",
    ),
    "place_order": ToolSpec(
        PlaceInput, OrderRead, place_order,
        "Place a quoted order after the user has approved it via POST /api/orders/{order_id}/confirm. "
        "Totals above ₹2,000 require separate approval via POST /api/orders/{order_id}/approve-high-total. "
        "The preview token alone cannot approve an order.",
    ),
    "track_order": ToolSpec(OrderInput, OrderRead, track_order, "Track one of your orders by its order ID."),
    "cancel_order": ToolSpec(
        OrderInput, OrderRead, cancel_order, "Cancel one of your orders before dispatch.",
    ),
}
