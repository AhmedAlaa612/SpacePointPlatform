"""Add vendor_categories entity table and seed default categories.

Revision ID: 8d7e6f5a4b3c
Revises: 9c8d7e6f5a4b
Create Date: 2026-11-29 00:05:00.000000
"""

from __future__ import annotations

import uuid
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "8d7e6f5a4b3c"
down_revision: Union[str, Sequence[str], None] = "9c8d7e6f5a4b"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

DEFAULT_CATEGORIES = [
    "Electronics",
    "Mechanical",
    "Packaging",
    "Tools",
    "Merch",
    "Logistics",
    "Other",
]


def upgrade() -> None:
    bind = op.get_bind()
    insp = sa.inspect(bind)
    if not insp.has_table("vendor_categories"):
        op.create_table(
            "vendor_categories",
            sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
            sa.Column("name", sa.String(64), nullable=False, unique=True),
            sa.Column("sort_order", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=True),
        )

    existing = {
        row[0].lower()
        for row in bind.execute(sa.text("SELECT name FROM vendor_categories")).fetchall()
        if row[0]
    }
    vendor_cats = [
        row[0].strip()
        for row in bind.execute(
            sa.text("SELECT DISTINCT category FROM vendors WHERE category IS NOT NULL AND trim(category) <> ''")
        ).fetchall()
    ]
    ordered = []
    for name in DEFAULT_CATEGORIES + vendor_cats:
        if name.lower() not in existing:
            existing.add(name.lower())
            ordered.append(name)

    for idx, name in enumerate(ordered, start=1):
        bind.execute(
            sa.text(
                "INSERT INTO vendor_categories (id, name, sort_order, created_at) "
                "VALUES (:id, :name, :sort_order, NOW())"
            ),
            {"id": str(uuid.uuid4()), "name": name, "sort_order": idx},
        )


def downgrade() -> None:
    op.drop_table("vendor_categories")
