"""Shared pytest fixtures.

Bootstrapped in V2 R1-3 — no test harness existed before this (the full
monorepo/CI test setup is still V2 C0-2). This is deliberately minimal: one
fixture giving a test an AsyncSession, wrapped in a transaction that's rolled
back afterward so tests never leave data behind in DATABASE_URL_TEST and never
touch DATABASE_URL (the dev database) at all.

Tests use `await db.flush()`, never `await db.commit()` — everything stays
inside the one outer transaction this fixture rolls back at teardown.
"""

import httpx
import pytest
import pytest_asyncio
from arq import create_pool
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine

from app.core.config import settings
from app.db.session import get_db
from app.main import app
from app.services import storage, storage_local
from app.services.games.realtime import get_realtime_redis_dep
from app.workers.settings import get_arq_redis, redis_settings

if not settings.DATABASE_URL_TEST:
    raise RuntimeError(
        "DATABASE_URL_TEST is not set — add it to backend/.env before running tests. "
        "It must point at a dedicated test database, never DATABASE_URL."
    )
if not settings.REDIS_URL_TEST:
    raise RuntimeError(
        "REDIS_URL_TEST is not set — add it to backend/.env before running tests. "
        "It must be a separate Redis logical DB index, never REDIS_URL."
    )


@pytest.fixture(autouse=True)
def _no_real_r2_in_tests(monkeypatch):
    """`video_service.py` hardcodes `storage_backend="r2"` for every new
    upload (see `_NEW_UPLOAD_BACKEND`) — deliberate for production (VPS is no
    longer a valid upload destination), but it means any test that attaches a
    video would otherwise reach for real Cloudflare R2 credentials this
    environment doesn't have and must never have (the R2 secret access key
    never belongs in CI/this repo). Route a "r2" backend through the same
    local-disk backend every other test already uses; storage_r2.py's own
    wire behavior (SigV4 signing, key prefixing) is not this fixture's
    concern to re-verify."""
    real_impl = storage._impl

    def _impl(backend: str | None = None):
        name = backend or settings.STORAGE_BACKEND
        if name == "r2":
            return storage_local
        return real_impl(backend)

    monkeypatch.setattr(storage, "_impl", _impl)


