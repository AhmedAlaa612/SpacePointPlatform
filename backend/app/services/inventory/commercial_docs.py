"""Commercial Documents service (M3): Quotations, Tax Invoices & Payment Receipts."""

from __future__ import annotations

import uuid
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal

from pathlib import Path
from fastapi import HTTPException
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.inventory.commercial_document import (
    CommercialDocument,
    CommercialDocumentLine,
)
from app.models.inventory.item import Item
from app.models.spine.contact import Contact
from app.models.spine.organization import Organization
from app.models.website_newsletter import WebsiteLead
from app.schemas.inventory.commercial_docs import (
    CommercialDocDetailOut,
    CommercialDocLineOut,
    CommercialDocOut,
    CommercialSettingsOut,
)
from app.services import storage
from app.services.documents.commercial_pdf import render_commercial_pdf
from app.services.inventory.clients import promote_contact_to_client
from app.services.settings import get_portal_setting, set_portal_setting

BRANDING_BUCKET = "instructor-documents"
STAMP_PATH = "settings/company_stamp.png"
COMMERCIAL_SIGNATURE_PATH = "settings/commercial_signature.png"
LEGACY_SIGNATURE_PATH = "settings/admin_signature.png"
MAX_ASSET_BYTES = 5 * 1024 * 1024
ALLOWED_IMAGE_TYPES = {"image/png", "image/jpeg", "image/webp"}

DEFAULT_INVOICE_TERMS_FULL = (
    "1. Ownership of Materials\n"
    "All course materials, including training manuals, presentations, notes, exercises, quizzes, videos, and any supplementary content provided during the program are the exclusive property of SpacePoint FZC unless otherwise specified. All intellectual property rights remain with SpacePoint.\n\n"
    "2. Usage Rights\n"
    "Participants are granted a non-exclusive, non-transferable, limited license to use course materials for personal, non-commercial educational purposes only.\n\n"
    "3. Prohibited Use\n"
    "Course materials may not be copied, modified, distributed, republished, broadcasted, or used to conduct any external workshops or training without prior written consent from SpacePoint.\n\n"
    "4. Intellectual Property Protection\n"
    "Participants must not attempt to reverse-engineer, reproduce, or exploit the educational kits or materials in any unauthorized manner. SpacePoint retains all rights therein.\n\n"
    "5. Copyright Notice\n"
    "All materials provided are protected under UAE copyright law.\n\n"
    "6. Infringement Reporting\n"
    "Any suspected misuse of SpacePoint materials should be reported to info@spacepoint.ae.\n\n"
    "7. Remedies for Breach\n"
    "In case of breach of these terms, SpacePoint reserves the right to terminate access to services, seek legal remedies, and withhold further materials, without refund.\n\n"
    "8. Payment Terms\n"
    "Payment is due within 30 calendar days from the date of invoice. In the event of delayed or unpaid invoices, SpacePoint reserves the right to suspend services, withhold further deliverables, and pursue recovery of the outstanding amount and any actual legally recoverable collection costs.\n\n"
    "9. Maintenance\n"
    "Maintenance is not included in this invoice. Should the SatKit be damaged due to misuse or accident during the workshop, any repair or replacement shall be invoiced separately based on pricing from SpacePoint's document ID \"SPACE.-GO-WT-SatKit-V1-EN\".\n\n"
    "10. Cancellation\n"
    "Workshops may be cancelled without charge if written notice is received at least 14 days before the scheduled date. If {client_name} cancels after the workshop has commenced, a cancellation fee of 50% of the full fee or the value of delivered portions (whichever is higher) will apply.\n\n"
    "11. Rescheduling\n"
    "Rescheduling is permitted without charge if notice is provided at least 72 hours before the scheduled session. Rescheduling requests made within 72 hours of the scheduled session will be subject to a 10% rescheduling fee to cover administrative and scheduling costs.\n\n"
    "12. Refunds and Adjustments\n"
    "Approved refunds or adjustments will be processed within 15 business days from notice and issued in the original method of payment unless agreed otherwise.\n\n"
    "13. Force Majeure\n"
    "Neither party shall be liable for delays or failures caused by events beyond their reasonable control, including but not limited to acts of God, natural disasters, or governmental restrictions. In such cases, both parties will endeavor to reschedule or mutually agree on cancellation without penalties.\n\n"
    "14. Amendments\n"
    "Any amendments to these terms and conditions must be made in writing and signed by authorized representatives of both parties.\n\n"
    "15. Limitation of Liability\n"
    "SpacePoint shall not be liable for indirect or consequential losses. For sessions involving SatKits, liability is limited to replacement of defective kits. Total liability shall not exceed the fees paid by {client_name} under this invoice.\n\n"
    "16. Indemnification\n"
    "a. {client_name} agrees to indemnify and hold harmless SpacePoint from claims arising from its own actions during the course.\n"
    "b. SpacePoint agrees to indemnify {client_name} for claims arising from SpacePoint's negligence or misconduct.\n\n"
    "17. Dispute Resolution\n"
    "Disputes shall first be addressed through amicable negotiations. If unresolved, the matter shall be referred to mediation by a mutually agreed neutral mediator. Should mediation fail, the dispute shall be submitted to final and binding arbitration administered by the Abu Dhabi Commercial Conciliation and Arbitration Centre (ADCCAC), in accordance with its rules. The seat of arbitration shall be Abu Dhabi, and proceedings will be conducted in English unless otherwise agreed. The governing law shall be the laws of the United Arab Emirates."
)

