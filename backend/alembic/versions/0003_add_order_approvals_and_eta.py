"""Store checkout approvals and delivery estimates."""

import sqlalchemy as sa
from alembic import op

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None


def upgrade() -> None:
    for column in ("approved_at", "high_total_approved_at"):
        op.add_column("orders", sa.Column(column, sa.DateTime(timezone=True)))
    for column in ("prep_minutes", "eta_minutes"):
        op.add_column("orders", sa.Column(column, sa.Integer()))
    op.create_check_constraint(
        "ck_orders_eta", "orders",
        "(prep_minutes IS NULL AND eta_minutes IS NULL) OR "
        "(prep_minutes IS NOT NULL AND eta_minutes IS NOT NULL AND "
        "prep_minutes >= 0 AND eta_minutes > prep_minutes)",
    )
    op.create_check_constraint(
        "ck_orders_approval_times", "orders",
        "(approved_at IS NULL OR (approved_at >= created_at AND approved_at < confirmation_expires_at)) "
        "AND (high_total_approved_at IS NULL OR (approved_at IS NOT NULL AND total > 2000 "
        "AND high_total_approved_at >= approved_at AND high_total_approved_at < confirmation_expires_at))",
    )


def downgrade() -> None:
    op.drop_constraint("ck_orders_approval_times", "orders", type_="check")
    op.drop_constraint("ck_orders_eta", "orders", type_="check")
    for column in ("eta_minutes", "prep_minutes", "high_total_approved_at", "approved_at"):
        op.drop_column("orders", column)