@pytest_asyncio.fixture(scope="session")
async def _engine():
    # Created inside a fixture (not at module import time) so it's bound to
    # the event loop pytest-asyncio actually runs tests in — an asyncpg
    # connection pool created before any loop exists breaks across tests
    # with "another operation is in progress" once a second test reuses it.
    from sqlalchemy import text
    from app.db.base import Base
    import app.models  # noqa: F401

    engine = create_async_engine(settings.DATABASE_URL_TEST)
    async with engine.begin() as conn:
        await conn.execute(
            text(
                """
                DO $$
                BEGIN
                    IF EXISTS (
                        SELECT 1 FROM information_schema.columns
                        WHERE table_name = 'sales_lead_offerings' AND column_name = 'website_program_id'
                    ) THEN
                        DROP TABLE sales_lead_offerings;
                    END IF;
                END$$;
                """
            )
        )
        await conn.run_sync(lambda sync_conn: Base.metadata.create_all(sync_conn, checkfirst=True))
        await conn.execute(text("ALTER TYPE user_role ADD VALUE IF NOT EXISTS 'bd_partner';"))
        await conn.execute(text("ALTER TYPE user_role ADD VALUE IF NOT EXISTS 'bd_applicant';"))
        await conn.execute(text("ALTER TYPE user_role ADD VALUE IF NOT EXISTS 'developer';"))
        await conn.execute(text("ALTER TABLE website_programs ADD COLUMN IF NOT EXISTS show_on_website BOOLEAN NOT NULL DEFAULT TRUE;"))
        await conn.execute(text("ALTER TABLE website_programs ADD COLUMN IF NOT EXISTS show_in_sales BOOLEAN NOT NULL DEFAULT TRUE;"))
        await conn.execute(text("ALTER TABLE website_programs ADD COLUMN IF NOT EXISTS commission_category_key VARCHAR(64);"))
        await conn.execute(text("ALTER TABLE website_estimator_programs ADD COLUMN IF NOT EXISTS show_in_sales BOOLEAN NOT NULL DEFAULT TRUE;"))
        await conn.execute(text("ALTER TABLE website_audience_groups ADD COLUMN IF NOT EXISTS show_in_sales BOOLEAN NOT NULL DEFAULT TRUE;"))
        await conn.execute(text("ALTER TABLE shop_items ADD COLUMN IF NOT EXISTS show_in_sales BOOLEAN NOT NULL DEFAULT FALSE;"))
        await conn.execute(text("ALTER TABLE sales_leads ADD COLUMN IF NOT EXISTS attachments JSONB NOT NULL DEFAULT '[]'::jsonb;"))
        await conn.execute(text("ALTER TABLE sales_leads ADD COLUMN IF NOT EXISTS hide_contact_details BOOLEAN NOT NULL DEFAULT FALSE;"))
        await conn.execute(text("ALTER TABLE sales_leads ADD COLUMN IF NOT EXISTS visibility VARCHAR(16) NOT NULL DEFAULT 'pool';"))
        await conn.execute(text("ALTER TABLE sales_leads ADD COLUMN IF NOT EXISTS labels JSONB NOT NULL DEFAULT '[]'::jsonb;"))
        await conn.execute(text("ALTER TABLE sales_leads ADD COLUMN IF NOT EXISTS next_action_at TIMESTAMPTZ;"))
        await conn.execute(text("ALTER TABLE sales_leads ADD COLUMN IF NOT EXISTS next_action_note VARCHAR(255);"))
        await conn.execute(text("ALTER TABLE sales_leads ADD COLUMN IF NOT EXISTS parked_until TIMESTAMPTZ;"))
        await conn.execute(text("ALTER TABLE sales_leads ADD COLUMN IF NOT EXISTS park_reason TEXT;"))
        await conn.execute(text("ALTER TABLE sales_leads ADD COLUMN IF NOT EXISTS contacts JSONB NOT NULL DEFAULT '[]'::jsonb;"))
        await conn.execute(text("ALTER TABLE sales_leads ADD COLUMN IF NOT EXISTS links JSONB NOT NULL DEFAULT '[]'::jsonb;"))
        await conn.execute(text("ALTER TABLE sales_leads ADD COLUMN IF NOT EXISTS lead_types JSONB NOT NULL DEFAULT '[]'::jsonb;"))
        await conn.execute(text("ALTER TABLE sales_pipeline_stages ADD COLUMN IF NOT EXISTS exit_criteria TEXT;"))
        await conn.execute(text("ALTER TABLE sales_pipeline_stages ADD COLUMN IF NOT EXISTS playbook_hint TEXT;"))
        await conn.execute(text("ALTER TABLE sales_partner_profiles ADD COLUMN IF NOT EXISTS onboarding_started_at TIMESTAMPTZ;"))
        await conn.execute(text("ALTER TABLE sales_partner_profiles ADD COLUMN IF NOT EXISTS onboarding_deadline TIMESTAMPTZ;"))
        await conn.execute(text("ALTER TABLE sales_partner_profiles ADD COLUMN IF NOT EXISTS onboarding_extension_used BOOLEAN NOT NULL DEFAULT FALSE;"))
        await conn.execute(text("ALTER TABLE sales_partner_profiles ADD COLUMN IF NOT EXISTS onboarding_submitted_at TIMESTAMPTZ;"))
        await conn.execute(text("ALTER TABLE sales_onboarding_items ADD COLUMN IF NOT EXISTS stage_id UUID REFERENCES sales_onboarding_stages(id) ON DELETE CASCADE;"))
        await conn.execute(text("ALTER TABLE organizations ADD COLUMN IF NOT EXISTS website_url VARCHAR(512);"))
        await conn.execute(text("ALTER TABLE organizations ADD COLUMN IF NOT EXISTS website_domain VARCHAR(255);"))
        await conn.execute(text("ALTER TABLE organizations ADD COLUMN IF NOT EXISTS aliases JSONB NOT NULL DEFAULT '[]'::jsonb;"))
        await conn.execute(text("ALTER TABLE organizations ADD COLUMN IF NOT EXISTS parent_organization_id UUID REFERENCES organizations(id) ON DELETE SET NULL;"))
        await conn.execute(text("ALTER TABLE organizations ADD COLUMN IF NOT EXISTS source VARCHAR(64);"))
        await conn.execute(text("ALTER TABLE contacts ADD COLUMN IF NOT EXISTS source VARCHAR(64);"))
        await conn.execute(text("ALTER TABLE commercial_documents ADD COLUMN IF NOT EXISTS sales_lead_id UUID REFERENCES sales_leads(id) ON DELETE SET NULL;"))
        await conn.execute(text("ALTER TABLE users ADD COLUMN IF NOT EXISTS affiliation_id UUID REFERENCES affiliations(id) ON DELETE SET NULL;"))
        await conn.execute(text("ALTER TABLE learner_teams ADD COLUMN IF NOT EXISTS final_lock_penalty DOUBLE PRECISION;"))
        await conn.execute(text("ALTER TABLE learner_teams ADD COLUMN IF NOT EXISTS final_lock_notes VARCHAR(255);"))
        await conn.execute(text("ALTER TABLE lms_program_team_item_progress ADD COLUMN IF NOT EXISTS penalty_points DOUBLE PRECISION;"))
        await conn.execute(text("ALTER TABLE lms_program_team_item_progress ADD COLUMN IF NOT EXISTS penalty_notes VARCHAR(255);"))
        await conn.execute(text("ALTER TABLE learner_teams ADD COLUMN IF NOT EXISTS mission_name VARCHAR(150);"))
        await conn.execute(text("ALTER TABLE learner_teams ADD COLUMN IF NOT EXISTS mission_summary TEXT;"))
        await conn.execute(text("ALTER TABLE lms_program_items ADD COLUMN IF NOT EXISTS mission_summary_max_words INTEGER;"))
        await conn.execute(text("ALTER TABLE lms_program_items ADD COLUMN IF NOT EXISTS kit_template_id UUID REFERENCES kit_templates(id) ON DELETE SET NULL;"))
        await conn.execute(text("ALTER TABLE lms_program_items ADD COLUMN IF NOT EXISTS kit_allow_datasheets BOOLEAN NOT NULL DEFAULT TRUE;"))
        await conn.execute(text("ALTER TABLE apply_questions ADD COLUMN IF NOT EXISTS source_rules JSONB NOT NULL DEFAULT '{}'::jsonb;"))
        await conn.execute(text("ALTER TABLE apply_questions ADD COLUMN IF NOT EXISTS config JSONB NOT NULL DEFAULT '{}'::jsonb;"))
        await conn.execute(text("ALTER TABLE apply_questions ADD COLUMN IF NOT EXISTS condition JSONB;"))
        await conn.execute(text("ALTER TABLE instructor_checklist_progress ADD COLUMN IF NOT EXISTS sub_item_proofs JSONB NOT NULL DEFAULT '{}'::jsonb;"))
        await conn.execute(text("ALTER TABLE session_ops_checklist_progress ADD COLUMN IF NOT EXISTS sub_item_proofs JSONB NOT NULL DEFAULT '{}'::jsonb;"))
        await conn.execute(text("ALTER TABLE users ADD COLUMN IF NOT EXISTS org_role VARCHAR(32);"))
        await conn.execute(text("ALTER TABLE users ADD COLUMN IF NOT EXISTS org_roles VARCHAR(32)[] NOT NULL DEFAULT '{}';"))
        await conn.execute(text("ALTER TABLE organizations ADD COLUMN IF NOT EXISTS readiness_scope VARCHAR(32) NOT NULL DEFAULT 'own';"))
        await conn.execute(text("ALTER TABLE organizations ADD COLUMN IF NOT EXISTS allowed_readiness_preset_ids JSONB NOT NULL DEFAULT '[]'::jsonb;"))
        await conn.execute(text("ALTER TABLE organizations ADD COLUMN IF NOT EXISTS program_scope VARCHAR(20) NOT NULL DEFAULT 'own';"))
        await conn.execute(text("ALTER TABLE organizations ADD COLUMN IF NOT EXISTS allowed_program_ids JSONB NOT NULL DEFAULT '[]'::jsonb;"))
        await conn.execute(text("ALTER TABLE organizations ADD COLUMN IF NOT EXISTS program_page_access VARCHAR(20) NOT NULL DEFAULT 'disabled';"))
        await conn.execute(text("ALTER TABLE website_events ADD COLUMN IF NOT EXISTS program_id UUID REFERENCES programs(id) ON DELETE CASCADE;"))
        await conn.execute(text("ALTER TABLE website_events ADD COLUMN IF NOT EXISTS live_linked BOOLEAN NOT NULL DEFAULT FALSE;"))
        await conn.execute(text("ALTER TABLE website_events ADD COLUMN IF NOT EXISTS overrides JSONB NOT NULL DEFAULT '{}'::jsonb;"))
        await conn.execute(text("ALTER TABLE website_events ADD COLUMN IF NOT EXISTS hidden_cohort_ids JSONB NOT NULL DEFAULT '[]'::jsonb;"))
        await conn.execute(text("ALTER TABLE website_events ADD COLUMN IF NOT EXISTS hidden_sections JSONB NOT NULL DEFAULT '[]'::jsonb;"))
        await conn.execute(text("ALTER TABLE website_events ADD COLUMN IF NOT EXISTS preview_token VARCHAR(64);"))
        await conn.execute(text("ALTER TABLE website_events ADD COLUMN IF NOT EXISTS submitted_for_review_at TIMESTAMPTZ;"))
        await conn.execute(text("ALTER TABLE website_events ADD COLUMN IF NOT EXISTS timeline_timezone VARCHAR(64) NOT NULL DEFAULT 'Asia/Dubai';"))
        await conn.execute(text("ALTER TABLE website_case_studies ADD COLUMN IF NOT EXISTS live_linked BOOLEAN NOT NULL DEFAULT FALSE;"))
        await conn.execute(text("ALTER TABLE website_case_studies ADD COLUMN IF NOT EXISTS overrides JSONB NOT NULL DEFAULT '{}'::jsonb;"))
        await conn.execute(text("ALTER TABLE website_case_studies ADD COLUMN IF NOT EXISTS hidden_sections JSONB NOT NULL DEFAULT '[]'::jsonb;"))
        await conn.execute(text("ALTER TABLE website_case_studies ADD COLUMN IF NOT EXISTS preview_token VARCHAR(64);"))
        await conn.execute(text("ALTER TABLE cohorts ADD COLUMN IF NOT EXISTS management_mode VARCHAR(20) NOT NULL DEFAULT 'spacepoint';"))
        await conn.execute(text("ALTER TABLE cohorts ADD COLUMN IF NOT EXISTS coordinator_access_mode VARCHAR(16) NOT NULL DEFAULT 'general';"))
        await conn.execute(text("ALTER TABLE organizations ADD COLUMN IF NOT EXISTS book_scope VARCHAR(20) NOT NULL DEFAULT 'none';"))
        await conn.execute(text("ALTER TABLE organizations ADD COLUMN IF NOT EXISTS allowed_book_ids JSONB NOT NULL DEFAULT '[]'::jsonb;"))
        await conn.execute(text("ALTER TABLE organizations ADD COLUMN IF NOT EXISTS nebula_enabled BOOLEAN NOT NULL DEFAULT TRUE;"))
        await conn.execute(text("ALTER TABLE organizations ADD COLUMN IF NOT EXISTS deck_scope VARCHAR(20) NOT NULL DEFAULT 'own';"))
        await conn.execute(text("ALTER TABLE organizations ADD COLUMN IF NOT EXISTS allowed_deck_ids JSONB NOT NULL DEFAULT '[]'::jsonb;"))
        await conn.execute(text("ALTER TABLE lms_book_enrollments ADD COLUMN IF NOT EXISTS book_edition_id UUID REFERENCES lms_book_editions(id) ON DELETE SET NULL;"))
        await conn.execute(text("ALTER TABLE lms_program_items ADD COLUMN IF NOT EXISTS book_edition_id UUID REFERENCES lms_book_editions(id) ON DELETE SET NULL;"))
        await conn.execute(text("ALTER TABLE lms_program_items ADD COLUMN IF NOT EXISTS book_chapters JSONB;"))
        await conn.execute(text("ALTER TABLE invitation_code_grants ADD COLUMN IF NOT EXISTS book_edition_id UUID REFERENCES lms_book_editions(id) ON DELETE SET NULL;"))
        await conn.execute(text("ALTER TABLE locations ADD COLUMN IF NOT EXISTS organization_id UUID REFERENCES organizations(id) ON DELETE SET NULL;"))
        await conn.execute(text("ALTER TABLE pre_session_quiz_questions ADD COLUMN IF NOT EXISTS organization_id UUID REFERENCES organizations(id) ON DELETE CASCADE;"))
        await conn.execute(text("ALTER TABLE pre_session_quiz_datasheets ADD COLUMN IF NOT EXISTS organization_id UUID REFERENCES organizations(id) ON DELETE CASCADE;"))
        await conn.execute(text("ALTER TABLE pre_session_quiz_presets ADD COLUMN IF NOT EXISTS organization_id UUID REFERENCES organizations(id) ON DELETE CASCADE;"))
        await conn.execute(text("ALTER TABLE cohorts ADD COLUMN IF NOT EXISTS inherit_default_checklists BOOLEAN NOT NULL DEFAULT TRUE;"))
        await conn.execute(text("ALTER TABLE cohorts ADD COLUMN IF NOT EXISTS variation_id UUID REFERENCES program_variations(id) ON DELETE SET NULL;"))
        await conn.execute(text("ALTER TABLE cohorts ADD COLUMN IF NOT EXISTS is_template_legacy BOOLEAN NOT NULL DEFAULT FALSE;"))
        await conn.execute(text("ALTER TABLE cohorts ADD COLUMN IF NOT EXISTS pricing_model VARCHAR(24);"))
        await conn.execute(text("ALTER TABLE videos ADD COLUMN IF NOT EXISTS source_storage_backend VARCHAR(16);"))
        await conn.execute(text("ALTER TABLE cohorts ADD COLUMN IF NOT EXISTS price NUMERIC(10, 2);"))
        await conn.execute(text("ALTER TABLE cohorts ADD COLUMN IF NOT EXISTS completion_rule_type VARCHAR(16);"))
        await conn.execute(text("ALTER TABLE cohorts ADD COLUMN IF NOT EXISTS completion_rule_value NUMERIC(6, 2);"))
        await conn.execute(text("ALTER TABLE cohorts ADD COLUMN IF NOT EXISTS default_certificate_template_id UUID REFERENCES program_certificate_templates(id) ON DELETE SET NULL;"))
        await conn.execute(text("ALTER TABLE cohorts ADD COLUMN IF NOT EXISTS default_team_certificate_template_id UUID REFERENCES program_certificate_templates(id) ON DELETE SET NULL;"))
        await conn.execute(text("ALTER TABLE sessions ADD COLUMN IF NOT EXISTS instructor_checklist_overridden BOOLEAN NOT NULL DEFAULT FALSE;"))
        await conn.execute(text("ALTER TABLE sessions ADD COLUMN IF NOT EXISTS internal_checklist_overridden BOOLEAN NOT NULL DEFAULT FALSE;"))
        await conn.execute(text("ALTER TABLE delivery_checklist_items ADD COLUMN IF NOT EXISTS variation_id UUID REFERENCES program_variations(id) ON DELETE CASCADE;"))
        await conn.execute(text("ALTER TABLE delivery_checklist_items ADD COLUMN IF NOT EXISTS variation_day_id UUID REFERENCES program_variation_days(id) ON DELETE CASCADE;"))
        await conn.execute(text("ALTER TABLE delivery_checklist_items DROP CONSTRAINT IF EXISTS ck_delivery_checklist_exactly_one_owner;"))
        await conn.execute(text(
            "ALTER TABLE delivery_checklist_items ADD CONSTRAINT ck_delivery_checklist_exactly_one_owner CHECK ("
            "(CASE WHEN program_id IS NOT NULL THEN 1 ELSE 0 END + "
            "CASE WHEN variation_id IS NOT NULL THEN 1 ELSE 0 END + "
            "CASE WHEN variation_day_id IS NOT NULL THEN 1 ELSE 0 END + "
            "CASE WHEN cohort_id IS NOT NULL THEN 1 ELSE 0 END + "
            "CASE WHEN session_id IS NOT NULL THEN 1 ELSE 0 END) = 1);"
        ))
        await conn.execute(text("ALTER TABLE pre_session_quiz_assignments ADD COLUMN IF NOT EXISTS variation_id UUID REFERENCES program_variations(id) ON DELETE CASCADE;"))
        await conn.execute(text("ALTER TABLE pre_session_quiz_assignments ADD COLUMN IF NOT EXISTS variation_day_id UUID REFERENCES program_variation_days(id) ON DELETE CASCADE;"))
        await conn.execute(text("ALTER TABLE pre_session_quiz_assignments DROP CONSTRAINT IF EXISTS ck_pre_session_quiz_assignment_one_owner;"))
        await conn.execute(text(
            "ALTER TABLE pre_session_quiz_assignments ADD CONSTRAINT ck_pre_session_quiz_assignment_one_owner CHECK ("
            "(CASE WHEN program_id IS NOT NULL THEN 1 ELSE 0 END + "
            "CASE WHEN variation_id IS NOT NULL THEN 1 ELSE 0 END + "
            "CASE WHEN variation_day_id IS NOT NULL THEN 1 ELSE 0 END + "
            "CASE WHEN cohort_id IS NOT NULL THEN 1 ELSE 0 END + "
            "CASE WHEN session_id IS NOT NULL THEN 1 ELSE 0 END) = 1);"
        ))
        await conn.execute(text("ALTER TABLE program_openings ALTER COLUMN program_id DROP NOT NULL;"))
        await conn.execute(text("ALTER TABLE program_openings ADD COLUMN IF NOT EXISTS variation_id UUID REFERENCES program_variations(id) ON DELETE CASCADE;"))
        await conn.execute(text("ALTER TABLE program_openings DROP CONSTRAINT IF EXISTS uq_program_opening_role;"))
        await conn.execute(text("ALTER TABLE program_openings DROP CONSTRAINT IF EXISTS ck_program_opening_one_owner;"))
        await conn.execute(text(
            "ALTER TABLE program_openings ADD CONSTRAINT ck_program_opening_one_owner CHECK ("
            "(CASE WHEN program_id IS NOT NULL THEN 1 ELSE 0 END + "
            "CASE WHEN variation_id IS NOT NULL THEN 1 ELSE 0 END) = 1);"
        ))
        await conn.execute(text("CREATE UNIQUE INDEX IF NOT EXISTS uq_program_opening_role ON program_openings (program_id, role_id) WHERE program_id IS NOT NULL;"))
        await conn.execute(text("CREATE UNIQUE INDEX IF NOT EXISTS uq_program_opening_variation_role ON program_openings (variation_id, role_id) WHERE variation_id IS NOT NULL;"))
        await conn.execute(text("ALTER TABLE session_materials ADD COLUMN IF NOT EXISTS variation_id UUID REFERENCES program_variations(id) ON DELETE CASCADE;"))
        await conn.execute(text("ALTER TABLE drone_soccer_matches ADD COLUMN IF NOT EXISTS title VARCHAR(120);"))
        await conn.execute(text("ALTER TABLE drone_soccer_matches ADD COLUMN IF NOT EXISTS max_per_side INTEGER NOT NULL DEFAULT 3;"))
        await conn.execute(text("ALTER TABLE drone_soccer_matches ADD COLUMN IF NOT EXISTS handling VARCHAR(16) NOT NULL DEFAULT 'easy';"))
        await conn.execute(text("ALTER TABLE drone_soccer_matches ADD COLUMN IF NOT EXISTS sensitivity DOUBLE PRECISION NOT NULL DEFAULT 1.0;"))
        await conn.execute(text("ALTER TABLE session_materials DROP CONSTRAINT IF EXISTS ck_material_exactly_one_owner;"))
        await conn.execute(text(
            "ALTER TABLE session_materials ADD CONSTRAINT ck_material_exactly_one_owner CHECK ("
            "(CASE WHEN program_id IS NOT NULL THEN 1 ELSE 0 END + "
            "CASE WHEN variation_id IS NOT NULL THEN 1 ELSE 0 END + "
            "CASE WHEN cohort_id IS NOT NULL THEN 1 ELSE 0 END + "
            "CASE WHEN session_id IS NOT NULL THEN 1 ELSE 0 END) = 1);"
        ))
        await conn.execute(text("ALTER TABLE competition_rubrics ADD COLUMN IF NOT EXISTS variation_id UUID REFERENCES program_variations(id) ON DELETE CASCADE;"))
        await conn.execute(text("CREATE UNIQUE INDEX IF NOT EXISTS uq_competition_rubrics_variation_id ON competition_rubrics (variation_id) WHERE variation_id IS NOT NULL;"))
        await conn.execute(text("ALTER TABLE purchases ADD COLUMN IF NOT EXISTS book_id UUID REFERENCES lms_books(id) ON DELETE CASCADE;"))
        await conn.execute(text("CREATE UNIQUE INDEX IF NOT EXISTS uq_purchases_pending_per_book ON purchases (user_id, book_id) WHERE status = 'pending';"))
        await conn.execute(text("ALTER TABLE invitation_code_grants ADD COLUMN IF NOT EXISTS book_id UUID REFERENCES lms_books(id) ON DELETE CASCADE;"))
        await conn.execute(text("ALTER TABLE lms_program_items ADD COLUMN IF NOT EXISTS book_id UUID REFERENCES lms_books(id) ON DELETE RESTRICT;"))
        await conn.execute(text("ALTER TABLE lms_program_items ADD COLUMN IF NOT EXISTS book_profile VARCHAR(32);"))
        await conn.execute(text("ALTER TABLE lms_program_items ADD COLUMN IF NOT EXISTS book_chapter VARCHAR(64);"))
        await conn.execute(text("ALTER TABLE lms_program_items ADD COLUMN IF NOT EXISTS book_min_completion_pct INTEGER;"))
        await conn.execute(text("ALTER TABLE payment_letters ADD COLUMN IF NOT EXISTS paid_at TIMESTAMPTZ;"))
        await conn.execute(text("ALTER TABLE website_case_studies ADD COLUMN IF NOT EXISTS audience_groups JSONB NOT NULL DEFAULT '[]'::jsonb;"))
        await conn.execute(text("ALTER TABLE website_case_studies ADD COLUMN IF NOT EXISTS mapped_program_slug VARCHAR(64);"))
        await conn.execute(text("ALTER TABLE website_case_studies ADD COLUMN IF NOT EXISTS default_participants INTEGER;"))
        for _col_ddl in (
            "reference_code VARCHAR(32)",
            "request_mode VARCHAR(32)",
            "contact_name VARCHAR(255)",
            "organization_name VARCHAR(255)",
            "phone VARCHAR(64)",
            "audience_slug VARCHAR(64)",
            "audience_label VARCHAR(255)",
            "goal_text VARCHAR(512)",
            "program_slug VARCHAR(64)",
            "program_name VARCHAR(255)",
            "participants INTEGER",
            "age_group VARCHAR(64)",
            "language VARCHAR(64)",
            "location_pref VARCHAR(128)",
            "preferred_start VARCHAR(64)",
            "schedule_pref VARCHAR(128)",
            "cohorts INTEGER",
            "estimated_total_aed INTEGER",
            "per_participant_aed INTEGER",
            "estimated_list_total_aed INTEGER",
            "kits_needed INTEGER",
            "instructors_label VARCHAR(128)",
            "session_id VARCHAR(64)",
            "admin_notes TEXT",
            "snapshot JSONB NOT NULL DEFAULT '{}'::jsonb",
            "updated_at TIMESTAMP WITH TIME ZONE",
        ):
            await conn.execute(text(f"ALTER TABLE website_leads ADD COLUMN IF NOT EXISTS {_col_ddl};"))
        await conn.execute(text("ALTER TABLE stock_levels ADD COLUMN IF NOT EXISTS expected_amount INTEGER;"))
        await conn.execute(text("ALTER TABLE stock_levels ADD COLUMN IF NOT EXISTS damaged_qty INTEGER NOT NULL DEFAULT 0;"))
        await conn.execute(text("ALTER TABLE vendor_item_price_logs ADD COLUMN IF NOT EXISTS procurement_request_id UUID REFERENCES procurement_requests(id) ON DELETE SET NULL;"))
        await conn.execute(text("ALTER TABLE contacts ADD COLUMN IF NOT EXISTS trn VARCHAR(32);"))
        await conn.execute(text("ALTER TABLE contacts ADD COLUMN IF NOT EXISTS billing_address TEXT;"))
        await conn.execute(text("ALTER TABLE contacts ADD COLUMN IF NOT EXISTS client_deleted_at TIMESTAMPTZ;"))
        await conn.execute(text("ALTER TABLE organizations ADD COLUMN IF NOT EXISTS trn VARCHAR(32);"))
        await conn.execute(text("ALTER TABLE cohort_tournaments ADD COLUMN IF NOT EXISTS excluded_team_ids JSONB NOT NULL DEFAULT '[]'::jsonb;"))
        await conn.execute(text("ALTER TABLE cohort_tournaments ADD COLUMN IF NOT EXISTS sets_per_match INTEGER NOT NULL DEFAULT 1;"))
        await conn.execute(text("ALTER TABLE cohort_tournaments ADD COLUMN IF NOT EXISTS tiebreaker_duration_seconds INTEGER NOT NULL DEFAULT 60;"))
        await conn.execute(text("ALTER TABLE cohort_tournament_matches ADD COLUMN IF NOT EXISTS current_set INTEGER NOT NULL DEFAULT 1;"))
        await conn.execute(text("ALTER TABLE cohort_tournament_matches ADD COLUMN IF NOT EXISTS sets_data JSONB NOT NULL DEFAULT '[]'::jsonb;"))
        await conn.execute(text("ALTER TABLE cohort_tournament_goals ADD COLUMN IF NOT EXISTS set_number INTEGER NOT NULL DEFAULT 1;"))
        await conn.execute(text("ALTER TABLE organizations ADD COLUMN IF NOT EXISTS billing_address TEXT;"))
        await conn.execute(text("ALTER TABLE organizations ADD COLUMN IF NOT EXISTS billing_email VARCHAR(255);"))
        await conn.execute(text("ALTER TABLE organizations ADD COLUMN IF NOT EXISTS billing_phone VARCHAR(64);"))
        await conn.execute(text("ALTER TABLE organizations ADD COLUMN IF NOT EXISTS commercial_notes TEXT;"))
        await conn.execute(text("ALTER TABLE warehouses ADD COLUMN IF NOT EXISTS pickup_enabled BOOLEAN NOT NULL DEFAULT FALSE;"))
        await conn.execute(text("ALTER TABLE warehouses ADD COLUMN IF NOT EXISTS pickup_hours VARCHAR(255);"))
        await conn.execute(text("ALTER TABLE warehouses ADD COLUMN IF NOT EXISTS pickup_address TEXT;"))
        await conn.execute(text("ALTER TABLE website_settings ADD COLUMN IF NOT EXISTS store_visible BOOLEAN NOT NULL DEFAULT TRUE;"))
        await conn.execute(text("ALTER TABLE shop_orders ADD COLUMN IF NOT EXISTS contact_id UUID REFERENCES contacts(id) ON DELETE SET NULL;"))
        await conn.execute(text("ALTER TABLE shop_orders ADD COLUMN IF NOT EXISTS organization_id UUID REFERENCES organizations(id) ON DELETE SET NULL;"))
        await conn.execute(text("ALTER TABLE shop_items ADD COLUMN IF NOT EXISTS product_type VARCHAR(24) NOT NULL DEFAULT 'item';"))
        await conn.execute(text("ALTER TABLE shop_items ADD COLUMN IF NOT EXISTS category VARCHAR(64);"))
        await conn.execute(text("ALTER TABLE shop_items ADD COLUMN IF NOT EXISTS kit_template_id UUID REFERENCES kit_templates(id) ON DELETE SET NULL;"))
        await conn.execute(text("ALTER TABLE shop_items ADD COLUMN IF NOT EXISTS checkout_mode VARCHAR(24) NOT NULL DEFAULT 'stripe_eligible';"))
        await conn.execute(text("ALTER TABLE shop_items ADD COLUMN IF NOT EXISTS weight_kg NUMERIC(6, 2) NOT NULL DEFAULT 0.50;"))
        await conn.execute(text("ALTER TABLE shop_items ADD COLUMN IF NOT EXISTS specs JSONB NOT NULL DEFAULT '[]'::jsonb;"))
        await conn.execute(text("ALTER TABLE shop_items ADD COLUMN IF NOT EXISTS customization_options JSONB NOT NULL DEFAULT '[]'::jsonb;"))
        await conn.execute(text("ALTER TABLE shop_items ADD COLUMN IF NOT EXISTS care_plus_enabled BOOLEAN NOT NULL DEFAULT FALSE;"))
        await conn.execute(text("ALTER TABLE shop_items ADD COLUMN IF NOT EXISTS care_plus_price_aed NUMERIC(10, 2);"))
        await conn.execute(text("ALTER TABLE shop_items ADD COLUMN IF NOT EXISTS care_plus_institutional_enabled BOOLEAN NOT NULL DEFAULT FALSE;"))
        await conn.execute(text("ALTER TABLE shop_items ADD COLUMN IF NOT EXISTS care_plus_institutional_price_aed NUMERIC(10, 2);"))
        await conn.execute(text("ALTER TABLE shop_orders ADD COLUMN IF NOT EXISTS checkout_channel VARCHAR(24) NOT NULL DEFAULT 'stripe';"))
        await conn.execute(text("ALTER TABLE shop_orders ADD COLUMN IF NOT EXISTS routing_reason TEXT;"))
        await conn.execute(text("ALTER TABLE shop_orders ADD COLUMN IF NOT EXISTS delivery_method VARCHAR(24);"))
        await conn.execute(text("ALTER TABLE shop_orders ADD COLUMN IF NOT EXISTS is_remote_area BOOLEAN NOT NULL DEFAULT FALSE;"))
        await conn.execute(text("ALTER TABLE shop_orders ADD COLUMN IF NOT EXISTS pickup_warehouse_id UUID REFERENCES warehouses(id) ON DELETE SET NULL;"))
        await conn.execute(text("ALTER TABLE shop_orders ADD COLUMN IF NOT EXISTS subtotal_aed NUMERIC(10, 2) NOT NULL DEFAULT 0.00;"))
        await conn.execute(text("ALTER TABLE shop_orders ADD COLUMN IF NOT EXISTS shipping_fee_aed NUMERIC(10, 2) NOT NULL DEFAULT 0.00;"))
        await conn.execute(text("ALTER TABLE shop_orders ADD COLUMN IF NOT EXISTS carrier_cost_aed NUMERIC(10, 2);"))
        await conn.execute(text("ALTER TABLE shop_orders ADD COLUMN IF NOT EXISTS total_weight_kg NUMERIC(8, 2) NOT NULL DEFAULT 0.00;"))
        await conn.execute(text("ALTER TABLE shop_orders ADD COLUMN IF NOT EXISTS customer_notes TEXT;"))
        await conn.execute(text("ALTER TABLE shop_orders ADD COLUMN IF NOT EXISTS organization_name VARCHAR(255);"))
        await conn.execute(text("ALTER TABLE shop_orders ADD COLUMN IF NOT EXISTS client_trn VARCHAR(32);"))
        await conn.execute(text("ALTER TABLE shop_orders ADD COLUMN IF NOT EXISTS created_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL;"))
        await conn.execute(text("ALTER TABLE shop_order_items ADD COLUMN IF NOT EXISTS product_type VARCHAR(24) NOT NULL DEFAULT 'item';"))
        await conn.execute(text("ALTER TABLE shop_order_items ADD COLUMN IF NOT EXISTS selected_options JSONB NOT NULL DEFAULT '{}'::jsonb;"))
        await conn.execute(text("ALTER TABLE shop_order_items ADD COLUMN IF NOT EXISTS care_plus_tier VARCHAR(24);"))
        await conn.execute(text("ALTER TABLE shop_order_items ADD COLUMN IF NOT EXISTS care_plus_fee_aed NUMERIC(10, 2) NOT NULL DEFAULT 0.00;"))
        await conn.execute(text("ALTER TABLE shop_order_items ADD COLUMN IF NOT EXISTS assigned_kit_ids JSONB NOT NULL DEFAULT '[]'::jsonb;"))
        await conn.execute(text("ALTER TABLE kits ADD COLUMN IF NOT EXISTS sold_to_contact_id UUID REFERENCES contacts(id) ON DELETE SET NULL;"))
        await conn.execute(text("ALTER TABLE kits ADD COLUMN IF NOT EXISTS sold_order_id UUID REFERENCES shop_orders(id) ON DELETE SET NULL;"))
        await conn.execute(text("ALTER TABLE kits ADD COLUMN IF NOT EXISTS sold_at TIMESTAMPTZ;"))
        await conn.execute(text("ALTER TABLE warehouses ADD COLUMN IF NOT EXISTS pickup_allow_backorder BOOLEAN NOT NULL DEFAULT FALSE;"))
        await conn.execute(text("ALTER TABLE shop_orders ADD COLUMN IF NOT EXISTS delivery_provider_id VARCHAR(64);"))
        await conn.execute(text("ALTER TABLE shop_orders ADD COLUMN IF NOT EXISTS delivery_provider_name VARCHAR(128);"))
        await conn.execute(text("ALTER TABLE shop_orders ADD COLUMN IF NOT EXISTS tracking_number VARCHAR(128);"))
        await conn.execute(text("ALTER TABLE shop_orders ADD COLUMN IF NOT EXISTS dispatch_mode VARCHAR(24);"))
        await conn.execute(text("ALTER TABLE shop_orders ADD COLUMN IF NOT EXISTS dispatch_details TEXT;"))
        await conn.execute(text("ALTER TABLE shop_orders ADD COLUMN IF NOT EXISTS labels JSONB NOT NULL DEFAULT '[]'::jsonb;"))
        await conn.execute(text("ALTER TABLE shop_orders ADD COLUMN IF NOT EXISTS internal_notes JSONB NOT NULL DEFAULT '[]'::jsonb;"))
        await conn.execute(text("ALTER TABLE shop_orders ADD COLUMN IF NOT EXISTS attachments JSONB NOT NULL DEFAULT '[]'::jsonb;"))
        await conn.execute(text("ALTER TABLE shop_order_items ADD COLUMN IF NOT EXISTS fulfillments JSONB NOT NULL DEFAULT '[]'::jsonb;"))
        await conn.execute(text("ALTER TABLE hardware_coverages ALTER COLUMN plan_tier TYPE VARCHAR(64);"))
        await conn.execute(text("ALTER TABLE support_tickets ADD COLUMN IF NOT EXISTS labels JSONB NOT NULL DEFAULT '[]'::jsonb;"))
        await conn.execute(text("ALTER TABLE procurement_requests ADD COLUMN IF NOT EXISTS labels JSONB NOT NULL DEFAULT '[]'::jsonb;"))
        await conn.execute(text("ALTER TABLE website_leads ADD COLUMN IF NOT EXISTS contact_id UUID REFERENCES contacts(id) ON DELETE SET NULL;"))
        await conn.execute(text("ALTER TABLE website_leads ADD COLUMN IF NOT EXISTS labels JSONB NOT NULL DEFAULT '[]'::jsonb;"))
        await conn.execute(text("ALTER TABLE website_leads ALTER COLUMN age_group TYPE VARCHAR(255);"))
        await conn.execute(text("ALTER TABLE commercial_documents ADD COLUMN IF NOT EXISTS website_lead_id UUID REFERENCES website_leads(id) ON DELETE SET NULL;"))
        await conn.execute(text("ALTER TABLE contacts ADD COLUMN IF NOT EXISTS client_deleted_at TIMESTAMPTZ;"))
        await conn.execute(text("ALTER TABLE vendors ADD COLUMN IF NOT EXISTS logo_url VARCHAR(512);"))
        await conn.execute(text("ALTER TABLE orbit_reminder_prefs ADD COLUMN IF NOT EXISTS timezone VARCHAR(64) NOT NULL DEFAULT 'UTC';"))
        await conn.execute(text("ALTER TABLE orbit_daily_fuel ADD COLUMN IF NOT EXISTS daily_mission_used BOOLEAN NOT NULL DEFAULT FALSE;"))
        await conn.execute(text("ALTER TABLE orbit_lesson_completions ADD COLUMN IF NOT EXISTS passed BOOLEAN NOT NULL DEFAULT TRUE;"))
        await conn.execute(text("ALTER TABLE orbit_question_attempts ADD COLUMN IF NOT EXISTS choice_index INTEGER;"))
        await conn.execute(text("ALTER TABLE orbit_question_attempts ADD COLUMN IF NOT EXISTS duration_sec INTEGER;"))
        await conn.execute(text("ALTER TABLE users ADD COLUMN IF NOT EXISTS mascot_id VARCHAR(64);"))
        await conn.execute(text("ALTER TABLE website_events ADD COLUMN IF NOT EXISTS registration_cta_label VARCHAR(120);"))
        await conn.execute(text("ALTER TABLE website_events ADD COLUMN IF NOT EXISTS form_id UUID;"))
        await conn.execute(text("ALTER TABLE website_events ADD COLUMN IF NOT EXISTS form_display_mode VARCHAR(16) NOT NULL DEFAULT 'link';"))
        await conn.execute(text("ALTER TABLE website_events ADD COLUMN IF NOT EXISTS form_hide_header BOOLEAN NOT NULL DEFAULT FALSE;"))
        await conn.execute(text("CREATE INDEX IF NOT EXISTS ix_website_events_form_id ON website_events (form_id);"))
        await conn.execute(
            text(
                """
                DO $$
                BEGIN
                    IF NOT EXISTS (
                        SELECT 1 FROM pg_constraint WHERE conname = 'uq_newsletters_display_order'
                    ) THEN
                        WITH ranked AS (
                            SELECT id, ROW_NUMBER() OVER (ORDER BY display_order ASC, created_at ASC, id ASC) AS rn
                            FROM newsletters
                        )
                        UPDATE newsletters AS n
                        SET display_order = ranked.rn
                        FROM ranked
                        WHERE n.id = ranked.id;
                        ALTER TABLE newsletters ADD CONSTRAINT uq_newsletters_display_order UNIQUE (display_order);
                    END IF;
                END$$;
                """
            )
        )
    yield engine
    await engine.dispose()


