"""Unified Independent Contractor Agreement lifecycle & compliance verification."""

from __future__ import annotations

import uuid
from datetime import date, datetime, timezone
from typing import Any

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.contractor_agreement import (
    ContractorAgreement,
    ContractorAgreementRefCounter,
)
from app.models.instructors.instructor_document import InstructorDocument
from app.models.instructors.instructor_profile import InstructorProfile
from app.models.sales.partner import SalesPartnerProfile
from app.models.user import User
from app.schemas.contractor_agreements import (
    AdminContractorAgreementBundleOut,
    ComplianceRequirementItemOut,
    ContractorAgreementDetailsIn,
    ContractorAgreementOut,
    PartnerDocumentRequirementOut,
    VaultDocumentOut,
)
from app.services import storage
from app.services.documents.contractor_agreement import (
    COMPLIANCE_TABLE_KEYS,
    generate_contractor_agreement_pdf,
)
from app.services.notification import create_notification

CONTRACTS_BUCKET = "contracts"

COMPLIANCE_REQUIREMENTS: list[dict[str, str]] = [
    {
        "key": "passport_eid",
        "label": "Copy of passport, and Emirates ID if UAE-based",
        "required_for": "All",
    },
    {
        "key": "freelance_permit",
        "label": "Valid freelance permit or trade license verified",
        "required_for": "All",
    },
    {
        "key": "residence_proof",
        "label": "Proof residence status is not sponsored by SpacePoint (UAE-based)",
        "required_for": "All",
    },
    {
        "key": "vat_certificate",
        "label": "VAT registration certificate, if registered",
        "required_for": "All",
    },
    {
        "key": "good_conduct",
        "label": "Good conduct certificate (police clearance)",
        "required_for": "Schedule B",
    },
    {
        "key": "safeguarding_briefing",
        "label": "Safeguarding and kit safety briefing completed",
        "required_for": "Schedule B",
    },
]


def _details_complete(ag: ContractorAgreement) -> bool:
    return all(
        [
            bool((ag.full_legal_name or "").strip()),
            bool((ag.nationality or "").strip()),
            ag.id_type in ("passport", "emirates_id"),
            bool((ag.id_number or "").strip()),
            bool((ag.residential_address or "").strip()),
            bool((ag.country or "").strip()),
            bool((ag.mobile or "").strip()),
            ag.photo_consent is not None,
        ]
    )


async def _allocate_ica_ref_number(db: AsyncSession, *, year: int | None = None) -> str:
    yr = year or date.today().year
    await db.execute(
        pg_insert(ContractorAgreementRefCounter)
        .values(year=yr, last_number=0)
        .on_conflict_do_nothing(index_elements=["year"])
    )
    counter = (
        await db.execute(
            select(ContractorAgreementRefCounter)
            .where(ContractorAgreementRefCounter.year == yr)
            .with_for_update()
        )
    ).scalar_one()
    counter.last_number += 1
    return f"SP-ICA-{yr}-{counter.last_number:03d}"


def _build_compliance_out(ag: ContractorAgreement) -> list[ComplianceRequirementItemOut]:
    checks = ag.compliance_checks or {}
    schedules = set(ag.schedules or [])
    out: list[ComplianceRequirementItemOut] = []
    for item in COMPLIANCE_REQUIREMENTS:
        if item["required_for"] == "Schedule B" and "B" not in schedules:
            continue
        entry = checks.get(item["key"]) or {}
        verified_at = None
        if entry.get("verified_at"):
            try:
                verified_at = datetime.fromisoformat(entry["verified_at"])
            except ValueError:
                verified_at = None
        out.append(
            ComplianceRequirementItemOut(
                key=item["key"],
                label=item["label"],
                required_for=item["required_for"],
                received=bool(entry.get("received")),
                verified_by_name=entry.get("verified_by_name"),
                verified_at=verified_at,
            )
        )
    return out


def _format_required_for_label(
    schedule: str, audience: str, requirement: str
) -> str:
    parts: list[str] = []
    if schedule == "A":
        parts.append("Schedule A")
    elif schedule == "B":
        parts.append("Schedule B")
    else:
        parts.append("All")

    if audience == "uae":
        parts.append("UAE-Based")
    elif audience == "international":
        parts.append("International")

    if requirement == "optional":
        parts.append("Optional")
    return " · ".join(parts)


