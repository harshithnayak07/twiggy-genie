from datetime import datetime, timedelta
from decimal import Decimal
from math import asin, ceil, cos, radians, sin, sqrt

from sqlalchemy.orm import Session

from app.models import Dish, Order, Restaurant, UserProfile
from app.repositories.commerce import city_centroid
from app.schemas.commerce import EtaBasis

Destination = tuple[Decimal, Decimal]


def travel_minutes(origin: Restaurant, destination: Destination) -> int:
    start_lat, start_lng, end_lat, end_lng = map(radians, (origin.lat, origin.lng, *destination))
    arc = sin((end_lat - start_lat) / 2) ** 2
    arc += cos(start_lat) * cos(end_lat) * sin((end_lng - start_lng) / 2) ** 2
    distance_km = 6371 * 2 * asin(sqrt(min(1, arc)))
    return max(1, ceil(distance_km * 60 / 25))


def delivery_location(session: Session, profile: UserProfile) -> tuple[Destination | None, EtaBasis | None]:
    if profile.latitude is not None and profile.longitude is not None:
        return (profile.latitude, profile.longitude), "coordinates"
    location = city_centroid(session, profile.city.casefold()) if profile.city else None
    return (location, "city_centroid") if location is not None else (None, None)


def estimate_delivery(destination: Destination, catalog: dict[str, tuple[Dish, Restaurant]]) -> tuple[int, int]:
    restaurants = {restaurant.id: restaurant for _, restaurant in catalog.values()}
    travel = {key: travel_minutes(restaurant, destination) for key, restaurant in restaurants.items()}
    return (
        max(dish.prep_minutes for dish, _ in catalog.values()),
        max(dish.prep_minutes + travel[restaurant.id] for dish, restaurant in catalog.values()),
    )


def simulated_status(order: Order, now: datetime) -> str:
    if order.confirmed_at is None or order.eta_minutes is None or order.status in {"cancelled", "delivered"}:
        return order.status
    elapsed = now - order.confirmed_at
    if elapsed >= timedelta(minutes=order.eta_minutes):
        return "delivered"
    if elapsed >= timedelta(minutes=max(1, order.prep_minutes or 0)):
        return "out_for_delivery"
    if order.status == "confirmed" and elapsed >= timedelta(minutes=1):
        return "preparing"
    return order.status