@pytest_asyncio.fixture
async def db(_engine):
    async with _engine.connect() as conn:
        trans = await conn.begin()
        # join_transaction_mode="create_savepoint" tells the session the
        # connection already has an externally-managed transaction (ours,
        # for rollback-based test isolation) — without it, any code under
        # test that opens its own nested transaction (SAVEPOINTs, used by
        # merge_contacts/register for conflict handling) fights with this
        # fixture's transaction and SQLAlchemy warns "transaction already
        # deassociated from connection" instead of cleanly nesting.
        session = AsyncSession(bind=conn, expire_on_commit=False, join_transaction_mode="create_savepoint")
        try:
            yield session
        finally:
            await session.close()
            await trans.rollback()


@pytest_asyncio.fixture
async def db_session(db):
    yield db


@pytest_asyncio.fixture(scope="session")
async def _arq_engine():
    pool = await create_pool(redis_settings(settings.REDIS_URL_TEST))
    yield pool
    await pool.close()


@pytest_asyncio.fixture
async def arq_redis(_arq_engine):
    """A real ARQ pool against REDIS_URL_TEST (never REDIS_URL) — enqueuing a
    job doesn't require a running worker to succeed, so this is enough to
    assert a job was queued without needing a live worker process in tests.
    Flushed after every test so queued jobs don't leak between tests.

    Requesting this fixture is what makes a test need a live Redis. Nothing
    else should depend on it — see `client` vs `arq_client` below."""
    yield _arq_engine
    await _arq_engine.flushdb()