DEFAULT_ISSUER_SETTINGS = {
    "company_name": "SpacePoint FZC",
    "trn": "105112662900003",
    "address": "Block B -B45-111, SRTIP\nSharjah, United Arab Emirates",
    "email": "info@spacepoint.ae",
    "signatory_name": "Abdullah Alsalmani",
    "signatory_title": "CEO & Co-Founder",
    "bank_name": "WIO Bank",
    "bank_account_holder": "SPACEPOINT FZC",
    "bank_iban": "AE080860000009500271494",
    "bank_account_number": "9500271494",
    "bank_swift": "WIOBAEADXXX",
    "default_quotation_intro": "We thank you for your trust in SpacePoint's educational STEM programs. Please find attached our quotation below.",
    "default_quotation_payment_terms": "Full payment due within 30 days from the date of invoice (to be issued upon service confirmation and acceptance of quotation).",
    "default_quotation_terms": (
        "This quotation is subject to SpacePoint's Terms & Conditions, which will be attached to the invoice upon acceptance. "
        "These cover intellectual property, usage, payment, rescheduling, liability, and dispute resolution.\n\n"
        "To confirm your acceptance of this quotation and proceed with booking, please reply via email or provide a signed purchase order referencing this quotation."
    ),
    "default_invoice_intro": "We thank you for your trust in SpacePoint's educational STEM programs. Please find below our invoice.",
    "default_invoice_payment_terms": "A 50% upfront payment is due by the due date specified on this invoice, with the remaining 50% payable within 30 days of delivery.",
    "default_invoice_terms": DEFAULT_INVOICE_TERMS_FULL,
    "default_receipt_intro": "We thank you for your trust in SpacePoint FZC. We confirm receipt of payment as detailed below.",
}

_SETTING_KEYS = {field: f"commercial_{field}" for field in DEFAULT_ISSUER_SETTINGS}
_SETTING_STAMP_URL = "commercial_stamp_url"
_SETTING_SIG_URL = "commercial_signature_url"

_PREFIX_BY_TYPE = {
    "quotation": "SP-QTN-",
    "invoice": "SP-INV-",
    "receipt": "SP-RCP-",
}


def _q2(val: Decimal | float | int | str) -> Decimal:
    return Decimal(str(val or 0)).quantize(Decimal("0.01"))


def _clean_opt(val: str | None) -> str | None:
    if val is None:
        return None
    s = val.strip()
    return s or None


async def _resolve_asset_url(bucket: str, path: str, fallback_url: str | None) -> str | None:
    if not fallback_url:
        return None
    try:
        return await storage.resolve_url(bucket, path)
    except Exception:
        return fallback_url


async def _download_optional_asset(bucket: str, path: str) -> bytes | None:
    try:
        data = await storage.download_file(bucket, path)
        return data if data else None
    except Exception:
        return None


async def get_commercial_settings(db: AsyncSession) -> CommercialSettingsOut:
    values: dict[str, str] = {}
    for field, key in _SETTING_KEYS.items():
        values[field] = await get_portal_setting(db, key, DEFAULT_ISSUER_SETTINGS[field])

    stamp_raw = await get_portal_setting(db, _SETTING_STAMP_URL, "")
    sig_raw = await get_portal_setting(db, _SETTING_SIG_URL, "")
    if not sig_raw:
        sig_raw = await get_portal_setting(db, "admin_signature_url", "")
        sig_path = LEGACY_SIGNATURE_PATH
    else:
        sig_path = COMMERCIAL_SIGNATURE_PATH

    stamp_url = await _resolve_asset_url(BRANDING_BUCKET, STAMP_PATH, stamp_raw.strip() or None)
    sig_url = await _resolve_asset_url(BRANDING_BUCKET, sig_path, sig_raw.strip() or None)

    return CommercialSettingsOut(
        **values,
        stamp_url=stamp_url,
        signature_url=sig_url,
    )


