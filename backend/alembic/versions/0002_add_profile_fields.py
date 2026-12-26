"""Add profile fields and normalize account emails."""

import sqlalchemy as sa
from alembic import op

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("UPDATE users SET email = lower(btrim(email)) WHERE email <> lower(btrim(email))")
    op.create_check_constraint("ck_users_normalized_email", "users", "email = lower(btrim(email))")
    op.add_column("user_profiles", sa.Column("name", sa.String(120)))
    op.add_column("user_profiles", sa.Column("delivery_address", sa.String(500)))
    op.add_column("user_profiles", sa.Column("latitude", sa.Numeric(8, 6)))
    op.add_column("user_profiles", sa.Column("longitude", sa.Numeric(9, 6)))
    op.alter_column("user_profiles", "city", existing_type=sa.String(), nullable=True)
    op.alter_column("user_profiles", "diet", existing_type=sa.String(), nullable=True)
    op.execute("UPDATE user_profiles SET diet = 'eggetarian' WHERE lower(btrim(diet)) = 'egg'")
    op.execute(
        "UPDATE user_profiles SET diet = lower(btrim(diet)) "
        "WHERE lower(btrim(diet)) IN ('veg', 'nonveg', 'jain', 'eggetarian')"
    )
    op.execute("UPDATE user_profiles SET diet = NULL WHERE btrim(diet) = ''")
    op.execute(
        "INSERT INTO user_profiles (user_id) SELECT id FROM users "
        "ON CONFLICT (user_id) DO NOTHING"
    )
    op.create_check_constraint(
        "ck_user_profiles_diet", "user_profiles", "diet IN ('veg', 'nonveg', 'jain', 'eggetarian')"
    )
    op.create_check_constraint(
        "ck_user_profiles_coordinates",
        "user_profiles",
        "(latitude IS NULL AND longitude IS NULL) OR "
        "(latitude IS NOT NULL AND longitude IS NOT NULL AND "
        "latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180)",
    )


def downgrade() -> None:
    op.drop_constraint("ck_user_profiles_coordinates", "user_profiles", type_="check")
    op.drop_constraint("ck_user_profiles_diet", "user_profiles", type_="check")
    op.execute("UPDATE user_profiles SET city = '' WHERE city IS NULL")
    op.execute("UPDATE user_profiles SET diet = '' WHERE diet IS NULL")
    op.alter_column("user_profiles", "diet", existing_type=sa.String(), nullable=False)
    op.alter_column("user_profiles", "city", existing_type=sa.String(), nullable=False)
    for column in ("longitude", "latitude", "delivery_address", "name"):
        op.drop_column("user_profiles", column)
    op.drop_constraint("ck_users_normalized_email", "users", type_="check")
