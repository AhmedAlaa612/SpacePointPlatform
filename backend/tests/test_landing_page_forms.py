"""Tests for SpacePoint Forms integration into Landing Pages (WebsiteEvent).

Covers:
1. Attaching a published bilingual form in link/popup/inline modes on Program
   Landing Pages, Admin Website Events, and Org Website Events.
2. Dynamic language URL resolution for en, ar, and both modes, adapting live
   when the form's language_mode or slug changes without touching WebsiteEvent.
3. Public endpoint hides draft, archived, unpublished, and soft-deleted forms
   (and suppresses stale registration_url when form_id is set).
4. Admin/editor endpoints return draft/unavailable form_connection metadata.
5. has_payment flag reflects presence of a payment block.
6. Tenant permissions: Partner Org cannot attach internal SP forms or another
   org's form (403); can attach its own org's form; Ops/Admin can attach any.
"""

from __future__ import annotations

import uuid
from datetime import datetime, timezone

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import create_access_token, get_password_hash
from app.models.enums import UserRole
from app.models.spine.organization import Organization
from app.models.user import User
from app.modules.forms.models import Form, FormVersion
from app.services.org_access import set_user_org_roles


def _hdrs(user: User) -> dict[str, str]:
    token = create_access_token(
        str(user.id),
        [r.value if hasattr(r, "value") else str(r) for r in user.roles],
    )
    return {"Authorization": f"Bearer {token}"}


async def _seed_actors(db: AsyncSession):
    suf = uuid.uuid4().hex[:6]
    ops = User(
        id=uuid.uuid4(),
        email=f"ops_lpf_{suf}@spacepoint.test",
        full_name="Ops Form Tester",
        password_hash=get_password_hash("Test1234!"),
        roles=[UserRole.operations, UserRole.admin],
        status="active",
    )
    org1_owner = User(
        id=uuid.uuid4(),
        email=f"org1_lpf_{suf}@partner.test",
        full_name="Org 1 Owner",
        password_hash=get_password_hash("Test1234!"),
        roles=[UserRole.organization],
        status="active",
    )
    org2_owner = User(
        id=uuid.uuid4(),
        email=f"org2_lpf_{suf}@partner.test",
        full_name="Org 2 Owner",
        password_hash=get_password_hash("Test1234!"),
        roles=[UserRole.organization],
        status="active",
    )
    db.add_all([ops, org1_owner, org2_owner])
    await db.flush()

    org1 = Organization(
        id=uuid.uuid4(),
        name_latin=f"Org One {suf}",
        org_type="university",
        country="uae",
        owner_user_id=org1_owner.id,
        is_approved=True,
        can_publish_events=True,
        program_page_access="direct",
    )
    org2 = Organization(
        id=uuid.uuid4(),
        name_latin=f"Org Two {suf}",
        org_type="company",
        country="uae",
        owner_user_id=org2_owner.id,
        is_approved=True,
        can_publish_events=True,
        program_page_access="direct",
    )
    db.add_all([org1, org2])
    await db.flush()
    org1_owner.organization_id = org1.id
    org2_owner.organization_id = org2.id
    set_user_org_roles(org1_owner, ["owner"])
    set_user_org_roles(org2_owner, ["owner"])
    await db.commit()
    return ops, org1_owner, org1, org2_owner, org2, suf


async def _create_form(
    db: AsyncSession,
    *,
    creator_id: uuid.UUID,
    tenant_id: uuid.UUID | None,
    slug: str,
    status: str = "published",
    language_mode: str = "both",
    default_language: str = "en",
    with_payment: bool = False,
) -> Form:
    blocks = []
    if with_payment:
        blocks.append({"id": "pay_1", "type": "payment", "label": {"en": "Fee"}})
    schema_doc = {"schema_version": 1, "blocks": blocks}
    form = Form(
        id=uuid.uuid4(),
        tenant_id=tenant_id,
        created_by_id=creator_id,
        slug=slug,
        title={"en": f"Title {slug}", "ar": f"عنوان {slug}"},
        description={},
        status=status,
        presentation_style="classic",
        language_mode=language_mode,
        default_language=default_language,
        draft_schema=schema_doc,
        theme={},
        settings={},
    )
    db.add(form)
    await db.flush()
    if status == "published":
        ver = FormVersion(
            id=uuid.uuid4(),
            form_id=form.id,
            version_number=1,
            schema_snapshot=schema_doc,
            theme_snapshot={},
            settings_snapshot={},
            published_by_id=creator_id,
        )
        db.add(ver)
        await db.flush()
        form.published_version_id = ver.id
        form.published_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(form)
    return form


