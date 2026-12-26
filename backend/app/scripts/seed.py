import json
from decimal import Decimal
from pathlib import Path

from sqlalchemy import Connection
from sqlalchemy.dialects.postgresql import insert

from app.core.config import PROJECT_ROOT
from app.core.db import create_database_engine
from app.models import Dish, Restaurant

DATASET_DIR = PROJECT_ROOT / "twiggy_genie_data"


def seed_catalog(connection: Connection, dataset_dir: Path = DATASET_DIR) -> tuple[int, int]:
    restaurants = json.loads(
        (dataset_dir / "restaurants.json").read_text(encoding="utf-8"), parse_float=Decimal
    )
    dishes = json.loads(
        (dataset_dir / "dishes.json").read_text(encoding="utf-8"), parse_float=Decimal
    )

    for model, rows in ((Restaurant, restaurants), (Dish, dishes)):
        table = model.__table__
        statement = insert(table)
        upsert = statement.on_conflict_do_update(
            index_elements=[table.c.id],
            set_={
                column.name: statement.excluded[column.name]
                for column in table.c
                if not column.primary_key
            },
        )
        connection.execute(upsert, rows)

    return len(restaurants), len(dishes)


def main() -> None:
    engine = create_database_engine()
    try:
        with engine.begin() as connection:
            restaurants, dishes = seed_catalog(connection)
    finally:
        engine.dispose()

    print(f"Seeded {restaurants} restaurants and {dishes} dishes.")


if __name__ == "__main__":
    main()
