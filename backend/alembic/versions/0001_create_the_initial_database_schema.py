"""Create the initial database schema"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = '0001'
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        'restaurants',
        sa.Column('id', sa.String(length=4), nullable=False),
        sa.Column('name', sa.String(), nullable=False),
        sa.Column('city', sa.String(), nullable=False),
        sa.Column('cuisine', sa.String(), nullable=False),
        sa.Column('description', sa.Text(), nullable=False),
        sa.Column('lat', sa.Numeric(precision=8, scale=5), nullable=False),
        sa.Column('lng', sa.Numeric(precision=8, scale=5), nullable=False),
        sa.Column('rating', sa.Numeric(precision=2, scale=1), nullable=False),
        sa.Column('open_hours', sa.String(), nullable=False),
        sa.Column('is_open', sa.Boolean(), nullable=False),
        sa.Column('price_band', sa.Integer(), nullable=False),
        sa.CheckConstraint('lat BETWEEN -90 AND 90', name='ck_restaurants_lat'),
        sa.CheckConstraint('lng BETWEEN -180 AND 180', name='ck_restaurants_lng'),
        sa.CheckConstraint('price_band BETWEEN 1 AND 4', name='ck_restaurants_price_band'),
        sa.CheckConstraint('rating BETWEEN 0 AND 5', name='ck_restaurants_rating'),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index(op.f('ix_restaurants_city'), 'restaurants', ['city'], unique=False)
    op.create_table(
        'users',
        sa.Column('id', sa.Uuid(), server_default=sa.text('gen_random_uuid()'), nullable=False),
        sa.Column('email', sa.String(length=320), nullable=False),
        sa.Column('password_hash', sa.Text(), nullable=False),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('email'),
    )
    op.create_table(
        'carts',
        sa.Column('id', sa.Uuid(), server_default=sa.text('gen_random_uuid()'), nullable=False),
        sa.Column('user_id', sa.Uuid(), nullable=False),
        sa.Column('version', sa.Integer(), server_default=sa.text('1'), nullable=False),
        sa.CheckConstraint('version >= 1', name='ck_carts_version'),
        sa.ForeignKeyConstraint(['user_id'], ['users.id']),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('id', 'user_id', name='uq_carts_id_user_id'),
        sa.UniqueConstraint('user_id'),
    )
    op.create_table(
        'chat_sessions',
        sa.Column('id', sa.Uuid(), server_default=sa.text('gen_random_uuid()'), nullable=False),
        sa.Column('user_id', sa.Uuid(), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index('ix_chat_sessions_user_created_at', 'chat_sessions', ['user_id', 'created_at'], unique=False)
    op.create_table(
        'dishes',
        sa.Column('id', sa.String(length=5), nullable=False),
        sa.Column('restaurant_id', sa.String(length=4), nullable=False),
        sa.Column('name', sa.String(), nullable=False),
        sa.Column('veg_type', sa.String(), nullable=False),
        sa.Column('jain_friendly', sa.Boolean(), nullable=False),
        sa.Column('spice_level', sa.Integer(), nullable=False),
        sa.Column('allergens', postgresql.ARRAY(sa.Text()), nullable=False),
        sa.Column('price', sa.Numeric(precision=10, scale=2), nullable=False),
        sa.Column('prep_minutes', sa.Integer(), nullable=False),
        sa.Column('rating', sa.Numeric(precision=2, scale=1), nullable=False),
        sa.CheckConstraint("veg_type IN ('veg', 'egg', 'nonveg')", name='ck_dishes_veg_type'),
        sa.CheckConstraint('prep_minutes >= 0', name='ck_dishes_prep_minutes'),
        sa.CheckConstraint('price >= 0', name='ck_dishes_price'),
        sa.CheckConstraint('rating BETWEEN 0 AND 5', name='ck_dishes_rating'),
        sa.CheckConstraint('spice_level BETWEEN 0 AND 5', name='ck_dishes_spice_level'),
        sa.ForeignKeyConstraint(['restaurant_id'], ['restaurants.id']),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index(op.f('ix_dishes_restaurant_id'), 'dishes', ['restaurant_id'], unique=False)
    op.create_table(
        'user_profiles',
        sa.Column('user_id', sa.Uuid(), nullable=False),
        sa.Column('diet', sa.String(), nullable=False),
        sa.Column('allergens', postgresql.ARRAY(sa.Text()), server_default=sa.text("'{}'"), nullable=False),
        sa.Column('city', sa.String(), nullable=False),
        sa.Column('budget', sa.Numeric(precision=10, scale=2), nullable=True),
        sa.CheckConstraint('budget >= 0', name='ck_user_profiles_budget'),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('user_id'),
    )
    op.create_table(
        'cart_items',
        sa.Column('cart_id', sa.Uuid(), nullable=False),
        sa.Column('dish_id', sa.String(length=5), nullable=False),
        sa.Column('quantity', sa.Integer(), nullable=False),
        sa.CheckConstraint('quantity > 0', name='ck_cart_items_quantity'),
        sa.ForeignKeyConstraint(['cart_id'], ['carts.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['dish_id'], ['dishes.id']),
        sa.PrimaryKeyConstraint('cart_id', 'dish_id'),
    )
    op.create_index(op.f('ix_cart_items_dish_id'), 'cart_items', ['dish_id'], unique=False)
    op.create_table(
        'chat_messages',
        sa.Column('id', sa.BigInteger(), sa.Identity(always=False), nullable=False),
        sa.Column('session_id', sa.Uuid(), nullable=False),
        sa.Column('role', sa.String(), nullable=False),
        sa.Column('content', postgresql.JSONB(none_as_null=True, astext_type=sa.Text()), nullable=False),
        sa.CheckConstraint("jsonb_typeof(content) = 'object'", name='ck_chat_messages_content'),
        sa.CheckConstraint("role IN ('user', 'assistant', 'tool', 'system')", name='ck_chat_messages_role'),
        sa.ForeignKeyConstraint(['session_id'], ['chat_sessions.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index('ix_chat_messages_session_id_id', 'chat_messages', ['session_id', 'id'], unique=False)
    op.create_table(
        'orders',
        sa.Column('id', sa.Uuid(), server_default=sa.text('gen_random_uuid()'), nullable=False),
        sa.Column('user_id', sa.Uuid(), nullable=False),
        sa.Column('cart_id', sa.Uuid(), nullable=False),
        sa.Column('cart_version', sa.Integer(), nullable=False),
        sa.Column('total', sa.Numeric(precision=10, scale=2), nullable=False),
        sa.Column('status', sa.String(), server_default=sa.text("'pending_confirmation'"), nullable=False),
        sa.Column('confirmation_digest', sa.String(length=64), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.Column('confirmation_expires_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('confirmed_at', sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint("(status = 'pending_confirmation' AND confirmed_at IS NULL) OR (status IN ('confirmed', 'preparing', 'out_for_delivery', 'delivered', 'cancelled') AND confirmed_at IS NOT NULL)", name='ck_orders_confirmation_status'),
        sa.CheckConstraint('cart_version >= 1', name='ck_orders_cart_version'),
        sa.CheckConstraint('confirmation_expires_at > created_at', name='ck_orders_confirmation_expiry'),
        sa.CheckConstraint('confirmed_at >= created_at AND confirmed_at < confirmation_expires_at', name='ck_orders_confirmed_at'),
        sa.CheckConstraint('length(confirmation_digest) = 64', name='ck_orders_confirmation_digest'),
        sa.CheckConstraint('total >= 0', name='ck_orders_total'),
        sa.ForeignKeyConstraint(['cart_id', 'user_id'], ['carts.id', 'carts.user_id'], name='fk_orders_cart_owner'),
        sa.ForeignKeyConstraint(['user_id'], ['users.id']),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('confirmation_digest'),
    )
    op.create_index(op.f('ix_orders_cart_id'), 'orders', ['cart_id'], unique=False)
    op.create_index('ix_orders_user_created_at', 'orders', ['user_id', 'created_at'], unique=False)
    op.create_index('uq_orders_confirmed_cart_version', 'orders', ['cart_id', 'cart_version'], unique=True, postgresql_where=sa.text('confirmed_at IS NOT NULL'))
    op.create_table(
        'order_items',
        sa.Column('order_id', sa.Uuid(), nullable=False),
        sa.Column('dish_id', sa.String(length=5), nullable=False),
        sa.Column('quantity', sa.Integer(), nullable=False),
        sa.Column('unit_price', sa.Numeric(precision=10, scale=2), nullable=False),
        sa.CheckConstraint('quantity > 0', name='ck_order_items_quantity'),
        sa.CheckConstraint('unit_price >= 0', name='ck_order_items_unit_price'),
        sa.ForeignKeyConstraint(['dish_id'], ['dishes.id']),
        sa.ForeignKeyConstraint(['order_id'], ['orders.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('order_id', 'dish_id'),
    )
    op.create_index(op.f('ix_order_items_dish_id'), 'order_items', ['dish_id'], unique=False)


def downgrade() -> None:
    op.drop_table('order_items')
    op.drop_table('orders')
    op.drop_table('chat_messages')
    op.drop_table('cart_items')
    op.drop_table('user_profiles')
    op.drop_table('dishes')
    op.drop_table('chat_sessions')
    op.drop_table('carts')
    op.drop_table('users')
    op.drop_table('restaurants')