async def _render_and_store_pdf(
    db: AsyncSession, ag: ContractorAgreement, *, signed: bool = False
) -> str:
    _, visible_docs, _, _ = await _evaluate_partner_docs(db, ag)
    table_docs = [
        {
            "document": d.doc_type,
            "required_for": _format_required_for_label(
                d.schedule, d.audience, d.requirement
            ),
            "received": bool(d.uploaded or d.verified),
        }
        for d in visible_docs
    ]
    pdf_bytes = generate_contractor_agreement_pdf(
        ref_number=ag.ref_number,
        effective_date=ag.effective_date,
        schedules=list(ag.schedules or ["A"]),
        full_legal_name=ag.full_legal_name,
        nationality=ag.nationality,
        id_type=ag.id_type,
        id_number=ag.id_number,
        residential_address=ag.residential_address,
        country=ag.country,
        email=ag.email,
        mobile=ag.mobile,
        photo_consent=ag.photo_consent,
        compliance_checks=ag.compliance_checks or {},
        table_documents=table_docs,
        contractor_signature_b64=ag.signature_data if signed else None,
    )
    suffix = "signed.pdf" if signed else "unsigned.pdf"
    path = f"ica/{ag.user_id}/{ag.id}/{suffix}"
    await storage.upload_to_path(CONTRACTS_BUCKET, path, pdf_bytes, "application/pdf")
    return path


async def refresh_pending_agreement_pdf_if_exists(
    db: AsyncSession, user_id: uuid.UUID
) -> None:
    """Regenerate pending ContractorAgreement PDF when a BD partner uploads/deletes docs.
    No-op for instructors or anyone without an active pending ContractorAgreement.
    """
    ag = await get_active_agreement(db, user_id)
    if ag and ag.status == "pending_signature" and "A" in (ag.schedules or []):
        ag.unsigned_pdf_path = await _render_and_store_pdf(db, ag, signed=False)
        await db.commit()


def _is_uae_country(val: str | None) -> bool:
    if not val:
        return False
    norm = val.strip().lower()
    return norm in {"ae", "uae", "united arab emirates", "u.a.e."}


async def _evaluate_partner_docs(
    db: AsyncSession, ag: ContractorAgreement
) -> tuple[bool, list[PartnerDocumentRequirementOut], bool, list[str]]:
    from app.services.sales.config import get_document_requirements

    user = await db.get(User, ag.user_id)
    country_val = (ag.country or "").strip() or (user.country if user else "") or ""
    is_uae = _is_uae_country(country_val)

    configured = await get_document_requirements(db)
    uploaded_rows = (
        await db.execute(
            select(InstructorDocument.document_type).where(
                InstructorDocument.user_id == ag.user_id
            )
        )
    ).scalars().all()
    uploaded_types = set(uploaded_rows)
    checks = ag.compliance_checks or {}

    active_schedules = {s.upper() for s in (ag.schedules or ["A"])}
    visible: list[PartnerDocumentRequirementOut] = []
    missing_required: list[str] = []
    for item in configured:
        if item.requirement == "hidden" or item.schedule == "B":
            continue
        if item.schedule != "all" and item.schedule not in active_schedules:
            continue
        if item.audience == "uae" and not is_uae:
            continue
        if item.audience == "international" and is_uae:
            continue
        is_uploaded = item.doc_type in uploaded_types
        is_verified = bool((checks.get(item.key) or {}).get("received"))
        doc_label = item.label
        if item.key == "passport_eid" and not is_uae:
            doc_label = "Copy of your passport."
        visible.append(
            PartnerDocumentRequirementOut(
                key=item.key,
                doc_type=item.doc_type,
                label=doc_label,
                requirement=item.requirement,  # type: ignore[arg-type]
                schedule=item.schedule,
                audience=item.audience,
                uploaded=is_uploaded,
                verified=is_verified,
            )
        )
        if item.requirement == "required" and not (is_uploaded or is_verified):
            missing_required.append(item.doc_type)

    return is_uae, visible, len(missing_required) == 0, missing_required