@pytest_asyncio.fixture
async def realtime_redis():
    """A real redis.asyncio connection against REDIS_URL_TEST (never
    REDIS_URL) for the live-games pub/sub tests (8-5). Flushed after
    every test so channels/keys don't leak between tests. Requesting
    this fixture is what makes a test need a live Redis, same convention
    as `arq_redis`."""
    from app.services.games.realtime import get_realtime_redis

    client = get_realtime_redis(settings.REDIS_URL_TEST)
    yield client
    await client.flushdb()
    await client.aclose()


@pytest_asyncio.fixture
async def client(db):
    """The default HTTP client: real app, real routes, **no Redis**.

    `get_arq_redis` is overridden to None, which is exactly what the app does
    for real when Redis is unreachable at startup — `safe_enqueue` no-ops with
    a logged warning instead of raising (see app/main.py's lifespan, and
    test_redis_resilience.py, which proves every enqueue path survives it).

    Use this for everything. A role guard, a 404, or a payment confirmation
    should never need a message broker to test. Five tests genuinely assert a
    job was queued; those use `arq_client` instead.
    """
    async def _override_get_db():
        yield db

    async def _override_get_arq_redis():
        return None

    async def _override_get_realtime_redis():
        return None

    app.dependency_overrides[get_db] = _override_get_db
    app.dependency_overrides[get_arq_redis] = _override_get_arq_redis
    app.dependency_overrides[get_realtime_redis_dep] = _override_get_realtime_redis
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as c:
        yield c
    app.dependency_overrides.clear()


