"""Receipt-backed BD Partner commission ledger service."""

from __future__ import annotations

import uuid
from datetime import datetime, timezone

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.inventory.commercial_document import CommercialDocument
from app.models.sales.assignment import SalesAssignment
from app.models.sales.commission import SalesCommission
from app.models.sales.lead import SalesLead
from app.models.user import User
from app.schemas.pagination import build_page, clamp_pagination
from app.schemas.sales import CommissionFromReceiptIn, CommissionOut, CommissionUpdateIn


async def _hydrate_commissions(
    db: AsyncSession, rows: list[SalesCommission]
) -> list[CommissionOut]:
    if not rows:
        return []
    lead_ids = list({c.lead_id for c in rows})
    partner_ids = list({c.partner_user_id for c in rows})

    leads_map = {
        l.id: l
        for l in (await db.execute(select(SalesLead).where(SalesLead.id.in_(lead_ids))))
        .scalars()
        .all()
    }
    users_map = {
        u.id: u.full_name
        for u in (await db.execute(select(User).where(User.id.in_(partner_ids))))
        .scalars()
        .all()
    }

    out: list[CommissionOut] = []
    for c in rows:
        lead = leads_map.get(c.lead_id)
        out.append(
            CommissionOut(
                id=c.id,
                assignment_id=c.assignment_id,
                lead_id=c.lead_id,
                lead_title=lead.title if lead else "",
                org_name=lead.org_name if lead else "",
                partner_user_id=c.partner_user_id,
                partner_name=users_map.get(c.partner_user_id, "Partner"),
                commercial_document_id=c.commercial_document_id,
                receipt_number=c.receipt_number,
                eligible_collected_aed=float(c.eligible_collected_aed),
                rate_pct=float(c.rate_pct),
                commission_aed=float(c.commission_aed),
                status=c.status,
                collected_at=c.collected_at,
                paid_at=c.paid_at,
                payout_reference=c.payout_reference,
                notes=c.notes,
                created_at=c.created_at,
            )
        )
    return out


async def list_commissions_paged(
    db: AsyncSession,
    *,
    partner_user_id: uuid.UUID | None = None,
    status_filter: str | None = None,
    page: int = 1,
    page_size: int = 20,
) -> dict:
    safe_page, safe_size, offset = clamp_pagination(page, page_size)
    filters = []
    if partner_user_id is not None:
        filters.append(SalesCommission.partner_user_id == partner_user_id)
    if status_filter and status_filter != "all":
        filters.append(SalesCommission.status == status_filter)

    total = (
        await db.execute(select(func.count(SalesCommission.id)).where(*filters))
    ).scalar() or 0
    rows = (
        (
            await db.execute(
                select(SalesCommission)
                .where(*filters)
                .order_by(SalesCommission.created_at.desc())
                .offset(offset)
                .limit(safe_size)
            )
        )
        .scalars()
        .all()
    )
    items = await _hydrate_commissions(db, rows)
    return build_page(items, total=int(total), page=safe_page, page_size=safe_size)


async def create_commission_from_receipt(
    db: AsyncSession, body: CommissionFromReceiptIn
) -> CommissionOut:
    asg = await db.get(SalesAssignment, body.assignment_id)
    if not asg:
        raise HTTPException(status_code=404, detail="Assignment not found")
    doc = await db.get(CommercialDocument, body.commercial_document_id)
    if not doc:
        raise HTTPException(status_code=404, detail="Commercial document not found")
    if doc.doc_type != "receipt":
        raise HTTPException(
            status_code=422,
            detail="Commissions may only be created from collected payment receipts",
        )

    doc.sales_lead_id = asg.lead_id
    collected = float(doc.subtotal_aed or 0)
    rate = float(asg.commission_rate_pct or 0)
    comm = SalesCommission(
        assignment_id=asg.id,
        lead_id=asg.lead_id,
        partner_user_id=asg.partner_user_id,
        commercial_document_id=doc.id,
        receipt_number=doc.doc_number,
        eligible_collected_aed=collected,
        rate_pct=rate,
        commission_aed=round(collected * rate / 100.0, 2),
        status="pending_approval",
        collected_at=datetime.now(timezone.utc),
        notes=body.notes,
    )
    db.add(comm)
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        raise HTTPException(
            status_code=409,
            detail="A commission already exists for this payment receipt",
        )
    await db.refresh(comm)
    return (await _hydrate_commissions(db, [comm]))[0]


async def update_commission_status(
    db: AsyncSession, commission_id: uuid.UUID, body: CommissionUpdateIn
) -> CommissionOut:
    comm = await db.get(SalesCommission, commission_id)
    if not comm:
        raise HTTPException(status_code=404, detail="Commission not found")
    comm.status = body.status
    if body.status == "paid" and comm.paid_at is None:
        comm.paid_at = datetime.now(timezone.utc)
    if body.payout_reference is not None:
        comm.payout_reference = body.payout_reference
    if body.notes is not None:
        comm.notes = body.notes
    await db.commit()
    await db.refresh(comm)
    return (await _hydrate_commissions(db, [comm]))[0]
