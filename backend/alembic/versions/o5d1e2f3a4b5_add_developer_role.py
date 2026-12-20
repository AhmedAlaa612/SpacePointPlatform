"""add developer value to user_role enum

Revision ID: o5d1e2f3a4b5
Revises: n4c0d1e2f3a4
Create Date: 2026-12-19 12:00:00.000000
"""

from alembic import op

revision = "o5d1e2f3a4b5"
down_revision = "n4c0d1e2f3a4"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.get_context().autocommit_block():
        op.execute("ALTER TYPE user_role ADD VALUE IF NOT EXISTS 'developer'")


def downgrade() -> None:
    # PostgreSQL enums do not support dropping a single value safely.
    pass