async def _to_out(db: AsyncSession, ag: ContractorAgreement) -> ContractorAgreementOut:
    unsigned_url = (
        await storage.get_signed_url(CONTRACTS_BUCKET, ag.unsigned_pdf_path)
        if ag.unsigned_pdf_path
        else None
    )
    signed_url = (
        await storage.get_signed_url(CONTRACTS_BUCKET, ag.signed_pdf_path)
        if ag.signed_pdf_path
        else None
    )
    is_uae, doc_reqs, req_complete, missing_docs = await _evaluate_partner_docs(db, ag)
    return ContractorAgreementOut(
        id=ag.id,
        user_id=ag.user_id,
        ref_number=ag.ref_number,
        schedules=list(ag.schedules or []),
        status=ag.status,
        effective_date=ag.effective_date,
        full_legal_name=ag.full_legal_name,
        nationality=ag.nationality,
        id_type=ag.id_type,  # type: ignore[arg-type]
        id_number=ag.id_number,
        residential_address=ag.residential_address,
        country=ag.country,
        email=ag.email,
        mobile=ag.mobile,
        photo_consent=ag.photo_consent,
        details_complete=_details_complete(ag),
        is_uae_resident=is_uae,
        document_requirements=doc_reqs,
        required_docs_complete=req_complete,
        missing_required_docs=missing_docs,
        unsigned_pdf_url=unsigned_url,
        signed_pdf_url=signed_url,
        signed_at=ag.signed_at,
        superseded_by_id=ag.superseded_by_id,
        compliance_items=_build_compliance_out(ag),
        created_at=ag.created_at,
        updated_at=ag.updated_at,
    )


async def get_active_agreement(
    db: AsyncSession, user_id: uuid.UUID
) -> ContractorAgreement | None:
    return (
        (
            await db.execute(
                select(ContractorAgreement)
                .where(
                    ContractorAgreement.user_id == user_id,
                    ContractorAgreement.status.in_(["pending_signature", "signed"]),
                )
                .order_by(ContractorAgreement.created_at.desc())
            )
        )
        .scalars()
        .first()
    )


async def issue_contractor_agreement(
    db: AsyncSession,
    user: User,
    schedules: list[str],
    *,
    effective_date: date | None = None,
    issued_by_user_id: uuid.UUID | None = None,
    notify: bool = True,
) -> ContractorAgreement:
    """Issue a new SP-ICA agreement for `user`, superseding any active prior one."""
    norm_schedules = sorted({s.upper() for s in schedules if s.upper() in ("A", "B")})
    if not norm_schedules:
        raise HTTPException(status_code=422, detail="At least one schedule (A or B) is required")

    prior_rows = (
        (
            await db.execute(
                select(ContractorAgreement)
                .where(
                    ContractorAgreement.user_id == user.id,
                    ContractorAgreement.status.in_(["pending_signature", "signed"]),
                )
                .order_by(ContractorAgreement.created_at.desc())
            )
        )
        .scalars()
        .all()
    )
    latest_prior = prior_rows[0] if prior_rows else None

    sales_prof = await db.get(SalesPartnerProfile, user.id)
    inst_prof = await db.get(InstructorProfile, user.id)

    eff_date = effective_date or date.today()
    ref_number = await _allocate_ica_ref_number(db, year=eff_date.year)

    ag = ContractorAgreement(
        id=uuid.uuid4(),
        user_id=user.id,
        ref_number=ref_number,
        schedules=norm_schedules,
        status="pending_signature",
        effective_date=eff_date,
        full_legal_name=(latest_prior.full_legal_name if latest_prior else None) or user.full_name,
        nationality=(
            (latest_prior.nationality if latest_prior else None)
            or (inst_prof.nationality if inst_prof else None)
        ),
        id_type=latest_prior.id_type if latest_prior else None,
        id_number=latest_prior.id_number if latest_prior else None,
        residential_address=latest_prior.residential_address if latest_prior else None,
        country=(
            (latest_prior.country if latest_prior else None)
            or (sales_prof.country if sales_prof else None)
            or user.country
        ),
        email=user.email,
        mobile=(latest_prior.mobile if latest_prior else None) or user.phone,
        photo_consent=latest_prior.photo_consent if latest_prior else None,
        compliance_checks=dict(latest_prior.compliance_checks or {}) if latest_prior else {},
        issued_by_user_id=issued_by_user_id,
    )
    ag.unsigned_pdf_path = await _render_and_store_pdf(db, ag, signed=False)
    db.add(ag)
    await db.flush()

    for old in prior_rows:
        old.status = "superseded"
        old.superseded_by_id = ag.id

    if sales_prof and "A" in norm_schedules:
        sales_prof.agreement_signed_at = None
        sales_prof.signed_agreement_path = None

    if notify:
        sched_txt = " & ".join(f"Schedule {s}" for s in norm_schedules)
        await create_notification(
            db,
            user_id=user.id,
            title="Independent Contractor Agreement Ready",
            body=f"Agreement {ref_number} ({sched_txt}) is ready for your details and signature.",
            type="contractor_agreement_issued",
            link="/partners/documents" if "A" in norm_schedules else "/instructors/personal-documents",
        )

    return ag


