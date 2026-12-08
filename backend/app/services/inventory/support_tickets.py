"""Support Tickets, No-Login Public Lookup & RMA Ledger service (M5)."""

from __future__ import annotations

import secrets
import uuid
from datetime import datetime, timezone

from fastapi import HTTPException
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.inventory.coverage import HardwareCoverage
from app.models.inventory.item import Item
from app.models.inventory.kit import Kit
from app.models.inventory.movement import Movement
from app.models.inventory.shop_order import ShopOrder
from app.models.inventory.stock import StockLevel
from app.models.inventory.support_ticket import (
    SupportTicket,
    SupportTicketAttachment,
    SupportTicketMessage,
)
from app.models.inventory.warehouse import Warehouse
from app.models.spine.contact import Contact
from app.models.user import User
from app.schemas.inventory.support_tickets import (
    PublicOrderSummary,
    PublicSupportLookupOut,
    PublicTicketDetailOut,
    SupportTicketAttachmentOut,
    SupportTicketDetailOut,
    SupportTicketMessageOut,
    SupportTicketOut,
    SupportTicketRmaIn,
    TicketOrderDetailOut,
    TicketOrderItemBrief,
)
from app.services import storage
from app.services.email import try_send_email
from app.services.inventory.coverage import record_coverage_incident, serialize_coverage_out
from app.services.notification import create_notification
from app.services.spine.identity import resolve_or_create_contact

SUPPORT_BUCKET = "documents"
MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024
ALLOWED_ATTACHMENT_TYPES = {
    "application/pdf",
    "image/png",
    "image/jpeg",
    "image/webp",
}

TICKET_STATUSES = (
    "submitted",
    "triaged",
    "waiting_on_client",
    "rma_in_progress",
    "resolved",
    "closed",
)


async def _next_ticket_number(db: AsyncSession) -> str:
    prefix = "SP-TKT-"
    rows = (
        await db.execute(
            select(SupportTicket.ticket_number).where(
                SupportTicket.ticket_number.like(f"{prefix}%")
            )
        )
    ).scalars().all()
    max_seq = 0
    for code in rows:
        tail = code.rsplit("-", 1)[-1]
        if tail.isdigit():
            max_seq = max(max_seq, int(tail))
    return f"{prefix}{max_seq + 1:04d}"


async def _autodetect_links(
    db: AsyncSession,
    *,
    customer_name: str,
    customer_email: str,
    customer_phone: str | None,
    organization_name: str | None,
    order_number_ref: str | None,
    serial_number_ref: str | None,
) -> dict:
    clean_email = customer_email.strip().lower()
    contact, _ = await resolve_or_create_contact(
        db,
        full_name=customer_name.strip(),
        phone=(customer_phone or "").strip() or None,
        email=clean_email,
        contact_roles=["client"],
        lifecycle_stage="customer",
        role_event_source="support_ticket",
        organization_name=(organization_name or "").strip() or None,
    )

    order_id = None
    org_id = contact.organization_id
    if order_number_ref and order_number_ref.strip():
        so = (
            await db.execute(
                select(ShopOrder).where(
                    func.lower(ShopOrder.order_number) == order_number_ref.strip().lower()
                )
            )
        ).scalars().first()
        if so is not None:
            order_id = so.id
            org_id = org_id or so.organization_id

    kit_id = None
    cov_id = None
    if serial_number_ref and serial_number_ref.strip():
        ref_clean = serial_number_ref.strip()
        kit = (
            await db.execute(select(Kit).where(func.lower(Kit.label) == ref_clean.lower()))
        ).scalars().first()
        if kit is not None:
            kit_id = kit.id
        cov = (
            await db.execute(
                select(HardwareCoverage).where(
                    or_(
                        func.lower(HardwareCoverage.serial_number) == ref_clean.lower(),
                        func.lower(HardwareCoverage.coverage_number) == ref_clean.lower(),
                    )
                )
            )
        ).scalars().first()
        if cov is not None:
            cov_id = cov.id
            order_id = order_id or cov.shop_order_id
            org_id = org_id or cov.organization_id
    elif order_id is not None:
        cov = (
            await db.execute(
                select(HardwareCoverage).where(HardwareCoverage.shop_order_id == order_id)
            )
        ).scalars().first()
        if cov is not None:
            cov_id = cov.id
            kit_id = kit_id or cov.kit_id

    return {
        "contact_id": contact.id,
        "organization_id": org_id,
        "shop_order_id": order_id,
        "kit_id": kit_id,
        "coverage_id": cov_id,
    }