async def update_commercial_settings(db: AsyncSession, data: dict) -> CommercialSettingsOut:
    for field, val in data.items():
        if field in _SETTING_KEYS and val is not None:
            await set_portal_setting(db, _SETTING_KEYS[field], str(val).strip())
    await db.commit()
    return await get_commercial_settings(db)


async def upload_commercial_branding_asset(
    db: AsyncSession, *, kind: str, data: bytes, content_type: str | None
) -> CommercialSettingsOut:
    if not data or len(data) > MAX_ASSET_BYTES:
        raise HTTPException(400, detail="Image must be non-empty and under 5 MB")
    if content_type and content_type.lower() not in ALLOWED_IMAGE_TYPES:
        raise HTTPException(400, detail="Only PNG, JPEG, or WebP images are allowed")

    path = STAMP_PATH if kind == "stamp" else COMMERCIAL_SIGNATURE_PATH
    setting_key = _SETTING_STAMP_URL if kind == "stamp" else _SETTING_SIG_URL
    url = await storage.upload_file(BRANDING_BUCKET, path, data, content_type or "image/png")
    await set_portal_setting(db, setting_key, url)
    await db.commit()
    return await get_commercial_settings(db)


async def delete_commercial_branding_asset(db: AsyncSession, *, kind: str) -> CommercialSettingsOut:
    path = STAMP_PATH if kind == "stamp" else COMMERCIAL_SIGNATURE_PATH
    setting_key = _SETTING_STAMP_URL if kind == "stamp" else _SETTING_SIG_URL
    try:
        await storage.delete_file(BRANDING_BUCKET, path)
    except Exception:
        pass
    await set_portal_setting(db, setting_key, "")
    await db.commit()
    return await get_commercial_settings(db)


async def _next_doc_number(
    db: AsyncSession, doc_type: str, issue_date: date | None = None
) -> str:
    prefix = _PREFIX_BY_TYPE.get(doc_type, "SP-DOC-")
    ref_date = issue_date or date.today()
    month_prefix = f"{prefix}{ref_date.strftime('%y%m')}-"
    existing = (
        await db.execute(
            select(CommercialDocument.doc_number).where(
                CommercialDocument.doc_number.like(f"{month_prefix}%")
            )
        )
    ).scalars().all()
    max_seq = 0
    for code in existing:
        tail = code.rsplit("-", 1)[-1]
        if tail.isdigit():
            max_seq = max(max_seq, int(tail))
    return f"{month_prefix}{max_seq + 1:03d}"


def _serialize_out(doc: CommercialDocument) -> CommercialDocOut:
    return CommercialDocOut(
        id=doc.id,
        doc_type=doc.doc_type,
        doc_number=doc.doc_number,
        status=doc.status,
        title=doc.title,
        contact_id=doc.contact_id,
        organization_id=doc.organization_id,
        shop_order_id=doc.shop_order_id,
        website_lead_id=doc.website_lead_id,
        parent_document_id=doc.parent_document_id,
        client_name=doc.client_name,
        client_organization_name=doc.client_organization_name,
        client_trn=doc.client_trn,
        client_email=doc.client_email,
        client_phone=doc.client_phone,
        client_address=doc.client_address,
        issue_date=doc.issue_date,
        due_or_valid_date=doc.due_or_valid_date,
        currency=doc.currency,
        vat_rate_pct=float(doc.vat_rate_pct or 0),
        subtotal_aed=round(float(doc.subtotal_aed or 0), 2),
        vat_amount_aed=round(float(doc.vat_amount_aed or 0), 2),
        total_aed=round(float(doc.total_aed or 0), 2),
        payment_method=doc.payment_method,
        payment_reference=doc.payment_reference,
        include_stamp=bool(doc.include_stamp),
        include_signature=bool(doc.include_signature),
        include_bank_details=bool(doc.include_bank_details),
        line_count=len(doc.lines or []),
        created_at=doc.created_at,
        updated_at=doc.updated_at,
    )


