from decimal import Decimal

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.identity import Allergen, Diet, Name


class EvalProfile(BaseModel):
    model_config = ConfigDict(extra="forbid")

    diet: Diet
    allergens: list[Allergen] = Field(default_factory=list, max_length=50)
    city: Name
    budget: Decimal | None = Field(default=None, ge=0, max_digits=10, decimal_places=2)


class EvalToken(BaseModel):
    token: str
