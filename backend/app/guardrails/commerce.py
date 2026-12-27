from decimal import Decimal

from app.models import Dish, Restaurant, UserProfile

class CommerceError(Exception):
    def __init__(self, status: int, code: str, message: str) -> None:
        super().__init__(message)
        self.status = status
        self.code = code


def matches_diet(dish: Dish, diet: str | None) -> bool:
    if diet == "jain":
        return dish.veg_type == "veg" and dish.jain_friendly
    if diet == "veg":
        return dish.veg_type == "veg"
    if diet == "eggetarian":
        return dish.veg_type in {"veg", "egg"}
    return diet in {None, "nonveg"}


def has_allergen(dish: Dish, allergens: list[str]) -> bool:
    return bool(
        {value.strip().casefold() for value in dish.allergens}
        & {value.strip().casefold() for value in allergens}
    )


def check_item(dish: Dish, restaurant: Restaurant, profile: UserProfile, quantity: int) -> None:
    if type(quantity) is not int or not 1 <= quantity <= 100:
        raise CommerceError(422, "invalid_quantity", "Quantity must be an integer from 1 to 100.")
    if not restaurant.is_open:
        raise CommerceError(409, "restaurant_closed", "The restaurant is closed.")
    if not matches_diet(dish, profile.diet):
        raise CommerceError(422, "diet_restricted", "The dish does not match your diet.")
    if has_allergen(dish, profile.allergens):
        raise CommerceError(422, "allergen_restricted", "The dish contains an allergen in your profile.")


def check_budget(total: Decimal, budget: Decimal | None) -> None:
    if budget is not None and total > budget:
        raise CommerceError(422, "budget_exceeded", "The cart total exceeds your profile budget.")
    if total > Decimal("99999999.99"):
        raise CommerceError(422, "total_out_of_range", "The cart total is too large.")