def _serialize_detail(doc: CommercialDocument) -> CommercialDocDetailOut:
    base = _serialize_out(doc)
    lines = [
        CommercialDocLineOut(
            id=ln.id,
            sort_order=ln.sort_order,
            item_id=ln.item_id,
            title=ln.title,
            description=ln.description,
            quantity=float(ln.quantity or 0),
            unit_price_aed=round(float(ln.unit_price_aed or 0), 2),
            discount_aed=round(float(ln.discount_aed or 0), 2),
            vat_rate_pct=round(float(ln.vat_rate_pct or 0), 2),
            line_subtotal_aed=round(float(ln.line_subtotal_aed or 0), 2),
            line_vat_aed=round(float(ln.line_vat_aed or 0), 2),
            line_total_aed=round(float(ln.line_total_aed or 0), 2),
        )
        for ln in (doc.lines or [])
    ]
    return CommercialDocDetailOut(
        **base.model_dump(),
        intro_text=doc.intro_text,
        payment_terms=doc.payment_terms,
        terms_conditions=doc.terms_conditions,
        notes=doc.notes,
        lines=lines,
    )


async def _populate_client_snapshot(db: AsyncSession, data: dict) -> dict:
    contact = None
    org = None
    if data.get("contact_id"):
        contact = await db.get(Contact, data["contact_id"])
        if contact is None:
            raise HTTPException(404, detail="Selected individual client not found")
    if data.get("organization_id"):
        org = await db.get(Organization, data["organization_id"])
        if org is None:
            raise HTTPException(404, detail="Selected organization client not found")
    elif contact is not None and contact.organization_id:
        org = await db.get(Organization, contact.organization_id)

    client_name = _clean_opt(data.get("client_name"))
    client_org = _clean_opt(data.get("client_organization_name"))
    client_trn = _clean_opt(data.get("client_trn"))
    client_email = _clean_opt(data.get("client_email"))
    client_phone = _clean_opt(data.get("client_phone"))
    client_address = _clean_opt(data.get("client_address"))

    if contact is not None:
        client_name = client_name or contact.full_name
        client_trn = client_trn or contact.trn
        client_email = client_email or contact.email
        client_phone = client_phone or contact.primary_phone_e164
        if not client_address:
            if contact.billing_address:
                client_address = contact.billing_address
            elif contact.city or contact.country:
                client_address = ", ".join(p for p in [contact.city, contact.country] if p)

    if org is not None:
        client_org = client_org or org.name_latin
        client_name = client_name or org.name_latin
        client_trn = client_trn or org.trn
        client_email = client_email or org.billing_email
        client_phone = client_phone or org.billing_phone
        if not client_address:
            if org.billing_address:
                client_address = org.billing_address
            elif org.city or org.country:
                client_address = ", ".join(p for p in [org.city, org.country] if p)

    if not client_name:
        raise HTTPException(422, detail="Client name is required")

    return {
        "client_name": client_name,
        "client_organization_name": client_org,
        "client_trn": client_trn,
        "client_email": client_email,
        "client_phone": client_phone,
        "client_address": client_address,
    }


async def _build_lines_and_totals(
    db: AsyncSession, doc_id: uuid.UUID, raw_lines: list[dict]
) -> tuple[list[CommercialDocumentLine], Decimal, Decimal, Decimal]:
    built: list[CommercialDocumentLine] = []
    sub_total = Decimal("0.00")
    vat_total = Decimal("0.00")
    grand_total = Decimal("0.00")

    for idx, ln in enumerate(raw_lines):
        item_id = ln.get("item_id")
        if item_id is not None:
            it = await db.get(Item, item_id)
            if it is None:
                raise HTTPException(404, detail=f"Catalogue item {item_id} not found")

        qty = Decimal(str(ln["quantity"]))
        price = _q2(ln["unit_price_aed"])
        disc = _q2(ln.get("discount_aed") or 0)
        vat_pct = Decimal(str(ln.get("vat_rate_pct") if ln.get("vat_rate_pct") is not None else 5))

        line_sub = max(Decimal("0.00"), _q2(qty * price - disc))
        line_vat = _q2(line_sub * vat_pct / Decimal("100"))
        line_tot = _q2(line_sub + line_vat)

        sub_total += line_sub
        vat_total += line_vat
        grand_total += line_tot

        built.append(
            CommercialDocumentLine(
                id=uuid.uuid4(),
                document_id=doc_id,
                sort_order=idx,
                item_id=item_id,
                title=ln["title"].strip(),
                description=_clean_opt(ln.get("description")),
                quantity=qty,
                unit_price_aed=price,
                discount_aed=disc,
                vat_rate_pct=vat_pct,
                line_subtotal_aed=line_sub,
                line_vat_aed=line_vat,
                line_total_aed=line_tot,
            )
        )

    return built, _q2(sub_total), _q2(vat_total), _q2(grand_total)


