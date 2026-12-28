"""add affiliations table and users.affiliation_id, decoupled from partner organizations

Revision ID: e1b2c3d4f5a6
Revises: d0a1b2c3d4e5
Create Date: 2026-12-29 01:20:00.000000
"""

import re
import uuid
from datetime import datetime, timezone

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "e1b2c3d4f5a6"
down_revision = "d0a1b2c3d4e5"
branch_labels = None
depends_on = None


def _norm(name: str | None) -> str:
    return re.sub(r"\s+", " ", (name or "").strip()).lower()


def _clean(name: str | None) -> str:
    return re.sub(r"\s+", " ", (name or "").strip())


def upgrade() -> None:
    op.create_table(
        "affiliations",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column("name", sa.String(length=255), nullable=False),
        sa.Column("normalized_name", sa.String(length=255), nullable=False),
        sa.Column("kind", sa.String(length=32), nullable=False, server_default="university"),
        sa.Column("aliases", postgresql.JSONB(astext_type=sa.Text()), nullable=False, server_default=sa.text("'[]'::jsonb")),
        sa.Column("is_verified", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
    )
    op.create_index("ix_affiliations_normalized_name", "affiliations", ["normalized_name"], unique=True)

    op.add_column(
        "users",
        sa.Column(
            "affiliation_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("affiliations.id", ondelete="SET NULL"),
            nullable=True,
        ),
    )
    op.create_index("ix_users_affiliation_id", "users", ["affiliation_id"])

    # Backfill affiliations safely from existing sources without ever touching
    # real partner organization accounts or team members.
    conn = op.get_bind()
    aff_cache: dict[str, uuid.UUID] = {}

    def get_or_create_aff(raw_name: str | None, kind: str = "university") -> uuid.UUID | None:
        display = _clean(raw_name)
        if not display:
            return None
        norm = display.lower()[:255]
        if norm in aff_cache:
            return aff_cache[norm]
        existing = conn.execute(
            sa.text("SELECT id FROM affiliations WHERE normalized_name = :norm"),
            {"norm": norm},
        ).scalar()
        if existing:
            aff_cache[norm] = existing
            return existing
        new_id = uuid.uuid4()
        conn.execute(
            sa.text(
                """
                INSERT INTO affiliations (id, name, normalized_name, kind, aliases, is_verified, created_at)
                VALUES (:id, :name, :norm, :kind, '[]'::jsonb, false, :now)
                """
            ),
            {
                "id": new_id,
                "name": display[:255],
                "norm": norm,
                "kind": kind if kind in ("university", "school", "company", "other") else "university",
                "now": datetime.now(timezone.utc),
            },
        )
        aff_cache[norm] = new_id
        return new_id

    # 1. Seed users.affiliation_id from non-partner login-less organizations
    # linked directly on users.organization_id, and detach those fake org links.
    non_partner_org_users = conn.execute(
        sa.text(
            """
            SELECT u.id AS user_id, o.name_latin, o.org_type
            FROM users u
            JOIN organizations o ON o.id = u.organization_id
            WHERE o.owner_user_id IS NULL
              AND NOT ('organization' = ANY(u.roles::text[]))
              AND COALESCE(array_length(u.org_roles, 1), 0) = 0
              AND o.name_latin IS NOT NULL
              AND btrim(o.name_latin) <> ''
            """
        )
    ).mappings().all()

    for row in non_partner_org_users:
        kind = row["org_type"] if row["org_type"] in ("university", "school", "company", "other") else "university"
        aff_id = get_or_create_aff(row["name_latin"], kind=kind)
        if aff_id:
            conn.execute(
                sa.text(
                    "UPDATE users SET affiliation_id = :aff_id, organization_id = NULL WHERE id = :uid"
                ),
                {"aff_id": aff_id, "uid": row["user_id"]},
            )

    # 2. Backfill from applicant_profiles.university / graduated_university
    ap_rows = conn.execute(
        sa.text(
            """
            SELECT ap.user_id, COALESCE(NULLIF(btrim(ap.university), ''), NULLIF(btrim(ap.graduated_university), '')) AS uni
            FROM applicant_profiles ap
            JOIN users u ON u.id = ap.user_id
            WHERE u.affiliation_id IS NULL
              AND COALESCE(NULLIF(btrim(ap.university), ''), NULLIF(btrim(ap.graduated_university), '')) IS NOT NULL
            """
        )
    ).mappings().all()
    for row in ap_rows:
        aff_id = get_or_create_aff(row["uni"], kind="university")
        if aff_id:
            conn.execute(
                sa.text("UPDATE users SET affiliation_id = :aff_id WHERE id = :uid AND affiliation_id IS NULL"),
                {"aff_id": aff_id, "uid": row["user_id"]},
            )

    # 3. Backfill from instructor_profiles.graduated_university
    ip_rows = conn.execute(
        sa.text(
            """
            SELECT ip.user_id, btrim(ip.graduated_university) AS uni
            FROM instructor_profiles ip
            JOIN users u ON u.id = ip.user_id
            WHERE u.affiliation_id IS NULL
              AND ip.graduated_university IS NOT NULL
              AND btrim(ip.graduated_university) <> ''
            """
        )
    ).mappings().all()
    for row in ip_rows:
        aff_id = get_or_create_aff(row["uni"], kind="university")
        if aff_id:
            conn.execute(
                sa.text("UPDATE users SET affiliation_id = :aff_id WHERE id = :uid AND affiliation_id IS NULL"),
                {"aff_id": aff_id, "uid": row["user_id"]},
            )

    # 4. Backfill from role_requests.details->>'university'
    rr_rows = conn.execute(
        sa.text(
            """
            SELECT rr.requester_user_id AS user_id, btrim(rr.details->>'university') AS uni
            FROM role_requests rr
            JOIN users u ON u.id = rr.requester_user_id
            WHERE u.affiliation_id IS NULL
              AND rr.details->>'university' IS NOT NULL
              AND btrim(rr.details->>'university') <> ''
            ORDER BY rr.created_at DESC
            """
        )
    ).mappings().all()
    for row in rr_rows:
        aff_id = get_or_create_aff(row["uni"], kind="university")
        if aff_id:
            conn.execute(
                sa.text("UPDATE users SET affiliation_id = :aff_id WHERE id = :uid AND affiliation_id IS NULL"),
                {"aff_id": aff_id, "uid": row["user_id"]},
            )

    # 5. Backfill from applications.answers->>'university' matched by email
    app_rows = conn.execute(
        sa.text(
            """
            SELECT u.id AS user_id, btrim(a.answers->>'university') AS uni
            FROM applications a
            JOIN users u ON lower(btrim(u.email)) = lower(btrim(a.email))
            WHERE u.affiliation_id IS NULL
              AND a.answers->>'university' IS NOT NULL
              AND btrim(a.answers->>'university') <> ''
            ORDER BY a.created_at DESC
            """
        )
    ).mappings().all()
    for row in app_rows:
        aff_id = get_or_create_aff(row["uni"], kind="university")
        if aff_id:
            conn.execute(
                sa.text("UPDATE users SET affiliation_id = :aff_id WHERE id = :uid AND affiliation_id IS NULL"),
                {"aff_id": aff_id, "uid": row["user_id"]},
            )


def downgrade() -> None:
    op.drop_index("ix_users_affiliation_id", table_name="users")
    op.drop_column("users", "affiliation_id")
    op.drop_index("ix_affiliations_normalized_name", table_name="affiliations")
    op.drop_table("affiliations")