async def _serialize_attachments(
    attachments: list[SupportTicketAttachment],
) -> list[SupportTicketAttachmentOut]:
    out: list[SupportTicketAttachmentOut] = []
    for a in attachments or []:
        try:
            url = await storage.resolve_url(a.bucket, a.path)
        except Exception:
            url = None
        out.append(
            SupportTicketAttachmentOut(
                id=a.id,
                ticket_id=a.ticket_id,
                filename=a.filename,
                content_type=a.content_type,
                size_bytes=a.size_bytes,
                uploaded_by_type=a.uploaded_by_type,
                url=url,
                created_at=a.created_at,
            )
        )
    return out


async def serialize_ticket_out(db: AsyncSession, t: SupportTicket) -> SupportTicketOut:
    cov_num = None
    if t.coverage_id:
        cov = await db.get(HardwareCoverage, t.coverage_id)
        if cov:
            cov_num = cov.coverage_number
    assigned_name = None
    if t.assigned_to_user_id:
        u = await db.get(User, t.assigned_to_user_id)
        if u:
            assigned_name = u.full_name

    return SupportTicketOut(
        id=t.id,
        ticket_number=t.ticket_number,
        status=t.status,
        priority=t.priority,
        category=t.category,
        subject=t.subject,
        customer_name=t.customer_name,
        customer_email=t.customer_email,
        customer_phone=t.customer_phone,
        organization_name=t.organization_name,
        contact_id=t.contact_id,
        organization_id=t.organization_id,
        shop_order_id=t.shop_order_id,
        order_number_ref=t.order_number_ref,
        coverage_id=t.coverage_id,
        coverage_number=cov_num,
        kit_id=t.kit_id,
        serial_number_ref=t.serial_number_ref,
        labels=[str(l) for l in (t.labels or []) if str(l).strip()],
        assigned_to_user_id=t.assigned_to_user_id,
        assigned_to_name=assigned_name,
        rma_warehouse_id=t.rma_warehouse_id,
        rma_action=t.rma_action,
        rma_processed_at=t.rma_processed_at,
        resolved_at=t.resolved_at,
        message_count=len(t.messages or []),
        created_at=t.created_at,
        updated_at=t.updated_at,
    )


async def serialize_ticket_detail(
    db: AsyncSession, t: SupportTicket, *, public_only: bool = False
):
    cov_out = None
    if t.coverage_id:
        cov = await db.get(HardwareCoverage, t.coverage_id)
        if cov:
            cov_out = await serialize_coverage_out(db, cov)

    msgs = [
        SupportTicketMessageOut(
            id=m.id,
            ticket_id=m.ticket_id,
            author_type=m.author_type,
            author_user_id=m.author_user_id,
            author_name=m.author_name,
            is_internal_note=m.is_internal_note,
            body=m.body,
            created_at=m.created_at,
        )
        for m in (t.messages or [])
        if not (public_only and m.is_internal_note)
    ]
    atts = await _serialize_attachments(list(t.attachments or []))

    if public_only:
        return PublicTicketDetailOut(
            id=t.id,
            ticket_number=t.ticket_number,
            status=t.status,
            priority=t.priority,
            category=t.category,
            subject=t.subject,
            customer_name=t.customer_name,
            customer_email=t.customer_email,
            order_number_ref=t.order_number_ref,
            serial_number_ref=t.serial_number_ref,
            rma_action=t.rma_action,
            rma_processed_at=t.rma_processed_at,
            resolved_at=t.resolved_at,
            coverage=cov_out,
            messages=msgs,
            attachments=atts,
            created_at=t.created_at,
            updated_at=t.updated_at,
        )

    base = await serialize_ticket_out(db, t)
    order_out = None
    if t.shop_order_id:
        so = await db.get(ShopOrder, t.shop_order_id)
        if so is not None:
            order_out = TicketOrderDetailOut(
                id=so.id,
                order_number=so.order_number,
                status=so.status,
                total_amount_aed=round(float(so.total_amount_aed or 0), 2),
                currency=so.currency or "AED",
                delivery_method=so.delivery_method,
                shipping_address=so.shipping_address if isinstance(so.shipping_address, dict) else None,
                labels=[str(l) for l in (so.labels or []) if str(l).strip()],
                created_at=so.created_at,
                items=[
                    TicketOrderItemBrief(
                        id=ln.id,
                        item_name=ln.item_name,
                        quantity=int(ln.quantity or 0),
                        unit_price_aed=round(float(ln.unit_price_aed or 0), 2),
                        care_plus_tier=ln.care_plus_tier,
                        care_plus_fee_aed=round(float(ln.care_plus_fee_aed or 0), 2),
                    )
                    for ln in (so.items or [])
                ],
            )
    return SupportTicketDetailOut(
        **base.model_dump(),
        coverage=cov_out,
        order=order_out,
        messages=msgs,
        attachments=atts,
    )


