"""Add vendors.logo_url and upgrade placeholder delivery providers to official Jeebly rate card.

Revision ID: a05b6c7d8e9f
Revises: 9f4a5b6c7d8e
Create Date: 2026-12-08 09:15:00.000000
"""

from __future__ import annotations

import json

import sqlalchemy as sa
from alembic import op

revision = "a05b6c7d8e9f"
down_revision = "9f4a5b6c7d8e"
branch_labels = None
depends_on = None

LEGACY_PLACEHOLDER_PROVIDER_IDS = {"standard_courier", "same_day_courier", "own_driver"}

JEEBLY_PROVIDERS = [
    {
        "id": "jeebly_ndd",
        "name": "Jeebly — Next Day Delivery (NDD)",
        "logo_url": "/public/website/logos/jeebly_logo.png",
        "is_active": True,
        "scope": "domestic",
        "base_fee_aed": 18.43,
        "base_weight_kg": 5.0,
        "extra_kg_fee_aed": 2.0,
        "max_weight_kg": 20.0,
        "remote_extra_aed": 40.76,
        "eta_note": "Next day (cut-off 4:00 PM, Mon–Sat)",
    },
    {
        "id": "jeebly_sdd",
        "name": "Jeebly — Same Day Delivery (SDD)",
        "logo_url": "/public/website/logos/jeebly_logo.png",
        "is_active": True,
        "scope": "domestic",
        "base_fee_aed": 29.74,
        "base_weight_kg": 5.0,
        "extra_kg_fee_aed": 2.0,
        "max_weight_kg": 20.0,
        "remote_extra_aed": 41.23,
        "eta_note": "Same day (cut-off 11:00 AM, Mon–Sat)",
    },
]


def upgrade() -> None:
    op.execute("ALTER TABLE vendors ADD COLUMN IF NOT EXISTS logo_url VARCHAR(512);")

    # If shop_logistics_config was previously saved with only the legacy placeholder
    # delivery providers (standard_courier / same_day_courier / own_driver), replace
    # them with the official Jeebly LMD UAE rate card while keeping all delivery
    # options and checkout policy settings intact.
    bind = op.get_bind()
    row = bind.execute(
        sa.text("SELECT value FROM portal_settings WHERE key = 'shop_logistics_config'")
    ).first()
    if row and row[0]:
        try:
            data = json.loads(row[0])
        except Exception:
            data = None
        if isinstance(data, dict):
            providers = data.get("delivery_providers")
            if isinstance(providers, list):
                ids = {
                    str(p.get("id") or "").strip()
                    for p in providers
                    if isinstance(p, dict)
                }
                if not ids or ids.issubset(LEGACY_PLACEHOLDER_PROVIDER_IDS):
                    data["delivery_providers"] = JEEBLY_PROVIDERS
                    bind.execute(
                        sa.text(
                            "UPDATE portal_settings SET value = :val WHERE key = 'shop_logistics_config'"
                        ),
                        {"val": json.dumps(data)},
                    )


def downgrade() -> None:
    op.execute("ALTER TABLE vendors DROP COLUMN IF EXISTS logo_url;")