async def list_commercial_documents(
    db: AsyncSession,
    *,
    doc_type: str | None = None,
    status: str | None = None,
    q: str | None = None,
    contact_id: uuid.UUID | None = None,
    organization_id: uuid.UUID | None = None,
    shop_order_id: uuid.UUID | None = None,
    website_lead_id: uuid.UUID | None = None,
    limit: int = 100,
    offset: int = 0,
) -> list[CommercialDocOut]:
    limit = max(1, min(limit, 200))
    offset = max(0, offset)

    stmt = select(CommercialDocument)
    if doc_type:
        stmt = stmt.where(CommercialDocument.doc_type == doc_type)
    if status:
        stmt = stmt.where(CommercialDocument.status == status)
    if contact_id:
        stmt = stmt.where(CommercialDocument.contact_id == contact_id)
    if organization_id:
        stmt = stmt.where(CommercialDocument.organization_id == organization_id)
    if shop_order_id:
        stmt = stmt.where(CommercialDocument.shop_order_id == shop_order_id)
    if website_lead_id:
        stmt = stmt.where(CommercialDocument.website_lead_id == website_lead_id)
    search = _clean_opt(q)
    if search:
        pattern = f"%{search}%"
        stmt = stmt.where(
            or_(
                CommercialDocument.doc_number.ilike(pattern),
                CommercialDocument.client_name.ilike(pattern),
                CommercialDocument.client_organization_name.ilike(pattern),
                CommercialDocument.title.ilike(pattern),
            )
        )
    stmt = (
        stmt.order_by(CommercialDocument.issue_date.desc(), CommercialDocument.created_at.desc())
        .limit(limit)
        .offset(offset)
    )
    rows = list((await db.execute(stmt)).scalars().all())
    return [_serialize_out(d) for d in rows]


async def get_commercial_document_detail(
    db: AsyncSession, doc_id: uuid.UUID
) -> CommercialDocDetailOut:
    doc = await db.get(CommercialDocument, doc_id)
    if doc is None:
        raise HTTPException(404, detail="Commercial document not found")
    return _serialize_detail(doc)


