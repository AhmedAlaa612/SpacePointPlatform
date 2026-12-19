"""End-to-end tests for Unified Independent Contractor Agreements (SP-ICA-YYYY-NNN)."""

from __future__ import annotations

import base64
import io
import uuid

import pytest
from httpx import AsyncClient
from PIL import Image
from pypdf import PdfReader
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import create_access_token, get_password_hash
from app.models.contractor_agreement import ContractorAgreement
from app.models.enums import UserRole
from app.models.sales.partner import SalesPartnerProfile
from app.models.user import User
from app.models.website_estimator import WebsiteEstimatorProgram
from app.services import storage


def _make_sample_sig_b64() -> str:
    buf = io.BytesIO()
    Image.new("RGBA", (80, 30), (20, 20, 20, 255)).save(buf, format="PNG")
    return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode()


_SAMPLE_SIG_B64 = _make_sample_sig_b64()


def _hdrs(user: User) -> dict[str, str]:
    roles = [r.value if hasattr(r, "value") else str(r) for r in (user.roles or [])]
    return {"Authorization": f"Bearer {create_access_token(str(user.id), roles)}"}


@pytest.mark.asyncio
async def test_ica_issuance_soft_gate_signing_and_schedule_reslicing(
    client: AsyncClient, db: AsyncSession
):
    suf = uuid.uuid4().hex[:6]
    admin = User(
        id=uuid.uuid4(),
        email=f"ops_ica_{suf}@spacepoint.test",
        full_name="Ops Reviewer",
        password_hash=get_password_hash("Test1234!"),
        roles=[UserRole.operations, UserRole.admin],
        status="active",
    )
    applicant = User(
        id=uuid.uuid4(),
        email=f"cand_ica_{suf}@spacepoint-partner.ae",
        full_name="Layla Al Suwaidi",
        password_hash=get_password_hash("Test1234!"),
        roles=[UserRole.student],
        status="active",
    )
    prog = WebsiteEstimatorProgram(
        id=uuid.uuid4(),
        slug=f"ica-prog-{suf}",
        name="SatKit School Bundle",
        tagline="School SatKit program",
        duration="4 hours",
        basis="Per cohort",
        pricing_mode="fixed_cohort",
        base_price=8000,
        is_active=True,
        show_in_sales=True,
    )
    db.add_all([admin, applicant, prog])
    await db.flush()

    admin_h = _hdrs(admin)
    app_h = _hdrs(applicant)
    app_id = applicant.id
    prog_id = prog.id

    # Seed pool lead for gate test
    pool_res = await client.post(
        "/sales/admin/leads",
        headers=admin_h,
        json={
            "org_name": f"Emirates STEM Academy {suf}",
            "org_type": "School / School Group",
            "country": "UAE",
            "offering_ids": [str(prog_id)],
            "estimated_value_aed": 15000,
            "priority": "A",
            "is_anonymized_in_pool": True,
        },
    )
    assert pool_res.status_code == 201
    pool_lead_id = pool_res.json()["id"]

    # Public application via shared /apply/bd_partner -> admin sends to BD onboarding
    pub_email = f"pub_bd_{suf}@spacepoint-partner.ae"
    pub_app = await client.post(
        "/apply/bd_partner",
        data={
            "full_name": "Tariq Public BD",
            "email": pub_email,
            "password": "Password123!",
            "country": "AE",
        },
    )
    assert pub_app.status_code == 201
    apps_list = (
        await client.get("/admin/applications", headers=admin_h, params={"role": "bd_partner"})
    ).json()
    pub_app_id = next(a["id"] for a in apps_list if a["email"] == pub_email)
    onboard_res = await client.post(
        f"/admin/applications/{pub_app_id}/onboard",
        headers=admin_h,
        json={"admin_notes": "Good school network"},
    )
    assert onboard_res.status_code == 200
    assert onboard_res.json()["detail"] == "onboarding"

    # Complete onboarding & submit (for Layla)
    apply_res = await client.post(
        "/sales/onboarding/apply",
        headers=app_h,
        json={"country": "UAE"},
    )
    assert apply_res.status_code == 200
    for it in apply_res.json()["onboarding"]["items"]:
        payload = (
            {"answers": {"q1": 1, "q2": 1, "q3": 1}}
            if it["item_type"] == "quiz"
            else {"url": "https://example.com/intro"}
            if it["item_type"] == "upload"
            else {}
        )
        r = await client.post(
            f"/sales/onboarding/items/{it['id']}/complete",
            headers=app_h,
            json=payload,
        )
        assert r.status_code == 200
    assert (await client.post("/sales/onboarding/submit", headers=app_h)).status_code == 200

    # Admin approves -> auto-issues SP-ICA-YYYY-NNN with Schedule A only
    rev = await client.post(
        f"/sales/admin/applicants/{app_id}/review",
        headers=admin_h,
        json={"decision": "approved"},
    )
    assert rev.status_code == 200

    updated_user = await db.get(User, app_id)
    assert updated_user is not None
    await db.refresh(updated_user)
    partner_h = _hdrs(updated_user)

    # Check active agreement
    ag_res = await client.get("/contractor-agreements/me", headers=partner_h)
    assert ag_res.status_code == 200
    ag = ag_res.json()
    assert ag is not None
    assert ag["ref_number"].startswith("SP-ICA-")
    assert ag["schedules"] == ["A"]
    assert ag["status"] == "pending_signature"
    assert ag["details_complete"] is False

    # Inspect stored PDF bytes: Schedule A present, Schedule B excluded
    ag_row = await db.get(ContractorAgreement, uuid.UUID(ag["id"]))
    assert ag_row is not None and ag_row.unsigned_pdf_path
    unsigned_bytes = await storage.download_file("contracts", ag_row.unsigned_pdf_path)
    unsigned_text = "\n".join(p.extract_text() or "" for p in PdfReader(io.BytesIO(unsigned_bytes)).pages)
    assert "A1. Services" in unsigned_text
    assert "B1. Services" not in unsigned_text
    assert ag["ref_number"] in unsigned_text

    # Overview reports gated
    ov_res = await client.get("/sales/overview", headers=partner_h)
    assert ov_res.status_code == 200
    assert ov_res.json()["can_claim_or_submit"] is False
    assert ov_res.json()["agreement_signed"] is False

    # Soft gate blocks both lead submission and pool request (403)
    sub_blocked = await client.post(
        "/sales/leads/submit",
        headers=partner_h,
        json={
            "org_name": f"Blocked Academy {suf}",
            "org_type": "School / School Group",
            "country": "UAE",
            "offering_ids": [str(prog_id)],
            "track_key": "active_bd",
            "existing_connection": "Direct",
            "business_case": "Testing soft gate before agreement signature.",
            "estimated_value_aed": 12000,
        },
    )
    assert sub_blocked.status_code == 403

    req_blocked = await client.post(
        f"/sales/pool/{pool_lead_id}/request",
        headers=partner_h,
        json={"track_key": "active_bd"},
    )
    assert req_blocked.status_code == 403

    # Cannot sign before legal details are filled
    sign_early = await client.post(
        "/contractor-agreements/me/sign",
        headers=partner_h,
        json={"signature_data": _SAMPLE_SIG_B64},
    )
    assert sign_early.status_code == 422

    # Save legal details -> re-renders PDF without leftover brackets
    det_res = await client.put(
        "/contractor-agreements/me/details",
        headers=partner_h,
        json={
            "full_legal_name": "Layla Mohamed Al Suwaidi",
            "nationality": "UAE",
            "id_type": "emirates_id",
            "id_number": "784-1999-5551234-1",
            "residential_address": "University City, Sharjah",
            "country": "United Arab Emirates",
            "mobile": "+971509998877",
            "photo_consent": True,
        },
    )
    assert det_res.status_code == 200
    assert det_res.json()["details_complete"] is True

    # Cannot sign before required UAE documents are uploaded
    sign_no_docs = await client.post(
        "/contractor-agreements/me/sign",
        headers=partner_h,
        json={"signature_data": _SAMPLE_SIG_B64},
    )
    assert sign_no_docs.status_code == 422

    # Upload required UAE documents (including slash in doc_type to verify sanitized storage path)
    for req_doc in (
        "Passport / Emirates ID",
        "Freelance Permit / Trade License",
        "Proof of Non-SpacePoint Residence",
    ):
        up_doc = await client.post(
            "/instructors/documents",
            headers=partner_h,
            params={"document_type": req_doc},
            files={"file": ("doc.pdf", b"%PDF-1.4\n%test\n", "application/pdf")},
        )
        assert up_doc.status_code in (200, 201)

    # Sign agreement -> syncs SalesPartnerProfile, but admin compliance verification is still required
    sign_res = await client.post(
        "/contractor-agreements/me/sign",
        headers=partner_h,
        json={"signature_data": _SAMPLE_SIG_B64},
    )
    assert sign_res.status_code == 200
    assert sign_res.json()["status"] == "signed"
    assert sign_res.json()["signed_pdf_url"]

    prof_row = await db.get(SalesPartnerProfile, app_id)
    assert prof_row is not None
    await db.refresh(prof_row)
    assert prof_row.agreement_signed_at is not None

    # Compliance docs (Passport/EID + Freelance Permit + Residence proof) must be verified
    assert (
        await client.post(
            "/sales/leads/submit",
            headers=partner_h,
            json={
                "org_name": f"Awaiting Docs Academy {suf}",
                "org_type": "School / School Group",
                "country": "UAE",
                "offering_ids": [str(prog_id)],
                "track_key": "active_bd",
                "existing_connection": "Principal contact",
                "business_case": "Testing mandatory compliance verification gate.",
                "estimated_value_aed": 22000,
            },
        )
    ).status_code == 403

    patch_comp = await client.patch(
        f"/contractor-agreements/admin/{ag['id']}/compliance",
        headers=admin_h,
        json={
            "checks": [
                {"key": "passport_eid", "received": True},
                {"key": "freelance_permit", "received": True},
                {"key": "residence_proof", "received": True},
            ]
        },
    )
    assert patch_comp.status_code == 200

    # Now lead submission succeeds
    sub_ok = await client.post(
        "/sales/leads/submit",
        headers=partner_h,
        json={
            "org_name": f"Unlocked Academy {suf}",
            "org_type": "School / School Group",
            "country": "UAE",
            "offering_ids": [str(prog_id)],
            "track_key": "active_bd",
            "existing_connection": "Principal contact",
            "business_case": "Partner agreement signed & docs verified; school wants Q1 pilot.",
            "estimated_value_aed": 22000,
        },
    )
    assert sub_ok.status_code == 200

    # Admin issues upgraded Schedule A + B agreement -> supersedes old one (preserves compliance)
    reissue = await client.post(
        f"/contractor-agreements/admin/user/{app_id}/issue",
        headers=admin_h,
        json={"schedules": ["A", "B"]},
    )
    assert reissue.status_code == 200
    new_ag = reissue.json()
    assert new_ag["ref_number"] != ag["ref_number"]
    assert new_ag["schedules"] == ["A", "B"]

    old_ag_row = await db.get(ContractorAgreement, uuid.UUID(ag["id"]))
    assert old_ag_row is not None
    await db.refresh(old_ag_row)
    assert old_ag_row.status == "superseded"

    new_ag_row = await db.get(ContractorAgreement, uuid.UUID(new_ag["id"]))
    assert new_ag_row is not None and new_ag_row.unsigned_pdf_path
    both_bytes = await storage.download_file("contracts", new_ag_row.unsigned_pdf_path)
    both_text = "\n".join(p.extract_text() or "" for p in PdfReader(io.BytesIO(both_bytes)).pages)
    assert "A1. Services" in both_text
    assert "B1. Services" in both_text
    assert "784-1999-5551234-1" in both_text

    # Before signing re-issued agreement, pool request is blocked; after signing it succeeds
    assert (
        await client.post(
            f"/sales/pool/{pool_lead_id}/request",
            headers=partner_h,
            json={"track_key": "active_bd"},
        )
    ).status_code == 403

    assert (
        await client.post(
            "/contractor-agreements/me/sign",
            headers=partner_h,
            json={"signature_data": _SAMPLE_SIG_B64},
        )
    ).status_code == 200

    req_ok = await client.post(
        f"/sales/pool/{pool_lead_id}/request",
        headers=partner_h,
        json={"track_key": "active_bd"},
    )
    assert req_ok.status_code == 200
