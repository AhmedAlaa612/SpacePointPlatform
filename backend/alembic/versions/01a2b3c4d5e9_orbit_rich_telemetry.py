"""orbit rich telemetry: choice_index and duration_sec on orbit_question_attempts

Revision ID: 01a2b3c4d5e9
Revises: d3e4f5a6b7c8
Create Date: 2026-12-25 21:55:00.000000
"""

import sqlalchemy as sa
from alembic import op

revision = "01a2b3c4d5e9"
down_revision = "d3e4f5a6b7c8"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("orbit_question_attempts", sa.Column("choice_index", sa.Integer(), nullable=True))
    op.add_column("orbit_question_attempts", sa.Column("duration_sec", sa.Integer(), nullable=True))


def downgrade() -> None:
    op.drop_column("orbit_question_attempts", "duration_sec")
    op.drop_column("orbit_question_attempts", "choice_index")