async def create_commercial_document(
    db: AsyncSession, *, actor_user_id: uuid.UUID, data: dict
) -> CommercialDocDetailOut:
    doc_type = data["doc_type"]
    custom_num = _clean_opt(data.get("doc_number"))
    doc_number = custom_num or await _next_doc_number(db, doc_type)

    clash = await db.scalar(
        select(CommercialDocument.id).where(
            func.lower(CommercialDocument.doc_number) == doc_number.lower()
        )
    )
    if clash is not None:
        raise HTTPException(409, detail=f"Document number '{doc_number}' already exists")

    snap = await _populate_client_snapshot(db, data)
    settings = await get_commercial_settings(db)

    issue_dt = data.get("issue_date") or datetime.now(timezone.utc).date()
    due_dt = data.get("due_or_valid_date")
    if due_dt is None and doc_type in {"quotation", "invoice"}:
        due_dt = issue_dt + timedelta(days=30 if doc_type == "quotation" else 14)

    default_intro = (
        settings.default_quotation_intro
        if doc_type == "quotation"
        else settings.default_receipt_intro
        if doc_type == "receipt"
        else settings.default_invoice_intro
    )
    default_pay_terms = (
        settings.default_quotation_payment_terms
        if doc_type == "quotation"
        else settings.default_invoice_payment_terms
        if doc_type == "invoice"
        else None
    )
    default_terms = (
        settings.default_quotation_terms
        if doc_type == "quotation"
        else settings.default_invoice_terms
        if doc_type == "invoice"
        else None
    )

    doc_id = uuid.uuid4()
    lines, sub_tot, vat_tot, grand_tot = await _build_lines_and_totals(db, doc_id, data["lines"])

    doc = CommercialDocument(
        id=doc_id,
        doc_type=doc_type,
        doc_number=doc_number,
        status=data.get("status") or ("paid" if doc_type == "receipt" else "draft"),
        title=_clean_opt(data.get("title")),
        contact_id=data.get("contact_id"),
        organization_id=data.get("organization_id"),
        shop_order_id=data.get("shop_order_id"),
        website_lead_id=data.get("website_lead_id"),
        parent_document_id=data.get("parent_document_id"),
        client_name=snap["client_name"],
        client_organization_name=snap["client_organization_name"],
        client_trn=snap["client_trn"],
        client_email=snap["client_email"],
        client_phone=snap["client_phone"],
        client_address=snap["client_address"],
        issue_date=issue_dt,
        due_or_valid_date=due_dt,
        currency=(_clean_opt(data.get("currency")) or "AED").upper(),
        vat_rate_pct=Decimal(str(data.get("vat_rate_pct") if data.get("vat_rate_pct") is not None else 5)),
        subtotal_aed=sub_tot,
        vat_amount_aed=vat_tot,
        total_aed=grand_tot,
        payment_method=_clean_opt(data.get("payment_method")),
        payment_reference=_clean_opt(data.get("payment_reference")),
        intro_text=_clean_opt(data.get("intro_text")) if "intro_text" in data and data["intro_text"] is not None else default_intro,
        payment_terms=_clean_opt(data.get("payment_terms")) if "payment_terms" in data and data["payment_terms"] is not None else default_pay_terms,
        terms_conditions=_clean_opt(data.get("terms_conditions")) if "terms_conditions" in data and data["terms_conditions"] is not None else default_terms,
        notes=_clean_opt(data.get("notes")),
        include_stamp=bool(data.get("include_stamp", True)),
        include_signature=bool(data.get("include_signature", True)),
        include_bank_details=bool(data.get("include_bank_details", doc_type != "receipt")),
        created_by=actor_user_id,
        lines=lines,
    )
    db.add(doc)
    lead = await db.get(WebsiteLead, doc.website_lead_id) if doc.website_lead_id else None
    if doc.contact_id is None and lead is not None:
        if lead.contact_id is None and (lead.email or lead.contact_name):
            from app.services.inventory.clients import ensure_contact_lead_or_client

            linked = await ensure_contact_lead_or_client(
                db,
                full_name=lead.contact_name or lead.organization_name or lead.email or "Client",
                email=lead.email or None,
                phone=lead.phone,
                organization_name=lead.organization_name,
                source="commercial_doc",
            )
            lead.contact_id = linked.id
        doc.contact_id = lead.contact_id
    if doc.contact_id:
        c = await db.get(Contact, doc.contact_id)
        if c is not None:
            await promote_contact_to_client(
                db, c, source="commercial_doc", actor_user_id=actor_user_id
            )
    if lead is not None and doc_type == "quotation" and lead.status == "new":
        lead.status = "proposal_sent"
        lead.updated_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(doc)
    return _serialize_detail(doc)


async def update_commercial_document(
    db: AsyncSession, *, doc_id: uuid.UUID, data: dict
) -> CommercialDocDetailOut:
    doc = await db.get(CommercialDocument, doc_id)
    if doc is None:
        raise HTTPException(404, detail="Commercial document not found")

    if "doc_number" in data and data["doc_number"]:
        num = data["doc_number"].strip()
        if num.lower() != doc.doc_number.lower():
            clash = await db.scalar(
                select(CommercialDocument.id).where(
                    func.lower(CommercialDocument.doc_number) == num.lower(),
                    CommercialDocument.id != doc.id,
                )
            )
            if clash is not None:
                raise HTTPException(409, detail=f"Document number '{num}' already exists")
            doc.doc_number = num

    for scalar in (
        "status",
        "title",
        "contact_id",
        "organization_id",
        "shop_order_id",
        "website_lead_id",
        "client_organization_name",
        "client_trn",
        "client_email",
        "client_phone",
        "client_address",
        "issue_date",
        "due_or_valid_date",
        "vat_rate_pct",
        "payment_method",
        "payment_reference",
        "intro_text",
        "payment_terms",
        "terms_conditions",
        "notes",
        "include_stamp",
        "include_signature",
        "include_bank_details",
    ):
        if scalar in data:
            val = data[scalar]
            setattr(doc, scalar, _clean_opt(val) if isinstance(val, str) else val)

    if "client_name" in data and data["client_name"] is not None:
        cn_clean = data["client_name"].strip()
        if not cn_clean:
            raise HTTPException(422, detail="Client name cannot be blank")
        doc.client_name = cn_clean

    if "lines" in data and data["lines"] is not None:
        for old_line in list(doc.lines or []):
            await db.delete(old_line)
        await db.flush()
        new_lines, sub_tot, vat_tot, grand_tot = await _build_lines_and_totals(
            db, doc.id, data["lines"]
        )
        doc.lines = new_lines
        doc.subtotal_aed = sub_tot
        doc.vat_amount_aed = vat_tot
        doc.total_aed = grand_tot

    await db.commit()
    await db.refresh(doc)
    return _serialize_detail(doc)