async def list_tickets(
    db: AsyncSession,
    *,
    status: str | None = None,
    priority: str | None = None,
    q: str | None = None,
) -> list[SupportTicketOut]:
    stmt = select(SupportTicket).order_by(SupportTicket.created_at.desc())
    if status:
        stmt = stmt.where(SupportTicket.status == status)
    if priority:
        stmt = stmt.where(SupportTicket.priority == priority)
    if q and q.strip():
        pat = f"%{q.strip()}%"
        stmt = stmt.where(
            or_(
                SupportTicket.ticket_number.ilike(pat),
                SupportTicket.subject.ilike(pat),
                SupportTicket.customer_name.ilike(pat),
                SupportTicket.customer_email.ilike(pat),
                SupportTicket.serial_number_ref.ilike(pat),
                SupportTicket.order_number_ref.ilike(pat),
            )
        )
    rows = (await db.execute(stmt)).scalars().all()
    return [await serialize_ticket_out(db, t) for t in rows]


async def create_ticket(
    db: AsyncSession,
    *,
    data: dict,
    author_type: str,
    author_user: User | None = None,
) -> SupportTicket:
    email_clean = data["customer_email"].strip().lower()
    explicit_order_id = data.get("shop_order_id")
    order_ref = (data.get("order_number_ref") or "").strip() or None
    if explicit_order_id and not order_ref:
        so_explicit = await db.get(ShopOrder, explicit_order_id)
        if so_explicit is not None:
            order_ref = so_explicit.order_number

    links = await _autodetect_links(
        db,
        customer_name=data["customer_name"],
        customer_email=email_clean,
        customer_phone=data.get("customer_phone"),
        organization_name=data.get("organization_name"),
        order_number_ref=order_ref,
        serial_number_ref=data.get("serial_number_ref"),
    )

    final_contact_id = data.get("contact_id") or links["contact_id"]
    final_org_id = data.get("organization_id") or links["organization_id"]
    final_order_id = explicit_order_id or links["shop_order_id"]
    clean_labels = list(
        dict.fromkeys(str(l).strip()[:40] for l in (data.get("labels") or []) if str(l).strip())
    )

    body_text = (data.get("initial_message") or data.get("message") or "").strip()
    tkt = SupportTicket(
        id=uuid.uuid4(),
        ticket_number=await _next_ticket_number(db),
        public_access_token=secrets.token_urlsafe(24),
        status="submitted",
        priority=data.get("priority") or "medium",
        category=data.get("category") or "hardware_defect",
        subject=data["subject"].strip(),
        customer_name=data["customer_name"].strip(),
        customer_email=email_clean,
        customer_phone=(data.get("customer_phone") or "").strip() or None,
        organization_name=(data.get("organization_name") or "").strip() or None,
        order_number_ref=order_ref,
        serial_number_ref=(data.get("serial_number_ref") or "").strip() or None,
        labels=clean_labels,
        contact_id=final_contact_id,
        organization_id=final_org_id,
        shop_order_id=final_order_id,
        kit_id=links["kit_id"],
        coverage_id=links["coverage_id"],
    )
    db.add(tkt)
    await db.flush()

    db.add(
        SupportTicketMessage(
            id=uuid.uuid4(),
            ticket_id=tkt.id,
            author_type=author_type,
            author_user_id=author_user.id if author_user else None,
            author_name=author_user.full_name if author_user else data["customer_name"].strip(),
            is_internal_note=False,
            body=body_text,
        )
    )

    # Notify active operations/coo/storekeeper users cleanly on new client ticket
    if author_type == "client":
        from app.models.enums import UserRole

        target_roles = [UserRole.operations, UserRole.coo, UserRole.storekeeper]
        uids = (
            await db.execute(
                select(User.id).where(
                    User.status == "active",
                    or_(*[User.roles.any(r) for r in target_roles]),
                )
            )
        ).scalars().all()
        for uid in uids:
            await create_notification(
                db,
                uid,
                title=f"New Support Ticket {tkt.ticket_number}",
                body=f"{tkt.customer_name}: {tkt.subject}",
                type="support_ticket",
                link="/operations/inventory/tickets",
            )

    await db.commit()
    await db.refresh(tkt)
    return tkt


