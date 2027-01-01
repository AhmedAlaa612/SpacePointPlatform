"""enforce unique sequential display_order on newsletters

Revision ID: k7b8c9d0e1f2
Revises: j6a7b8c9d0e1
Create Date: 2027-01-01 14:30:00.000000
"""

import sqlalchemy as sa
from alembic import op

revision = "k7b8c9d0e1f2"
down_revision = "j6a7b8c9d0e1"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        sa.text(
            """
            WITH ranked AS (
                SELECT id, ROW_NUMBER() OVER (ORDER BY display_order ASC, created_at ASC, id ASC) AS rn
                FROM newsletters
            )
            UPDATE newsletters AS n
            SET display_order = ranked.rn
            FROM ranked
            WHERE n.id = ranked.id
            """
        )
    )
    op.create_unique_constraint(
        "uq_newsletters_display_order",
        "newsletters",
        ["display_order"],
    )


def downgrade() -> None:
    op.drop_constraint("uq_newsletters_display_order", "newsletters", type_="unique")