async def delete_commercial_document(db: AsyncSession, *, doc_id: uuid.UUID) -> None:
    doc = await db.get(CommercialDocument, doc_id)
    if doc is None:
        raise HTTPException(404, detail="Commercial document not found")
    await db.delete(doc)
    await db.commit()


async def convert_commercial_document(
    db: AsyncSession, *, doc_id: uuid.UUID, actor_user_id: uuid.UUID, data: dict
) -> CommercialDocDetailOut:
    src = await db.get(CommercialDocument, doc_id)
    if src is None:
        raise HTTPException(404, detail="Source document not found")

    target_type = data["target_type"]
    if target_type == "invoice" and src.doc_type != "quotation":
        raise HTTPException(400, detail="Only quotations can be converted to tax invoices")
    if target_type == "receipt" and src.doc_type not in {"invoice", "quotation"}:
        raise HTTPException(400, detail="Only invoices or quotations can generate receipts")

    if target_type == "invoice":
        src.status = "accepted"
    elif target_type == "receipt" and src.doc_type == "invoice":
        src.status = "paid"

    settings = await get_commercial_settings(db)
    issue_dt = datetime.now(timezone.utc).date()
    due_dt = data.get("due_or_valid_date")
    if due_dt is None:
        due_dt = issue_dt + timedelta(days=14) if target_type == "invoice" else issue_dt

    new_id = uuid.uuid4()
    new_lines = [
        {
            "item_id": ln.item_id,
            "title": ln.title,
            "description": ln.description,
            "quantity": ln.quantity,
            "unit_price_aed": ln.unit_price_aed,
            "discount_aed": ln.discount_aed,
            "vat_rate_pct": ln.vat_rate_pct,
        }
        for ln in (src.lines or [])
    ]
    built_lines, sub_tot, vat_tot, grand_tot = await _build_lines_and_totals(db, new_id, new_lines)

    child = CommercialDocument(
        id=new_id,
        doc_type=target_type,
        doc_number=await _next_doc_number(db, target_type),
        status="paid" if target_type == "receipt" else "issued",
        title=src.title,
        contact_id=src.contact_id,
        organization_id=src.organization_id,
        shop_order_id=src.shop_order_id,
        website_lead_id=src.website_lead_id,
        parent_document_id=src.id,
        client_name=src.client_name,
        client_organization_name=src.client_organization_name,
        client_trn=src.client_trn,
        client_email=src.client_email,
        client_phone=src.client_phone,
        client_address=src.client_address,
        issue_date=issue_dt,
        due_or_valid_date=due_dt,
        currency=src.currency,
        vat_rate_pct=src.vat_rate_pct,
        subtotal_aed=sub_tot,
        vat_amount_aed=vat_tot,
        total_aed=grand_tot,
        payment_method=_clean_opt(data.get("payment_method")) or src.payment_method,
        payment_reference=_clean_opt(data.get("payment_reference")) or src.payment_reference,
        intro_text=(
            settings.default_receipt_intro
            if target_type == "receipt"
            else settings.default_invoice_intro
        ),
        payment_terms=settings.default_invoice_payment_terms if target_type == "invoice" else None,
        terms_conditions=settings.default_invoice_terms if target_type == "invoice" else None,
        notes=_clean_opt(data.get("notes")) or f"Generated from {src.doc_number}",
        include_stamp=src.include_stamp,
        include_signature=src.include_signature,
        include_bank_details=target_type != "receipt",
        created_by=actor_user_id,
        lines=built_lines,
    )
    db.add(child)
    await db.commit()
    await db.refresh(child)
    return _serialize_detail(child)


_STATIC_BRANDING_DIR = Path(__file__).resolve().parents[2] / "static" / "branding"


def _read_bundled_branding_asset(filename: str) -> bytes | None:
    p = _STATIC_BRANDING_DIR / filename
    try:
        if p.is_file():
            return p.read_bytes()
    except Exception:
        return None
    return None