async def add_ticket_message(
    db: AsyncSession,
    *,
    ticket: SupportTicket,
    body: str,
    author_type: str,
    author_name: str,
    author_user_id: uuid.UUID | None = None,
    is_internal_note: bool = False,
) -> SupportTicket:
    msg = SupportTicketMessage(
        id=uuid.uuid4(),
        ticket_id=ticket.id,
        author_type=author_type,
        author_user_id=author_user_id,
        author_name=author_name,
        is_internal_note=is_internal_note,
        body=body.strip(),
    )
    db.add(msg)

    if author_type == "client" and ticket.status == "waiting_on_client":
        ticket.status = "triaged"
    elif author_type == "staff" and not is_internal_note:
        await try_send_email(
            to=ticket.customer_email,
            subject=f"[{ticket.ticket_number}] Update on {ticket.subject}",
            body=f"Hi {ticket.customer_name},\n\n{body.strip()}\n\nReference: {ticket.ticket_number}\nSpacePoint Support",
        )

    ticket.updated_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(ticket)
    return ticket


async def upload_ticket_attachment(
    db: AsyncSession,
    *,
    ticket: SupportTicket,
    filename: str,
    data: bytes,
    content_type: str | None,
    uploaded_by_type: str,
) -> SupportTicket:
    ctype = (content_type or "").lower().split(";")[0].strip()
    if ctype not in ALLOWED_ATTACHMENT_TYPES:
        raise HTTPException(400, detail="Only PNG, JPG, WEBP images or PDF files are allowed")
    if len(data) == 0 or len(data) > MAX_ATTACHMENT_BYTES:
        raise HTTPException(400, detail="Attachment must be between 1 byte and 10 MB")

    safe_name = (filename or "file").replace("/", "_").replace("\\", "_")
    path = f"support-tickets/{ticket.id}/{uuid.uuid4().hex}_{safe_name}"
    await storage.upload_file(SUPPORT_BUCKET, path, data, content_type=ctype)
    db.add(
        SupportTicketAttachment(
            id=uuid.uuid4(),
            ticket_id=ticket.id,
            bucket=SUPPORT_BUCKET,
            path=path,
            filename=safe_name,
            content_type=ctype,
            size_bytes=len(data),
            uploaded_by_type=uploaded_by_type,
        )
    )
    ticket.updated_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(ticket)
    return ticket


