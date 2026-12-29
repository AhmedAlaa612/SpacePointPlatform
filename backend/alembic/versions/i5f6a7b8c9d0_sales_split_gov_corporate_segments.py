"""split Government / Corporate segment into Government and Corporate; remove Private Organization

Revision ID: i5f6a7b8c9d0
Revises: h4e5f6a7b8c9
Create Date: 2026-12-30 01:48:00.000000
"""

import json

import sqlalchemy as sa
from alembic import op

revision = "i5f6a7b8c9d0"
down_revision = "h4e5f6a7b8c9"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()

    bind.execute(
        sa.text(
            """
            UPDATE sales_leads
            SET org_type = 'Corporate'
            WHERE org_type IN ('Government / Corporate', 'Private Organization')
            """
        )
    )
    bind.execute(
        sa.text(
            """
            UPDATE organizations
            SET org_type = 'Corporate'
            WHERE org_type IN ('Government / Corporate', 'Private Organization')
            """
        )
    )

    row = bind.execute(
        sa.text("SELECT id, value FROM portal_settings WHERE key = 'sales_rules' LIMIT 1")
    ).first()
    if row and row.value:
        try:
            data = json.loads(row.value)
        except (TypeError, ValueError):
            data = None
        if isinstance(data, dict) and isinstance(data.get("lead_segments"), list):
            next_segments: list[str] = []
            seen: set[str] = set()
            for raw_seg in data["lead_segments"]:
                seg = str(raw_seg).strip()
                if seg == "Private Organization":
                    continue
                if seg == "Government / Corporate":
                    replacements = ("Government", "Corporate")
                else:
                    replacements = (seg,)
                for item in replacements:
                    if item and item not in seen:
                        seen.add(item)
                        next_segments.append(item)
            data["lead_segments"] = next_segments
            bind.execute(
                sa.text("UPDATE portal_settings SET value = :val WHERE id = :id"),
                {"val": json.dumps(data), "id": row.id},
            )


def downgrade() -> None:
    # Data migration; intentionally left as a no-op.
    pass