async def _render_doc_pdf_bytes(db: AsyncSession, doc: CommercialDocument) -> bytes:
    settings = await get_commercial_settings(db)
    stamp_bytes = None
    if doc.include_stamp:
        if settings.stamp_url:
            stamp_bytes = await _download_optional_asset(BRANDING_BUCKET, STAMP_PATH)
        if stamp_bytes is None:
            stamp_bytes = _read_bundled_branding_asset("company_stamp.png")

    sig_bytes = None
    if doc.include_signature:
        if settings.signature_url:
            sig_bytes = await _download_optional_asset(BRANDING_BUCKET, COMMERCIAL_SIGNATURE_PATH)
            if sig_bytes is None:
                sig_bytes = await _download_optional_asset(BRANDING_BUCKET, LEGACY_SIGNATURE_PATH)
        if sig_bytes is None:
            sig_bytes = _read_bundled_branding_asset("ceo_signature.png")

    return render_commercial_pdf(
        doc,
        settings.model_dump(),
        signature_bytes=sig_bytes,
        stamp_bytes=stamp_bytes,
    )


async def generate_commercial_document_pdf(
    db: AsyncSession, doc_id: uuid.UUID
) -> tuple[str, bytes]:
    doc = await db.get(CommercialDocument, doc_id)
    if doc is None:
        raise HTTPException(404, detail="Commercial document not found")

    pdf_bytes = await _render_doc_pdf_bytes(db, doc)
    return f"{doc.doc_number}.pdf", pdf_bytes


async def preview_commercial_document_pdf(
    db: AsyncSession, *, data: dict
) -> tuple[str, bytes]:
    """Render a commercial PDF directly from form data without saving to the DB."""
    doc_type = data["doc_type"]
    if doc_type not in _PREFIX_BY_TYPE:
        raise HTTPException(422, detail="Invalid commercial document type")

    snapshot = await _populate_client_snapshot(db, data)
    issue_dt = data.get("issue_date") or date.today()
    due_dt = data.get("due_or_valid_date")
    if due_dt is None and doc_type != "receipt":
        due_dt = issue_dt + timedelta(days=30)

    prefix = _PREFIX_BY_TYPE.get(doc_type, "SP-DOC-")
    doc_number = _clean_opt(data.get("doc_number")) or f"{prefix}{issue_dt.strftime('%y%m')}-PREVIEW"
    temp_id = uuid.uuid4()
    built_lines, sub_tot, vat_tot, grand_tot = await _build_lines_and_totals(
        db, temp_id, data.get("lines") or []
    )
    settings = await get_commercial_settings(db)

    if doc_type == "quotation":
        default_intro = settings.default_quotation_intro
        default_terms = settings.default_quotation_terms
        default_pay_terms = settings.default_quotation_payment_terms
    elif doc_type == "receipt":
        default_intro = settings.default_receipt_intro
        default_terms = None
        default_pay_terms = None
    else:
        default_intro = settings.default_invoice_intro
        default_terms = settings.default_invoice_terms
        default_pay_terms = settings.default_invoice_payment_terms

    temp_doc = CommercialDocument(
        id=temp_id,
        doc_type=doc_type,
        doc_number=doc_number,
        status=data.get("status") or ("paid" if doc_type == "receipt" else "draft"),
        title=_clean_opt(data.get("title")),
        contact_id=data.get("contact_id"),
        organization_id=data.get("organization_id"),
        shop_order_id=data.get("shop_order_id"),
        client_name=snapshot["client_name"],
        client_organization_name=snapshot["client_organization_name"],
        client_trn=snapshot["client_trn"],
        client_email=snapshot["client_email"],
        client_phone=snapshot["client_phone"],
        client_address=snapshot["client_address"],
        issue_date=issue_dt,
        due_or_valid_date=due_dt,
        currency="AED",
        vat_rate_pct=Decimal(str(data.get("vat_rate_pct") if data.get("vat_rate_pct") is not None else 5)),
        subtotal_aed=sub_tot,
        vat_amount_aed=vat_tot,
        total_aed=grand_tot,
        payment_method=_clean_opt(data.get("payment_method")),
        payment_reference=_clean_opt(data.get("payment_reference")),
        intro_text=_clean_opt(data.get("intro_text")) if "intro_text" in data and data["intro_text"] is not None else default_intro,
        payment_terms=_clean_opt(data.get("payment_terms")) if "payment_terms" in data and data["payment_terms"] is not None else default_pay_terms,
        terms_conditions=_clean_opt(data.get("terms_conditions")) if "terms_conditions" in data and data["terms_conditions"] is not None else default_terms,
        notes=_clean_opt(data.get("notes")),
        include_stamp=bool(data.get("include_stamp", True)),
        include_signature=bool(data.get("include_signature", True)),
        include_bank_details=bool(data.get("include_bank_details", doc_type != "receipt")),
        lines=built_lines,
    )
    pdf_bytes = await _render_doc_pdf_bytes(db, temp_doc)
    return f"{doc_number}.pdf", pdf_bytes
