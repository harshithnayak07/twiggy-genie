from datetime import datetime
from decimal import Decimal
from uuid import UUID

from sqlalchemy import (
    CheckConstraint, Connection, DateTime, ForeignKey, ForeignKeyConstraint, Index,
    Numeric, String, UniqueConstraint, func, or_, select, text, update,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base

HIGH_TOTAL = Decimal("2000.00")


class Cart(Base):
    __tablename__ = "carts"
    __table_args__ = (
        UniqueConstraint("id", "user_id", name="uq_carts_id_user_id"),
        CheckConstraint("version >= 1", name="ck_carts_version"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, server_default=func.gen_random_uuid())
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"), unique=True)
    version: Mapped[int] = mapped_column(server_default=text("1"))

    items: Mapped[list["CartItem"]] = relationship(
        back_populates="cart", cascade="all, delete-orphan", passive_deletes=True
    )


class CartItem(Base):
    __tablename__ = "cart_items"
    __table_args__ = (CheckConstraint("quantity > 0", name="ck_cart_items_quantity"),)

    cart_id: Mapped[UUID] = mapped_column(ForeignKey("carts.id", ondelete="CASCADE"), primary_key=True)
    dish_id: Mapped[str] = mapped_column(ForeignKey("dishes.id"), primary_key=True, index=True)
    quantity: Mapped[int]

    cart: Mapped[Cart] = relationship(back_populates="items")


class Order(Base):
    __tablename__ = "orders"
    __table_args__ = (
        ForeignKeyConstraint(
            ["cart_id", "user_id"], ["carts.id", "carts.user_id"], name="fk_orders_cart_owner"
        ),
        CheckConstraint("cart_version >= 1", name="ck_orders_cart_version"),
        CheckConstraint("total >= 0", name="ck_orders_total"),
        CheckConstraint(
            "(prep_minutes IS NULL AND eta_minutes IS NULL) OR "
            "(prep_minutes IS NOT NULL AND eta_minutes IS NOT NULL AND "
            "prep_minutes >= 0 AND eta_minutes > prep_minutes)",
            name="ck_orders_eta",
        ),
        CheckConstraint(
            "(approved_at IS NULL OR (approved_at >= created_at AND approved_at < confirmation_expires_at)) "
            "AND (high_total_approved_at IS NULL OR (approved_at IS NOT NULL AND total > 2000 "
            "AND high_total_approved_at >= approved_at AND high_total_approved_at < confirmation_expires_at))",
            name="ck_orders_approval_times",
        ),
        CheckConstraint("length(confirmation_digest) = 64", name="ck_orders_confirmation_digest"),
        CheckConstraint("confirmation_expires_at > created_at", name="ck_orders_confirmation_expiry"),
        CheckConstraint(
            "confirmed_at >= created_at AND confirmed_at < confirmation_expires_at",
            name="ck_orders_confirmed_at",
        ),
        CheckConstraint(
            "(status = 'pending_confirmation' AND confirmed_at IS NULL) OR "
            "(status IN ('confirmed', 'preparing', 'out_for_delivery', 'delivered', 'cancelled') "
            "AND confirmed_at IS NOT NULL)",
            name="ck_orders_confirmation_status",
        ),
        Index("ix_orders_user_created_at", "user_id", "created_at"),
        Index(
            "uq_orders_confirmed_cart_version",
            "cart_id",
            "cart_version",
            unique=True,
            postgresql_where=text("confirmed_at IS NOT NULL"),
        ),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, server_default=func.gen_random_uuid())
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"))
    cart_id: Mapped[UUID] = mapped_column(index=True)
    cart_version: Mapped[int]
    total: Mapped[Decimal] = mapped_column(Numeric(10, 2))
    status: Mapped[str] = mapped_column(server_default=text("'pending_confirmation'"))
    confirmation_digest: Mapped[str] = mapped_column(String(64), unique=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    confirmation_expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    confirmed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    approved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    high_total_approved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    prep_minutes: Mapped[int | None]
    eta_minutes: Mapped[int | None]

    items: Mapped[list["OrderItem"]] = relationship(
        back_populates="order", cascade="all, delete-orphan", passive_deletes=True
    )

    @classmethod
    def claim_confirmation(cls, connection: Connection, *, user_id: UUID, digest: str) -> UUID | None:
        now = func.statement_timestamp()
        current_cart = (
            select(Cart.id)
            .where(Cart.id == cls.cart_id, Cart.version == cls.cart_version)
            .with_for_update()
            .exists()
        )
        claim = (
            update(cls)
            .where(
                cls.user_id == user_id,
                cls.confirmation_digest == digest,
                cls.confirmed_at.is_(None),
                cls.confirmation_expires_at > now,
                cls.approved_at.is_not(None),
                or_(cls.total <= HIGH_TOTAL, cls.high_total_approved_at.is_not(None)),
                current_cart,
            )
            .values(confirmed_at=now, status="confirmed")
            .returning(cls.id)
        )
        return connection.scalar(claim)


class OrderItem(Base):
    __tablename__ = "order_items"
    __table_args__ = (
        CheckConstraint("quantity > 0", name="ck_order_items_quantity"),
        CheckConstraint("unit_price >= 0", name="ck_order_items_unit_price"),
    )

    order_id: Mapped[UUID] = mapped_column(ForeignKey("orders.id", ondelete="CASCADE"), primary_key=True)
    dish_id: Mapped[str] = mapped_column(ForeignKey("dishes.id"), primary_key=True, index=True)
    quantity: Mapped[int]
    unit_price: Mapped[Decimal] = mapped_column(Numeric(10, 2))

    order: Mapped[Order] = relationship(back_populates="items")