async def public_lookup(
    db: AsyncSession, *, email: str, reference: str
) -> PublicSupportLookupOut:
    clean_email = email.strip().lower()
    ref = reference.strip().lower()

    # Matching email contacts
    contact_ids = set(
        (
            await db.execute(
                select(Contact.id).where(
                    func.lower(Contact.email) == clean_email,
                    Contact.merged_into_id.is_(None),
                )
            )
        ).scalars().all()
    )

    orders = (
        await db.execute(
            select(ShopOrder).where(
                func.lower(ShopOrder.customer_email) == clean_email,
                func.lower(ShopOrder.order_number) == ref,
            )
        )
    ).scalars().all()

    cov_conds = [
        func.lower(HardwareCoverage.serial_number) == ref,
        func.lower(HardwareCoverage.coverage_number) == ref,
    ]
    if orders:
        cov_conds.append(HardwareCoverage.shop_order_id.in_([o.id for o in orders]))

    candidate_covs = (await db.execute(select(HardwareCoverage).where(or_(*cov_conds)))).scalars().all()
    coverages = []
    for cov in candidate_covs:
        owns_via_contact = cov.contact_id is not None and cov.contact_id in contact_ids
        owns_via_order = False
        if cov.shop_order_id:
            so = await db.get(ShopOrder, cov.shop_order_id)
            if so and (so.customer_email or "").lower() == clean_email:
                owns_via_order = True
        if owns_via_contact or owns_via_order:
            coverages.append(cov)

    tickets = (
        await db.execute(
            select(SupportTicket).where(
                func.lower(SupportTicket.customer_email) == clean_email,
                or_(
                    func.lower(SupportTicket.ticket_number) == ref,
                    func.lower(SupportTicket.order_number_ref) == ref,
                    func.lower(SupportTicket.serial_number_ref) == ref,
                ),
            )
        )
    ).scalars().all()

    if not orders and not coverages and not tickets:
        raise HTTPException(
            status_code=404,
            detail="No order, serial coverage, or support ticket matched that email and reference",
        )

    return PublicSupportLookupOut(
        coverages=[await serialize_coverage_out(db, c) for c in coverages],
        orders=[
            PublicOrderSummary(
                id=o.id,
                order_number=o.order_number,
                status=o.status,
                total_amount_aed=round(float(o.total_amount_aed or 0), 2),
                created_at=o.created_at,
            )
            for o in orders
        ],
        tickets=[await serialize_ticket_detail(db, t, public_only=True) for t in tickets],
    )