async def get_my_agreement_out(
    db: AsyncSession, user: User
) -> ContractorAgreementOut | None:
    ag = await get_active_agreement(db, user.id)
    if not ag:
        return None
    return await _to_out(db, ag)


async def update_my_agreement_details(
    db: AsyncSession, user: User, body: ContractorAgreementDetailsIn
) -> ContractorAgreementOut:
    ag = await get_active_agreement(db, user.id)
    if not ag:
        raise HTTPException(status_code=404, detail="No contractor agreement found")
    if ag.status == "signed":
        raise HTTPException(status_code=400, detail="Signed agreements cannot be edited")

    ag.full_legal_name = body.full_legal_name.strip()
    ag.nationality = body.nationality.strip()
    ag.id_type = body.id_type
    ag.id_number = body.id_number.strip()
    ag.residential_address = body.residential_address.strip()
    ag.country = body.country.strip()
    ag.mobile = body.mobile.strip()
    ag.photo_consent = body.photo_consent

    if not user.phone:
        user.phone = ag.mobile
    if not user.country:
        user.country = ag.country

    ag.unsigned_pdf_path = await _render_and_store_pdf(db, ag, signed=False)
    await db.commit()
    await db.refresh(ag)
    return await _to_out(db, ag)


async def sign_my_agreement(
    db: AsyncSession, user: User, signature_data: str
) -> ContractorAgreementOut:
    ag = await get_active_agreement(db, user.id)
    if not ag:
        raise HTTPException(status_code=404, detail="No contractor agreement found")
    if ag.status == "signed":
        raise HTTPException(status_code=400, detail="Agreement is already signed")
    if not _details_complete(ag):
        raise HTTPException(
            status_code=422,
            detail="Complete all legal identity details and photo consent before signing",
        )
    _, _, req_complete, missing_docs = await _evaluate_partner_docs(db, ag)
    if not req_complete:
        raise HTTPException(
            status_code=422,
            detail=f"Upload all required documents before signing: {', '.join(missing_docs)}",
        )

    ag.signature_data = signature_data
    ag.signed_at = datetime.now(timezone.utc)
    ag.status = "signed"
    ag.signed_pdf_path = await _render_and_store_pdf(db, ag, signed=True)

    if "A" in (ag.schedules or []):
        sales_prof = await db.get(SalesPartnerProfile, user.id)
        if sales_prof:
            sales_prof.agreement_signed_at = ag.signed_at
            sales_prof.signed_agreement_path = ag.signed_pdf_path

    await db.commit()
    await db.refresh(ag)
    return await _to_out(db, ag)