@pytest_asyncio.fixture
async def arq_client(db, arq_redis):
    """`client`, but wired to a real ARQ pool — for the handful of tests that
    assert a job actually landed on the queue. Take `arq_redis` alongside it to
    inspect `arq:queue`. **Requires a running Redis**; prefer `client`."""
    async def _override_get_db():
        yield db

    async def _override_get_arq_redis():
        return arq_redis

    app.dependency_overrides[get_db] = _override_get_db
    app.dependency_overrides[get_arq_redis] = _override_get_arq_redis
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as c:
        yield c
    app.dependency_overrides.clear()


@pytest_asyncio.fixture
async def realtime_client(db, realtime_redis):
    """`client`, but wired to a real live-games broadcast connection — for
    the handful of tests that assert a WS message actually got published.
    Take `realtime_redis` alongside it to subscribe and inspect what went
    out. **Requires a running Redis**; prefer `client`."""
    async def _override_get_db():
        yield db

    async def _override_get_arq_redis():
        return None

    async def _override_get_realtime_redis():
        return realtime_redis

    app.dependency_overrides[get_db] = _override_get_db
    app.dependency_overrides[get_arq_redis] = _override_get_arq_redis
    app.dependency_overrides[get_realtime_redis_dep] = _override_get_realtime_redis
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as c:
        yield c
    app.dependency_overrides.clear()