async def process_ticket_rma(
    db: AsyncSession,
    *,
    ticket: SupportTicket,
    body: SupportTicketRmaIn,
    actor: User,
) -> SupportTicket:
    wh = await db.get(Warehouse, body.warehouse_id)
    if wh is None:
        raise HTTPException(404, detail="RMA target warehouse not found")

    now = datetime.now(timezone.utc)
    note_txt = (body.notes or "").strip() or f"RMA {body.rma_action} on {ticket.ticket_number}"
    action = body.rma_action

    if action in ("return_to_stock", "return_damaged"):
        target_kit_id = body.kit_id or (ticket.kit_id if body.item_id is None else None)
        if target_kit_id is not None:
            kit = await db.get(Kit, target_kit_id)
            if kit is None:
                raise HTTPException(404, detail="Kit not found")
            kit.status = "working" if action == "return_to_stock" else "damaged"
            kit.current_warehouse_id = wh.id
            kit.current_location_id = wh.location_id
            kit.current_holder_user_id = None
            kit.sold_to_contact_id = None
            kit.sold_order_id = None
            kit.sold_at = None
            db.add(
                Movement(
                    id=uuid.uuid4(),
                    kit_id=kit.id,
                    qty=None,
                    to_warehouse_id=wh.id,
                    to_location_id=wh.location_id,
                    reason="return",
                    note=note_txt,
                    created_by=actor.id,
                )
            )
        elif body.item_id is not None:
            it = await db.get(Item, body.item_id)
            if it is None:
                raise HTTPException(404, detail="Catalogue item not found")
            level = (
                await db.execute(
                    select(StockLevel).where(
                        StockLevel.item_id == it.id, StockLevel.warehouse_id == wh.id
                    )
                )
            ).scalars().first()
            if level is None:
                level = StockLevel(id=uuid.uuid4(), item_id=it.id, warehouse_id=wh.id, qty=0, damaged_qty=0)
                db.add(level)
                await db.flush()
            if action == "return_to_stock":
                level.qty = int(level.qty or 0) + body.qty
            else:
                level.damaged_qty = int(level.damaged_qty or 0) + body.qty
            db.add(
                Movement(
                    id=uuid.uuid4(),
                    item_id=it.id,
                    qty=body.qty,
                    to_warehouse_id=wh.id,
                    reason="return",
                    note=note_txt,
                    created_by=actor.id,
                )
            )
        else:
            raise HTTPException(400, detail="Provide either kit_id or item_id for RMA return")

    elif action == "kit_swap":
        defective_id = body.kit_id or ticket.kit_id
        if defective_id is None or body.replacement_kit_id is None:
            raise HTTPException(400, detail="kit_swap requires both defective kit_id and replacement_kit_id")
        defective = await db.get(Kit, defective_id)
        rep = await db.get(Kit, body.replacement_kit_id)
        if defective is None or rep is None:
            raise HTTPException(404, detail="Defective or replacement kit not found")
        if rep.status != "working" or rep.current_holder_user_id is not None:
            raise HTTPException(409, detail="Replacement kit must be working and sitting in a warehouse")

        # Return defective kit as damaged to warehouse ledger
        defective.status = "damaged"
        defective.current_warehouse_id = wh.id
        defective.current_location_id = wh.location_id
        defective.current_holder_user_id = None
        defective.sold_to_contact_id = None
        defective.sold_order_id = None
        defective.sold_at = None
        db.add(
            Movement(
                id=uuid.uuid4(),
                kit_id=defective.id,
                to_warehouse_id=wh.id,
                to_location_id=wh.location_id,
                reason="return",
                note=f"RMA swap return ({ticket.ticket_number})",
                created_by=actor.id,
            )
        )

        # Dispatch replacement kit as sold
        rep_from_wh = rep.current_warehouse_id
        rep_from_loc = rep.current_location_id
        rep.status = "sold"
        rep.sold_to_contact_id = ticket.contact_id
        rep.sold_order_id = ticket.shop_order_id
        rep.sold_at = now
        rep.current_holder_user_id = None
        db.add(
            Movement(
                id=uuid.uuid4(),
                kit_id=rep.id,
                from_warehouse_id=rep_from_wh,
                from_location_id=rep_from_loc,
                reason="sold",
                note=f"RMA swap dispatch ({ticket.ticket_number})",
                created_by=actor.id,
            )
        )

        ticket.kit_id = rep.id
        ticket.serial_number_ref = rep.label
        if ticket.coverage_id:
            cov = await db.get(HardwareCoverage, ticket.coverage_id)
            if cov:
                cov.kit_id = rep.id
                cov.serial_number = rep.label

    elif action == "part_replacement":
        if body.item_id is None:
            raise HTTPException(400, detail="part_replacement requires item_id")
        level = (
            await db.execute(
                select(StockLevel).where(
                    StockLevel.item_id == body.item_id, StockLevel.warehouse_id == wh.id
                )
            )
        ).scalars().first()
        avail = int(level.qty or 0) if level else 0
        if avail < body.qty:
            raise HTTPException(409, detail=f"Only {avail} unit(s) available in selected warehouse")
        level.qty = avail - body.qty
        db.add(
            Movement(
                id=uuid.uuid4(),
                item_id=body.item_id,
                qty=body.qty,
                from_warehouse_id=wh.id,
                reason="sold",
                note=f"RMA replacement ({ticket.ticket_number})",
                created_by=actor.id,
            )
        )

    if body.consume_care_plus_incident and ticket.coverage_id:
        await record_coverage_incident(
            db,
            coverage_id=ticket.coverage_id,
            data={
                "ticket_id": ticket.id,
                "incident_type": "accidental_damage",
                "counts_toward_allowance": True,
                "summary": f"RMA {action} for {ticket.ticket_number}",
                "resolution_notes": note_txt,
                "replacement_kit_id": body.replacement_kit_id,
            },
            actor_user_id=actor.id,
            commit=False,
        )

    ticket.rma_warehouse_id = wh.id
    ticket.rma_action = action
    ticket.rma_processed_at = now
    ticket.status = "resolved"
    ticket.resolved_at = now
    ticket.updated_at = now

    db.add(
        SupportTicketMessage(
            id=uuid.uuid4(),
            ticket_id=ticket.id,
            author_type="system",
            author_user_id=actor.id,
            author_name=actor.full_name,
            is_internal_note=False,
            body=f"RMA completed ({action.replace('_', ' ')} at {wh.name}): {note_txt}",
        )
    )

    await db.commit()
    await db.refresh(ticket)
    return ticket