async def update_compliance_checks(
    db: AsyncSession,
    admin_user: User,
    agreement_id: uuid.UUID,
    checks: list[dict[str, Any]],
) -> ContractorAgreementOut:
    ag = await db.get(ContractorAgreement, agreement_id)
    if not ag:
        raise HTTPException(status_code=404, detail="Agreement not found")

    allowed = set(COMPLIANCE_TABLE_KEYS)
    next_map = dict(ag.compliance_checks or {})
    now_iso = datetime.now(timezone.utc).isoformat()
    for item in checks:
        key = item["key"]
        if key not in allowed:
            raise HTTPException(status_code=422, detail=f"Unknown compliance key: {key}")
        next_map[key] = {
            "received": bool(item["received"]),
            "verified_by_id": str(admin_user.id),
            "verified_by_name": admin_user.full_name,
            "verified_at": now_iso,
        }
    ag.compliance_checks = next_map

    if ag.status == "pending_signature":
        ag.unsigned_pdf_path = await _render_and_store_pdf(db, ag, signed=False)
    elif ag.status == "signed":
        ag.signed_pdf_path = await _render_and_store_pdf(db, ag, signed=True)

    await db.commit()
    await db.refresh(ag)
    return await _to_out(db, ag)


async def get_admin_user_agreement_bundle(
    db: AsyncSession, user_id: uuid.UUID
) -> AdminContractorAgreementBundleOut:
    user = await db.get(User, user_id)
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    all_rows = (
        (
            await db.execute(
                select(ContractorAgreement)
                .where(ContractorAgreement.user_id == user_id)
                .order_by(ContractorAgreement.created_at.desc())
            )
        )
        .scalars()
        .all()
    )
    active = next((r for r in all_rows if r.status in ("pending_signature", "signed")), None)
    docs = (
        (
            await db.execute(
                select(InstructorDocument)
                .where(InstructorDocument.user_id == user_id)
                .order_by(InstructorDocument.uploaded_at.desc())
            )
        )
        .scalars()
        .all()
    )
    vault_out = [
        VaultDocumentOut(
            id=d.id,
            document_type=d.document_type,
            file_url=await storage.resolve_url(d.bucket, d.file_path, d.file_url),
            uploaded_at=d.uploaded_at,
        )
        for d in docs
    ]
    return AdminContractorAgreementBundleOut(
        user_id=user.id,
        full_name=user.full_name,
        email=user.email,
        roles=[r.value if hasattr(r, "value") else str(r) for r in (user.roles or [])],
        active_agreement=await _to_out(db, active) if active else None,
        history=[await _to_out(db, r) for r in all_rows],
        vault_documents=vault_out,
    )


async def evaluate_partner_gate(
    db: AsyncSession, partner_user: User
) -> tuple[bool, str | None, ContractorAgreement | None]:
    """Return `(can_claim_or_submit, gate_reason, active_agreement)`."""
    prof = await db.get(SalesPartnerProfile, partner_user.id)
    if prof and prof.partner_status != "active":
        return False, "Partner account is not active.", None

    ag = await get_active_agreement(db, partner_user.id)

    signed_via_ica = (
        ag is not None and ag.status == "signed" and "A" in (ag.schedules or [])
    )
    signed_via_legacy_flag = (
        ag is None and prof is not None and prof.agreement_signed_at is not None
    )
    if not signed_via_ica and not signed_via_legacy_flag:
        return (
            False,
            "Please complete your legal details and sign your Independent Contractor Agreement to activate your account",
            ag,
        )

    if ag is not None:
        checks = ag.compliance_checks or {}
        required_keys = ["passport_eid", "freelance_permit"]
        country_str = (ag.country or (prof.country if prof else None) or "").lower()
        if "uae" in country_str or "emirates" in country_str:
            required_keys.append("residence_proof")
        missing = [k for k in required_keys if not bool((checks.get(k) or {}).get("received"))]
        if missing:
            return (
                False,
                "Required compliance documents (Passport/EID and Freelance Permit) must be uploaded and verified by SpacePoint before you can submit leads or request assignments.",
                ag,
            )

    return True, None, ag


async def assert_partner_can_claim_or_submit(
    db: AsyncSession, partner_user: User
) -> None:
    allowed, reason, _ = await evaluate_partner_gate(db, partner_user)
    if not allowed:
        raise HTTPException(
            status_code=403,
            detail=reason or "Agreement signature required before claiming or submitting leads",
        )
