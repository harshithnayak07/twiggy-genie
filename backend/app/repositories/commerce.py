from datetime import datetime
from decimal import Decimal
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session, selectinload

from app.models import Cart, Dish, Order, Restaurant, UserProfile
from app.schemas.commerce import RestaurantFilters


def search_restaurants(session: Session, filters: RestaurantFilters) -> list[Restaurant]:
    query = select(Restaurant)
    for value, column in ((filters.city, Restaurant.city), (filters.cuisine, Restaurant.cuisine)):
        if value is not None:
            query = query.where(func.lower(column) == value.lower())
    if filters.q is not None:
        query = query.where(Restaurant.name.icontains(filters.q, autoescape=True))
    if filters.open_only:
        query = query.where(Restaurant.is_open)
    if filters.min_rating is not None:
        query = query.where(Restaurant.rating >= filters.min_rating)
    if filters.max_price_band is not None:
        query = query.where(Restaurant.price_band <= filters.max_price_band)
    query = query.order_by(Restaurant.rating.desc(), Restaurant.id)
    if filters.max_eta_minutes is None:
        query = query.offset(filters.offset).limit(filters.limit)
    else:
        query = query.options(selectinload(Restaurant.dishes))
    return list(session.scalars(query))


def menu_dishes(session: Session, restaurant_id: str) -> list[Dish]:
    return list(session.scalars(select(Dish).where(Dish.restaurant_id == restaurant_id).order_by(Dish.id)))


def get_dish(session: Session, dish_id: str) -> Dish | None:
    return session.get(Dish, dish_id)


def get_profile(session: Session, user_id: UUID, *, lock: bool = False) -> UserProfile | None:
    query = select(UserProfile).where(UserProfile.user_id == user_id)
    return session.scalar(query.with_for_update(read=True) if lock else query)


def get_cart(session: Session, user_id: UUID, *, create: bool = False, write: bool = False) -> Cart | None:
    query = select(Cart).where(Cart.user_id == user_id).with_for_update(read=not write)
    cart = session.scalar(query)
    if cart is not None or not create:
        return cart
    session.execute(insert(Cart).values(user_id=user_id).on_conflict_do_nothing(index_elements=[Cart.user_id]))
    return session.scalar(query)


def city_centroid(session: Session, city: str) -> tuple[Decimal, Decimal] | None:
    query = select(func.avg(Restaurant.lat), func.avg(Restaurant.lng)).where(func.lower(Restaurant.city) == city)
    latitude, longitude = session.execute(query).one()
    return (latitude, longitude) if latitude is not None and longitude is not None else None


def load_catalog(
    session: Session, ids: set[str], *, lock: bool
) -> dict[str, tuple[Dish, Restaurant]]:
    if not ids:
        return {}
    query = select(Dish, Restaurant).join(Restaurant).where(Dish.id.in_(ids)).order_by(Dish.id)
    if lock:
        query = query.with_for_update(read=True)
    return {dish.id: (dish, restaurant) for dish, restaurant in session.execute(query)}


def get_order(session: Session, user_id: UUID, order_id: UUID) -> Order | None:
    query = select(Order).where(Order.id == order_id, Order.user_id == user_id).with_for_update()
    return session.scalar(query)


def list_orders(session: Session, user_id: UUID, *, limit: int, offset: int) -> list[Order]:
    query = (
        select(Order)
        .where(Order.user_id == user_id, Order.confirmed_at.is_not(None))
        .options(selectinload(Order.items))
        .order_by(Order.created_at.desc(), Order.id.desc())
        .offset(offset)
        .limit(limit)
    )
    return list(session.scalars(query))


def database_now(session: Session) -> datetime:
    return session.execute(select(func.clock_timestamp())).scalar_one()
