from datetime import datetime
from decimal import Decimal
from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, StrictBool, StringConstraints

from app.schemas.identity import Allergen, Diet

DishId = Annotated[str, StringConstraints(pattern=r"^D[0-9]{4}$")]
RestaurantId = Annotated[str, StringConstraints(pattern=r"^R[0-9]{3}$")]
Quantity = Annotated[int, Field(strict=True, ge=1, le=100)]
ConfirmationToken = Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9_-]{43}$")]
SearchText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
EtaBasis = Literal["coordinates", "city_centroid"]


class RestaurantFilters(BaseModel):
    model_config = ConfigDict(extra="forbid")
    city: SearchText | None = None
    cuisine: SearchText | None = None
    q: SearchText | None = None
    open_only: bool = True
    min_rating: Decimal | None = Field(default=None, ge=0, le=5)
    max_price_band: int | None = Field(default=None, ge=1, le=4)
    max_eta_minutes: int | None = Field(default=None, ge=1, le=1440)
    limit: int = Field(default=20, ge=1, le=100)
    offset: int = Field(default=0, ge=0, le=1000)


class MenuFilters(BaseModel):
    model_config = ConfigDict(extra="forbid")
    q: SearchText | None = None
    diet: Diet | None = None
    exclude_allergens: list[Allergen] = Field(default_factory=list, max_length=50)
    max_price: Decimal | None = Field(default=None, ge=0, max_digits=10, decimal_places=2)
    max_eta_minutes: int | None = Field(default=None, ge=1, le=1440)
    min_spice: int = Field(default=0, ge=0, le=5)
    max_spice: int = Field(default=5, ge=0, le=5)


class RestaurantRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    name: str
    city: str
    cuisine: str
    rating: Decimal
    price_band: int
    is_open: bool
    open_hours: str


class DishRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    name: str
    veg_type: str
    jain_friendly: bool
    allergens: list[str]
    price: Decimal
    spice_level: int
    prep_minutes: int
    rating: Decimal
    eta_minutes: int | None = None


class DishDetail(DishRead):
    restaurant_id: str
    restaurant_name: str


class MenuRead(BaseModel):
    restaurant: RestaurantRead
    dishes: list[DishRead]
    eta_basis: EtaBasis | None


class QuantityChange(BaseModel):
    model_config = ConfigDict(extra="forbid")
    quantity: Quantity


class AddItem(QuantityChange):
    dish_id: DishId


class Line(BaseModel):
    dish_id: str
    quantity: int
    unit_price: Decimal


class CartRead(BaseModel):
    id: UUID
    version: int
    items: list[Line]
    total: Decimal


class OrderToken(BaseModel):
    model_config = ConfigDict(extra="forbid")
    confirmation_token: ConfirmationToken


class Approval(OrderToken):
    approved: StrictBool


class OrderRead(BaseModel):
    id: UUID
    status: str
    cart_version: int
    total: Decimal
    items: list[Line]
    eta_minutes: int | None
    estimated_delivery_at: datetime | None
    confirmed_at: datetime | None = None
    created_at: datetime | None = None


class PreviewRead(OrderRead):
    eta_basis: EtaBasis
    confirmation_token: str
    confirmation_expires_at: datetime
    high_total_approval_required: bool
