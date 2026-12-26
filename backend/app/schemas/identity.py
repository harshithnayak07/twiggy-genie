from decimal import Decimal
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, SecretStr, StringConstraints, field_validator

Diet = Literal["veg", "nonveg", "jain", "eggetarian"]
NO_NUL = r"^[^\x00]+$"
Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120, pattern=NO_NUL)]
Address = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500, pattern=NO_NUL)]
Allergen = Annotated[
    str, StringConstraints(strip_whitespace=True, to_lower=True, min_length=1, max_length=60, pattern=NO_NUL)
]


class Login(BaseModel):
    model_config = ConfigDict(extra="forbid")

    email: EmailStr
    password: SecretStr = Field(min_length=1, max_length=128)

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: str) -> str:
        return value.lower()


class Registration(Login):
    password: SecretStr = Field(min_length=15, max_length=128)

    @field_validator("password")
    @classmethod
    def reject_blank_password(cls, value: SecretStr) -> SecretStr:
        if not value.get_secret_value().strip():
            raise ValueError("Password cannot be blank.")
        return value


class AccessToken(BaseModel):
    access_token: str
    token_type: Literal["bearer"] = "bearer"


class ProfilePatch(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: Name | None = None
    delivery_address: Address | None = None
    city: Name | None = None
    latitude: Decimal | None = Field(default=None, ge=-90, le=90, decimal_places=6)
    longitude: Decimal | None = Field(default=None, ge=-180, le=180, decimal_places=6)
    diet: Diet | None = None
    allergens: list[Allergen] = Field(default_factory=list, max_length=50)
    budget: Decimal | None = Field(default=None, ge=0, max_digits=10, decimal_places=2)

    @field_validator("allergens")
    @classmethod
    def normalize_allergens(cls, values: list[str]) -> list[str]:
        return list(dict.fromkeys(values))


class ProfileRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    name: str | None
    delivery_address: str | None
    city: str | None
    latitude: Decimal | None
    longitude: Decimal | None
    diet: Diet | None
    allergens: list[str]
    budget: Decimal | None