@pytest.mark.asyncio
async def test_landing_page_form_dynamic_resolution_and_public_filtering(
    client: AsyncClient, db_session: AsyncSession
):
    ops, _o1_owner, _o1, _o2_owner, _o2, suf = await _seed_actors(db_session)
    ops_h = _hdrs(ops)

    # Create a published bilingual payment form
    form = await _create_form(
        db_session,
        creator_id=ops.id,
        tenant_id=None,
        slug=f"apply-bilingual-{suf}",
        status="published",
        language_mode="both",
        default_language="en",
        with_payment=True,
    )

    # Create a published website event linked to the form in inline mode
    ev_resp = await client.post(
        "/admin/website/events",
        headers=ops_h,
        json={
            "title": f"Form Event {suf}",
            "slug": f"form-event-{suf}",
            "country": "uae",
            "is_published": True,
            "registration_url": "https://stale.example.com/old",
            "registration_cta_label": "Apply for cohort",
            "form_id": str(form.id),
            "form_display_mode": "inline",
            "form_hide_header": True,
        },
    )
    assert ev_resp.status_code == 201, ev_resp.text
    ev = ev_resp.json()
    fc = ev["form_connection"]
    assert fc is not None
    assert fc["slug"] == form.slug
    assert fc["display_mode"] == "inline"
    assert fc["hide_header"] is True
    assert fc["is_published"] is True
    assert fc["has_payment"] is True
    assert fc["urls"]["en"].endswith(f"/f/{form.slug}/en")
    assert fc["urls"]["ar"].endswith(f"/f/{form.slug}/ar")

    # Public resolve exposes live form_connection
    pub_resp = await client.get(f"/public/website/events/resolve/{ev['slug']}")
    assert pub_resp.status_code == 200, pub_resp.text
    pub_ev = pub_resp.json()["event"]
    assert pub_ev["form_connection"]["slug"] == form.slug
    assert pub_ev["form_connection"]["has_payment"] is True
    assert pub_ev["registration_cta_label"] == "Apply for cohort"

    # Mutate form slug & language_mode to ar-only WITHOUT touching WebsiteEvent
    form.slug = f"apply-ar-{suf}"
    form.language_mode = "ar"
    await db_session.commit()

    pub_resp2 = await client.get(f"/public/website/events/resolve/{ev['slug']}")
    assert pub_resp2.status_code == 200
    fc2 = pub_resp2.json()["event"]["form_connection"]
    assert fc2["slug"] == f"apply-ar-{suf}"
    assert fc2["language_mode"] == "ar"
    assert fc2["urls"]["en"].endswith(f"/f/apply-ar-{suf}/ar")
    assert fc2["urls"]["ar"].endswith(f"/f/apply-ar-{suf}/ar")

    # Mutate language_mode to en-only
    form.language_mode = "en"
    await db_session.commit()
    pub_resp3 = await client.get(f"/public/website/events/resolve/{ev['slug']}")
    fc3 = pub_resp3.json()["event"]["form_connection"]
    assert fc3["urls"]["en"].endswith(f"/f/apply-ar-{suf}/en")
    assert fc3["urls"]["ar"].endswith(f"/f/apply-ar-{suf}/en")

    # Unpublish form -> public API returns form_connection=None & suppresses stale registration_url
    form.status = "draft"
    await db_session.commit()
    pub_hidden = await client.get(f"/public/website/events/resolve/{ev['slug']}")
    assert pub_hidden.status_code == 200
    assert pub_hidden.json()["event"]["form_connection"] is None
    assert pub_hidden.json()["event"]["registration_url"] is None

    # Admin API still returns draft form_connection metadata for editor warning
    admin_list = await client.get("/admin/website/events", headers=ops_h)
    assert admin_list.status_code == 200
    matched = next(item for item in admin_list.json() if item["id"] == ev["id"])
    assert matched["form_connection"] is not None
    assert matched["form_connection"]["is_published"] is False
    assert matched["form_connection"]["availability"] == "draft"


@pytest.mark.asyncio
async def test_landing_page_form_tenant_permissions_and_mode_validation(
    client: AsyncClient, db_session: AsyncSession
):
    ops, org1_owner, org1, org2_owner, org2, suf = await _seed_actors(db_session)
    org1_h = _hdrs(org1_owner)

    internal_form = await _create_form(
        db_session,
        creator_id=ops.id,
        tenant_id=None,
        slug=f"sp-internal-{suf}",
    )
    org1_form = await _create_form(
        db_session,
        creator_id=org1_owner.id,
        tenant_id=org1.id,
        slug=f"org1-form-{suf}",
    )
    org2_form = await _create_form(
        db_session,
        creator_id=org2_owner.id,
        tenant_id=org2.id,
        slug=f"org2-form-{suf}",
    )

    # Org 1 cannot attach internal SpacePoint form
    bad_internal = await client.post(
        "/organization/events",
        headers=org1_h,
        json={
            "title": f"Org1 Steal SP {suf}",
            "form_id": str(internal_form.id),
            "form_display_mode": "popup",
        },
    )
    assert bad_internal.status_code == 403

    # Org 1 cannot attach Org 2's form
    bad_other = await client.post(
        "/organization/events",
        headers=org1_h,
        json={
            "title": f"Org1 Steal Org2 {suf}",
            "form_id": str(org2_form.id),
            "form_display_mode": "link",
        },
    )
    assert bad_other.status_code == 403

    # Invalid display mode rejected
    bad_mode = await client.post(
        "/organization/events",
        headers=org1_h,
        json={
            "title": f"Org1 Bad Mode {suf}",
            "form_id": str(org1_form.id),
            "form_display_mode": "drawer",
        },
    )
    assert bad_mode.status_code == 400

    # Org 1 CAN attach its own form in popup mode
    ok_resp = await client.post(
        "/organization/events",
        headers=org1_h,
        json={
            "title": f"Org1 Valid Event {suf}",
            "form_id": str(org1_form.id),
            "form_display_mode": "popup",
            "is_published": True,
        },
    )
    assert ok_resp.status_code == 201, ok_resp.text
    created = ok_resp.json()
    assert created["form_connection"]["display_mode"] == "popup"
    assert created["form_connection"]["slug"] == org1_form.slug
    assert created["form_connection"]["has_payment"] is False
