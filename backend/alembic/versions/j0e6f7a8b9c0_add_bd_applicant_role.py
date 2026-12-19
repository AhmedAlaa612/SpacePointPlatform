"""add bd_applicant value to user_role enum

Revision ID: j0e6f7a8b9c0
Revises: i9d5e6f7a8b9
Create Date: 2026-12-18 21:45:00.000000
"""

from alembic import op

revision = "j0e6f7a8b9c0"
down_revision = "i9d5e6f7a8b9"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.get_context().autocommit_block():
        op.execute("ALTER TYPE user_role ADD VALUE IF NOT EXISTS 'bd_applicant'")


def downgrade() -> None:
    # PostgreSQL enums do not support dropping a single value safely.
    pass
