"""M5: Hardware Coverages (Warranty & Care+) and Support Tickets tables.

Revision ID: 5d4c3b2a1908
Revises: 6e5d4c3b2a19
Create Date: 2026-11-30 00:42:00.000000
"""

from __future__ import annotations

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "5d4c3b2a1908"
down_revision: Union[str, Sequence[str], None] = "6e5d4c3b2a19"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    insp = sa.inspect(bind)
    tables = set(insp.get_table_names())

    # 1. hardware_coverages
    if "hardware_coverages" not in tables:
        op.create_table(
            "hardware_coverages",
            sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
            sa.Column("coverage_number", sa.String(32), nullable=False, unique=True),
            sa.Column(
                "kit_id",
                postgresql.UUID(as_uuid=True),
                sa.ForeignKey("kits.id", ondelete="SET NULL"),
                nullable=True,
            ),
            sa.Column("serial_number", sa.String(64), nullable=False),
            sa.Column("product_name", sa.String(255), nullable=False),
            sa.Column(
                "shop_order_id",
                postgresql.UUID(as_uuid=True),
                sa.ForeignKey("shop_orders.id", ondelete="SET NULL"),
                nullable=True,
            ),
            sa.Column(
                "contact_id",
                postgresql.UUID(as_uuid=True),
                sa.ForeignKey("contacts.id", ondelete="SET NULL"),
                nullable=True,
            ),
            sa.Column(
                "organization_id",
                postgresql.UUID(as_uuid=True),
                sa.ForeignKey("organizations.id", ondelete="SET NULL"),
                nullable=True,
            ),
            sa.Column(
                "plan_tier", sa.String(32), nullable=False, server_default="warranty_only"
            ),
            sa.Column("status", sa.String(24), nullable=False, server_default="active"),
            sa.Column("purchase_date", sa.Date(), nullable=False),
            sa.Column("warranty_expires_at", sa.Date(), nullable=False),
            sa.Column("verification_deadline", sa.Date(), nullable=False),
            sa.Column("care_plus_expires_at", sa.Date(), nullable=True),
            sa.Column("max_incidents", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("incidents_used", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("service_fee_aed", sa.Numeric(10, 2), nullable=False, server_default="0.00"),
            sa.Column(
                "annual_inspection_included",
                sa.Boolean(),
                nullable=False,
                server_default="false",
            ),
            sa.Column("last_inspection_at", sa.Date(), nullable=True),
            sa.Column("renewed_count", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("notes", sa.Text(), nullable=True),
            sa.Column(
                "created_at",
                sa.DateTime(timezone=True),
                nullable=False,
                server_default=sa.text("NOW()"),
            ),
            sa.Column(
                "updated_at",
                sa.DateTime(timezone=True),
                nullable=False,
                server_default=sa.text("NOW()"),
            ),
        )
        op.create_index("ix_hardware_coverages_coverage_number", "hardware_coverages", ["coverage_number"], unique=True)
        op.create_index("ix_hardware_coverages_kit_id", "hardware_coverages", ["kit_id"])
        op.create_index("ix_hardware_coverages_serial_number", "hardware_coverages", ["serial_number"])
        op.create_index("ix_hardware_coverages_shop_order_id", "hardware_coverages", ["shop_order_id"])
        op.create_index("ix_hardware_coverages_contact_id", "hardware_coverages", ["contact_id"])
        op.create_index("ix_hardware_coverages_organization_id", "hardware_coverages", ["organization_id"])

    # 2. support_tickets
    if "support_tickets" not in tables:
        op.create_table(
            "support_tickets",
            sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
            sa.Column("ticket_number", sa.String(32), nullable=False, unique=True),
            sa.Column("public_access_token", sa.String(64), nullable=False, unique=True),
            sa.Column("status", sa.String(24), nullable=False, server_default="submitted"),
            sa.Column("priority", sa.String(16), nullable=False, server_default="medium"),
            sa.Column("category", sa.String(32), nullable=False, server_default="hardware_defect"),
            sa.Column("subject", sa.String(200), nullable=False),
            sa.Column("customer_name", sa.String(255), nullable=False),
            sa.Column("customer_email", sa.String(255), nullable=False),
            sa.Column("customer_phone", sa.String(64), nullable=True),
            sa.Column("organization_name", sa.String(255), nullable=True),
            sa.Column(
                "contact_id",
                postgresql.UUID(as_uuid=True),
                sa.ForeignKey("contacts.id", ondelete="SET NULL"),
                nullable=True,
            ),
            sa.Column(
                "organization_id",
                postgresql.UUID(as_uuid=True),
                sa.ForeignKey("organizations.id", ondelete="SET NULL"),
                nullable=True,
            ),
            sa.Column(
                "shop_order_id",
                postgresql.UUID(as_uuid=True),
                sa.ForeignKey("shop_orders.id", ondelete="SET NULL"),
                nullable=True,
            ),
            sa.Column("order_number_ref", sa.String(64), nullable=True),
            sa.Column(
                "coverage_id",
                postgresql.UUID(as_uuid=True),
                sa.ForeignKey("hardware_coverages.id", ondelete="SET NULL"),
                nullable=True,
            ),
            sa.Column(
                "kit_id",
                postgresql.UUID(as_uuid=True),
                sa.ForeignKey("kits.id", ondelete="SET NULL"),
                nullable=True,
            ),
            sa.Column("serial_number_ref", sa.String(64), nullable=True),
            sa.Column(
                "assigned_to_user_id",
                postgresql.UUID(as_uuid=True),
                sa.ForeignKey("users.id", ondelete="SET NULL"),
                nullable=True,
            ),
            sa.Column(
                "rma_warehouse_id",
                postgresql.UUID(as_uuid=True),
                sa.ForeignKey("warehouses.id", ondelete="SET NULL"),
                nullable=True,
            ),
            sa.Column("rma_action", sa.String(32), nullable=True),
            sa.Column("rma_processed_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("resolved_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column(
                "created_at",
                sa.DateTime(timezone=True),
                nullable=False,
                server_default=sa.text("NOW()"),
            ),
            sa.Column(
                "updated_at",
                sa.DateTime(timezone=True),
                nullable=False,
                server_default=sa.text("NOW()"),
            ),
        )
        op.create_index("ix_support_tickets_ticket_number", "support_tickets", ["ticket_number"], unique=True)
        op.create_index("ix_support_tickets_status", "support_tickets", ["status"])
        op.create_index("ix_support_tickets_customer_email", "support_tickets", ["customer_email"])
        op.create_index("ix_support_tickets_contact_id", "support_tickets", ["contact_id"])
        op.create_index("ix_support_tickets_organization_id", "support_tickets", ["organization_id"])
        op.create_index("ix_support_tickets_shop_order_id", "support_tickets", ["shop_order_id"])
        op.create_index("ix_support_tickets_coverage_id", "support_tickets", ["coverage_id"])
        op.create_index("ix_support_tickets_kit_id", "support_tickets", ["kit_id"])

    # 3. coverage_incidents (after both hardware_coverages and support_tickets exist)
    if "coverage_incidents" not in tables:
        op.create_table(
            "coverage_incidents",
            sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
            sa.Column(
                "coverage_id",
                postgresql.UUID(as_uuid=True),
                sa.ForeignKey("hardware_coverages.id", ondelete="CASCADE"),
                nullable=False,
            ),
            sa.Column(
                "ticket_id",
                postgresql.UUID(as_uuid=True),
                sa.ForeignKey("support_tickets.id", ondelete="SET NULL"),
                nullable=True,
            ),
            sa.Column("incident_type", sa.String(32), nullable=False),
            sa.Column(
                "counts_toward_allowance",
                sa.Boolean(),
                nullable=False,
                server_default="false",
            ),
            sa.Column("service_fee_aed", sa.Numeric(10, 2), nullable=False, server_default="0.00"),
            sa.Column("summary", sa.String(255), nullable=False),
            sa.Column("resolution_notes", sa.Text(), nullable=True),
            sa.Column(
                "replacement_kit_id",
                postgresql.UUID(as_uuid=True),
                sa.ForeignKey("kits.id", ondelete="SET NULL"),
                nullable=True,
            ),
            sa.Column(
                "recorded_by",
                postgresql.UUID(as_uuid=True),
                sa.ForeignKey("users.id", ondelete="SET NULL"),
                nullable=True,
            ),
            sa.Column(
                "created_at",
                sa.DateTime(timezone=True),
                nullable=False,
                server_default=sa.text("NOW()"),
            ),
        )
        op.create_index("ix_coverage_incidents_coverage_id", "coverage_incidents", ["coverage_id"])
        op.create_index("ix_coverage_incidents_ticket_id", "coverage_incidents", ["ticket_id"])

    # 4. support_ticket_messages
    if "support_ticket_messages" not in tables:
        op.create_table(
            "support_ticket_messages",
            sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
            sa.Column(
                "ticket_id",
                postgresql.UUID(as_uuid=True),
                sa.ForeignKey("support_tickets.id", ondelete="CASCADE"),
                nullable=False,
            ),
            sa.Column("author_type", sa.String(16), nullable=False),
            sa.Column(
                "author_user_id",
                postgresql.UUID(as_uuid=True),
                sa.ForeignKey("users.id", ondelete="SET NULL"),
                nullable=True,
            ),
            sa.Column("author_name", sa.String(255), nullable=False),
            sa.Column("is_internal_note", sa.Boolean(), nullable=False, server_default="false"),
            sa.Column("body", sa.Text(), nullable=False),
            sa.Column(
                "created_at",
                sa.DateTime(timezone=True),
                nullable=False,
                server_default=sa.text("NOW()"),
            ),
        )
        op.create_index("ix_support_ticket_messages_ticket_id", "support_ticket_messages", ["ticket_id"])

    # 5. support_ticket_attachments
    if "support_ticket_attachments" not in tables:
        op.create_table(
            "support_ticket_attachments",
            sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
            sa.Column(
                "ticket_id",
                postgresql.UUID(as_uuid=True),
                sa.ForeignKey("support_tickets.id", ondelete="CASCADE"),
                nullable=False,
            ),
            sa.Column(
                "message_id",
                postgresql.UUID(as_uuid=True),
                sa.ForeignKey("support_ticket_messages.id", ondelete="SET NULL"),
                nullable=True,
            ),
            sa.Column("bucket", sa.String(64), nullable=False),
            sa.Column("path", sa.String(512), nullable=False),
            sa.Column("filename", sa.String(255), nullable=False),
            sa.Column("content_type", sa.String(128), nullable=False),
            sa.Column("size_bytes", sa.Integer(), nullable=False),
            sa.Column("uploaded_by_type", sa.String(16), nullable=False),
            sa.Column(
                "created_at",
                sa.DateTime(timezone=True),
                nullable=False,
                server_default=sa.text("NOW()"),
            ),
        )
        op.create_index("ix_support_ticket_attachments_ticket_id", "support_ticket_attachments", ["ticket_id"])


def downgrade() -> None:
    pass
