"""Clients Hub service (M3) built on Spine Contact & Organization identities."""

from __future__ import annotations

import uuid
from datetime import datetime, timezone

from fastapi import HTTPException
from sqlalchemy import delete as sa_delete, func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.inventory.commercial_document import CommercialDocument
from app.models.inventory.coverage import HardwareCoverage
from app.models.inventory.kit import Kit
from app.models.inventory.shop_order import ShopOrder
from app.models.inventory.support_ticket import SupportTicket
from app.models.sessions.registration import Registration
from app.models.spine.contact import Contact
from app.models.spine.organization import Organization
from app.models.user import User
from app.models.website_newsletter import WebsiteLead
from app.schemas.inventory.clients import (
    ClientCoverageBrief,
    ClientDocumentBrief,
    ClientIndividualDetailOut,
    ClientIndividualOut,
    ClientOrderBrief,
    ClientOrganizationContactBrief,
    ClientOrganizationDetailOut,
    ClientOrganizationOut,
    ClientProgramRequestBrief,
    ClientTicketBrief,
)
from app.services.spine.identity import (
    ensure_alias,
    normalize_email,
    normalize_phone,
    replace_user_email,
    resolve_or_create_contact,
)
from app.services.spine.role_history import record_role_diff


def _clean_opt(val: str | None) -> str | None:
    if val is None:
        return None
    s = val.strip()
    return s or None


def is_contact_lead(contact: Contact) -> bool:
    roles = set(contact.contact_roles or [])
    if "client" in roles or "customer" in roles:
        return False
    return "lead" in roles


async def promote_contact_to_client(
    db: AsyncSession,
    contact: Contact,
    *,
    source: str,
    actor_user_id: uuid.UUID | None = None,
) -> None:
    """Upgrade a contact (e.g. from 'lead') to a full 'client'."""
    roles_before = list(contact.contact_roles or [])
    roles_after = sorted({r for r in roles_before if r != "lead"} | {"client"})
    if roles_after != sorted(roles_before):
        contact.contact_roles = roles_after
        await record_role_diff(
            db,
            contact.id,
            roles_before,
            roles_after,
            source=source,
            changed_by_user_id=actor_user_id,
        )
    if contact.lifecycle_stage in (None, "subscriber", "lead"):
        contact.lifecycle_stage = "customer"
    if contact.client_deleted_at is not None:
        contact.client_deleted_at = None


async def set_contact_client_stage(
    db: AsyncSession,
    contact: Contact,
    stage: str,
    *,
    source: str = "client_hub",
    actor_user_id: uuid.UUID | None = None,
) -> None:
    """Explicitly set a contact's commercial stage to 'lead' or 'client'."""
    if stage == "client":
        await promote_contact_to_client(db, contact, source=source, actor_user_id=actor_user_id)
        return
    if stage == "lead":
        roles_before = list(contact.contact_roles or [])
        roles_after = sorted({r for r in roles_before if r not in ("client", "customer")} | {"lead"})
        if roles_after != sorted(roles_before):
            contact.contact_roles = roles_after
            await record_role_diff(
                db,
                contact.id,
                roles_before,
                roles_after,
                source=source,
                changed_by_user_id=actor_user_id,
            )
        contact.lifecycle_stage = "lead"


async def ensure_contact_lead_or_client(
    db: AsyncSession,
    *,
    full_name: str,
    email: str | None = None,
    phone: str | None = None,
    organization_name: str | None = None,
    source: str = "program_estimator",
) -> Contact:
    """Auto-link a program request submitter to Spine Contact.

    New contacts get tagged as 'lead'. Existing contacts who are already
    'client'/'customer' keep their client status without being downgraded.
    """
    clean_name = (full_name or "").strip() or (email or "Lead").split("@")[0]
    clean_org = _clean_opt(organization_name)
    contact, _ = await resolve_or_create_contact(
        db,
        full_name=clean_name,
        phone=_clean_opt(phone),
        email=_clean_opt(email),
        contact_roles=["lead"],
        lifecycle_stage="lead",
        role_event_source=source,
        organization_name=clean_org,
    )
    roles = list(contact.contact_roles or [])
    if "client" in roles or "customer" in roles:
        if "lead" in roles:
            contact.contact_roles = sorted(r for r in roles if r != "lead")
    else:
        if "lead" not in roles:
            contact.contact_roles = sorted([*roles, "lead"])
        if contact.lifecycle_stage in (None, "subscriber"):
            contact.lifecycle_stage = "lead"
    if contact.client_deleted_at is not None:
        contact.client_deleted_at = None
    await db.flush()
    return contact


async def _get_other_portal_roles(db: AsyncSession, contact: Contact) -> list[str]:
    """Return non-sales portal roles held by this contact (empty means client/lead-only)."""
    roles: set[str] = {
        r for r in (contact.contact_roles or []) if r not in ("client", "customer", "lead")
    }
    linked_user = (
        await db.execute(select(User).where(User.contact_id == contact.id))
    ).scalars().first()
    if linked_user is not None:
        for r in linked_user.role_values:
            roles.add(r)
        if not roles:
            roles.add("portal_user")
    has_reg = await db.scalar(
        select(func.count(Registration.id)).where(Registration.contact_id == contact.id)
    )
    if (has_reg or 0) > 0:
        roles.add("student")
    return sorted(roles)


def _doc_brief(doc: CommercialDocument) -> ClientDocumentBrief:
    return ClientDocumentBrief(
        id=doc.id,
        doc_type=doc.doc_type,
        doc_number=doc.doc_number,
        status=doc.status,
        title=doc.title,
        issue_date=doc.issue_date,
        due_or_valid_date=doc.due_or_valid_date,
        total_aed=round(float(doc.total_aed or 0), 2),
        created_at=doc.created_at,
    )


def _order_brief(order: ShopOrder) -> ClientOrderBrief:
    return ClientOrderBrief(
        id=order.id,
        order_number=order.order_number,
        customer_name=order.customer_name,
        customer_email=order.customer_email,
        status=order.status,
        order_type=order.order_type,
        labels=list(order.labels or []),
        total_amount_aed=round(float(order.total_amount_aed or 0), 2),
        currency=order.currency,
        created_at=order.created_at,
    )


def _compute_doc_totals(docs: list[CommercialDocument]) -> tuple[float, float]:
    invoiced = 0.0
    paid = 0.0
    for d in docs:
        if d.status == "void":
            continue
        amt = float(d.total_aed or 0)
        if d.doc_type == "invoice":
            invoiced += amt
            if d.status == "paid":
                paid += amt
        elif d.doc_type == "receipt":
            paid += amt
    return round(invoiced, 2), round(paid, 2)


async def list_individual_clients(
    db: AsyncSession,
    *,
    q: str | None = None,
    clients_only: bool = True,
    stage: str | None = None,
    limit: int = 100,
    offset: int = 0,
) -> list[ClientIndividualOut]:
    limit = max(1, min(limit, 200))
    offset = max(0, offset)

    stmt = select(Contact).where(
        Contact.merged_into_id.is_(None),
        Contact.client_deleted_at.is_(None),
    )
    search = _clean_opt(q)
    if search:
        pattern = f"%{search}%"
        stmt = stmt.where(
            or_(
                Contact.full_name.ilike(pattern),
                Contact.email.ilike(pattern),
                Contact.primary_phone_e164.ilike(pattern),
                Contact.trn.ilike(pattern),
            )
        )
    elif clients_only:
        stmt = stmt.where(
            or_(
                Contact.contact_roles.overlap(["client", "customer", "lead"]),
                Contact.lifecycle_stage == "customer",
                Contact.id.in_(
                    select(ShopOrder.contact_id).where(ShopOrder.contact_id.is_not(None))
                ),
                Contact.id.in_(
                    select(CommercialDocument.contact_id).where(
                        CommercialDocument.contact_id.is_not(None)
                    )
                ),
                Contact.id.in_(
                    select(WebsiteLead.contact_id).where(
                        WebsiteLead.contact_id.is_not(None),
                        WebsiteLead.lead_type == "estimator",
                    )
                ),
            )
        )

    stmt = stmt.order_by(Contact.full_name.asc()).limit(limit).offset(offset)
    contacts = list((await db.execute(stmt)).scalars().all())
    if stage == "lead":
        contacts = [c for c in contacts if is_contact_lead(c)]
    elif stage == "client":
        contacts = [c for c in contacts if not is_contact_lead(c)]
    if not contacts:
        return []

    c_ids = [c.id for c in contacts]
    org_ids = {c.organization_id for c in contacts if c.organization_id}
    org_names: dict[uuid.UUID, str] = {}
    if org_ids:
        org_rows = (
            await db.execute(select(Organization.id, Organization.name_latin).where(Organization.id.in_(org_ids)))
        ).all()
        org_names = {oid: name for oid, name in org_rows}

    order_counts_rows = (
        await db.execute(
            select(ShopOrder.contact_id, func.count(ShopOrder.id))
            .where(ShopOrder.contact_id.in_(c_ids))
            .group_by(ShopOrder.contact_id)
        )
    ).all()
    order_counts = {cid: int(cnt) for cid, cnt in order_counts_rows if cid}

    doc_counts_rows = (
        await db.execute(
            select(CommercialDocument.contact_id, func.count(CommercialDocument.id))
            .where(CommercialDocument.contact_id.in_(c_ids))
            .group_by(CommercialDocument.contact_id)
        )
    ).all()
    doc_counts = {cid: int(cnt) for cid, cnt in doc_counts_rows if cid}

    pr_counts_rows = (
        await db.execute(
            select(WebsiteLead.contact_id, func.count(WebsiteLead.id))
            .where(
                WebsiteLead.contact_id.in_(c_ids),
                WebsiteLead.lead_type == "estimator",
            )
            .group_by(WebsiteLead.contact_id)
        )
    ).all()
    pr_counts = {cid: int(cnt) for cid, cnt in pr_counts_rows if cid}

    return [
        ClientIndividualOut(
            id=c.id,
            full_name=c.full_name,
            email=c.email,
            primary_phone_e164=c.primary_phone_e164,
            whatsapp_e164=c.whatsapp_e164,
            country=c.country,
            city=c.city,
            trn=c.trn,
            billing_address=c.billing_address,
            organization_id=c.organization_id,
            organization_name=org_names.get(c.organization_id) if c.organization_id else None,
            contact_roles=list(c.contact_roles or []),
            lifecycle_stage=c.lifecycle_stage,
            is_lead=is_contact_lead(c),
            notes=c.notes,
            order_count=order_counts.get(c.id, 0),
            document_count=doc_counts.get(c.id, 0),
            program_request_count=pr_counts.get(c.id, 0),
            created_at=c.created_at,
            updated_at=c.updated_at,
        )
        for c in contacts
    ]


async def get_individual_client_detail(
    db: AsyncSession, contact_id: uuid.UUID
) -> ClientIndividualDetailOut:
    contact = await db.get(Contact, contact_id)
    if contact is None or contact.merged_into_id is not None:
        raise HTTPException(404, detail="Client contact not found")

    org_name = None
    if contact.organization_id:
        org = await db.get(Organization, contact.organization_id)
        org_name = org.name_latin if org else None

    order_filter = ShopOrder.contact_id == contact.id
    if contact.email:
        order_filter = or_(
            ShopOrder.contact_id == contact.id,
            func.lower(ShopOrder.customer_email) == contact.email.lower(),
        )
    orders = list(
        (
            await db.execute(
                select(ShopOrder).where(order_filter).order_by(ShopOrder.created_at.desc())
            )
        )
        .scalars()
        .all()
    )

    docs = list(
        (
            await db.execute(
                select(CommercialDocument)
                .where(CommercialDocument.contact_id == contact.id)
                .order_by(CommercialDocument.issue_date.desc(), CommercialDocument.created_at.desc())
            )
        )
        .scalars()
        .all()
    )
    invoiced_aed, paid_aed = _compute_doc_totals(docs)

    order_ids = [o.id for o in orders]
    cov_conds = [HardwareCoverage.contact_id == contact.id]
    if order_ids:
        cov_conds.append(HardwareCoverage.shop_order_id.in_(order_ids))
    coverages = list(
        (
            await db.execute(
                select(HardwareCoverage)
                .where(or_(*cov_conds))
                .order_by(HardwareCoverage.created_at.desc())
            )
        )
        .scalars()
        .all()
    )

    tkt_conds = [SupportTicket.contact_id == contact.id]
    if contact.email:
        tkt_conds.append(func.lower(SupportTicket.customer_email) == contact.email.lower())
    tickets = list(
        (
            await db.execute(
                select(SupportTicket)
                .where(or_(*tkt_conds))
                .order_by(SupportTicket.created_at.desc())
            )
        )
        .scalars()
        .all()
    )

    pr_conds = [WebsiteLead.contact_id == contact.id]
    if contact.email:
        pr_conds.append(func.lower(WebsiteLead.email) == contact.email.lower())
    program_requests = list(
        (
            await db.execute(
                select(WebsiteLead)
                .where(WebsiteLead.lead_type == "estimator", or_(*pr_conds))
                .order_by(WebsiteLead.created_at.desc())
            )
        )
        .scalars()
        .all()
    )

    other_roles = await _get_other_portal_roles(db, contact)

    return ClientIndividualDetailOut(
        id=contact.id,
        full_name=contact.full_name,
        email=contact.email,
        primary_phone_e164=contact.primary_phone_e164,
        whatsapp_e164=contact.whatsapp_e164,
        country=contact.country,
        city=contact.city,
        trn=contact.trn,
        billing_address=contact.billing_address,
        organization_id=contact.organization_id,
        organization_name=org_name,
        contact_roles=list(contact.contact_roles or []),
        lifecycle_stage=contact.lifecycle_stage,
        is_lead=is_contact_lead(contact),
        notes=contact.notes,
        order_count=len(orders),
        document_count=len(docs),
        program_request_count=len(program_requests),
        created_at=contact.created_at,
        updated_at=contact.updated_at,
        orders=[_order_brief(o) for o in orders],
        documents=[_doc_brief(d) for d in docs],
        coverages=[
            ClientCoverageBrief(
                id=c.id,
                coverage_number=c.coverage_number,
                product_name=c.product_name,
                serial_number=c.serial_number,
                plan_tier=c.plan_tier,
                status=c.status,
                warranty_expires_at=c.warranty_expires_at,
                care_plus_expires_at=c.care_plus_expires_at,
                incidents_used=int(c.incidents_used or 0),
                max_incidents=int(c.max_incidents or 0),
            )
            for c in coverages
        ],
        tickets=[
            ClientTicketBrief(
                id=t.id,
                ticket_number=t.ticket_number,
                subject=t.subject,
                category=t.category,
                status=t.status,
                priority=t.priority,
                created_at=t.created_at,
            )
            for t in tickets
        ],
        program_requests=[
            ClientProgramRequestBrief(
                id=pr.id,
                reference_code=pr.reference_code,
                request_mode=pr.request_mode,
                program_name=pr.program_name,
                audience_label=pr.audience_label,
                participants=pr.participants,
                cohorts=pr.cohorts,
                estimated_total_aed=pr.estimated_total_aed,
                status=pr.status,
                labels=list(pr.labels or []),
                created_at=pr.created_at,
            )
            for pr in program_requests
        ],
        has_other_portal_roles=bool(other_roles),
        other_portal_roles=other_roles,
        total_orders=len(orders),
        total_invoiced_aed=invoiced_aed,
        total_paid_aed=paid_aed,
    )


async def create_individual_client(
    db: AsyncSession, *, actor_user_id: uuid.UUID, data: dict
) -> ClientIndividualDetailOut:
    full_name = data["full_name"].strip()
    if len(full_name) < 2:
        raise HTTPException(422, detail="Client name must be at least 2 characters")

    org_id = data.get("organization_id")
    if org_id is not None:
        org = await db.get(Organization, org_id)
        if org is None:
            raise HTTPException(404, detail="Selected organization not found")

    contact, _ = await resolve_or_create_contact(
        db,
        full_name=full_name,
        phone=_clean_opt(data.get("primary_phone_e164")),
        email=_clean_opt(data.get("email")),
        contact_roles=["client"],
        country=_clean_opt(data.get("country")),
        city=_clean_opt(data.get("city")),
        lifecycle_stage="customer",
        role_event_source="client_hub",
        organization_name=_clean_opt(data.get("organization_name")),
        organization_id=org_id,
    )

    requested_stage = data.get("client_stage") or "client"
    await set_contact_client_stage(
        db,
        contact,
        requested_stage,
        source="client_hub",
        actor_user_id=actor_user_id,
    )

    wa = normalize_phone(_clean_opt(data.get("whatsapp_e164")))
    if wa and not contact.whatsapp_e164:
        contact.whatsapp_e164 = wa
    trn = _clean_opt(data.get("trn"))
    if trn is not None and not contact.trn:
        contact.trn = trn
    billing_address = _clean_opt(data.get("billing_address"))
    if billing_address is not None and not contact.billing_address:
        contact.billing_address = billing_address
    notes = _clean_opt(data.get("notes"))
    if notes is not None and not contact.notes:
        contact.notes = notes
    if org_id is not None and contact.organization_id is None:
        contact.organization_id = org_id

    await db.commit()
    await db.refresh(contact)
    return await get_individual_client_detail(db, contact.id)


async def update_individual_client(
    db: AsyncSession, *, contact_id: uuid.UUID, data: dict
) -> ClientIndividualDetailOut:
    contact = await db.get(Contact, contact_id)
    if contact is None or contact.merged_into_id is not None:
        raise HTTPException(404, detail="Client contact not found")

    if "organization_id" in data and data["organization_id"] is not None:
        org = await db.get(Organization, data["organization_id"])
        if org is None:
            raise HTTPException(404, detail="Selected organization not found")

    if "full_name" in data and data["full_name"] is not None:
        name = data["full_name"].strip()
        if len(name) < 2:
            raise HTTPException(422, detail="Client name must be at least 2 characters")
        contact.full_name = name

    if "email" in data:
        new_email = normalize_email(_clean_opt(data["email"]))
        old_email = normalize_email(contact.email)
        if new_email and new_email != old_email:
            linked_user = (
                await db.execute(select(User).where(User.contact_id == contact.id))
            ).scalars().first()
            if linked_user is not None:
                dup_user = await db.scalar(
                    select(User.id).where(
                        func.lower(User.email) == new_email,
                        User.id != linked_user.id,
                    )
                )
                if dup_user is not None:
                    raise HTTPException(409, detail="Another user account already uses this email")
                await replace_user_email(db, linked_user, new_email)
            else:
                contact.email = new_email
                await ensure_alias(db, contact.id, "email", new_email)
        elif new_email is None:
            linked_user = (
                await db.execute(select(User).where(User.contact_id == contact.id))
            ).scalars().first()
            if linked_user is not None:
                raise HTTPException(400, detail="Cannot clear email on a contact with a login account")
            contact.email = None

    if "primary_phone_e164" in data:
        norm_phone = normalize_phone(_clean_opt(data["primary_phone_e164"]))
        contact.primary_phone_e164 = norm_phone
        if norm_phone:
            await ensure_alias(db, contact.id, "phone", norm_phone)

    if "whatsapp_e164" in data:
        contact.whatsapp_e164 = normalize_phone(_clean_opt(data["whatsapp_e164"]))

    for field in ("country", "city", "trn", "billing_address", "notes", "lifecycle_stage"):
        if field in data:
            val = data[field]
            setattr(contact, field, _clean_opt(val) if isinstance(val, str) or val is None else val)

    if data.get("client_stage") in ("lead", "client"):
        await set_contact_client_stage(
            db, contact, data["client_stage"], source="client_hub"
        )

    if "organization_id" in data:
        contact.organization_id = data["organization_id"]
    elif "organization_name" in data:
        clean_org_name = _clean_opt(data["organization_name"])
        if clean_org_name is None:
            contact.organization_id = None
        else:
            existing_org = (
                await db.execute(
                    select(Organization).where(
                        func.lower(Organization.name_latin) == clean_org_name.lower()
                    )
                )
            ).scalars().first()
            if existing_org is None:
                existing_org = Organization(
                    id=uuid.uuid4(),
                    name_latin=clean_org_name,
                    org_type="company",
                )
                db.add(existing_org)
                await db.flush()
            contact.organization_id = existing_org.id

    await db.commit()
    await db.refresh(contact)
    return await get_individual_client_detail(db, contact.id)


async def delete_individual_client(
    db: AsyncSession,
    *,
    contact_id: uuid.UUID,
    mode: str = "hard",
    delete_records: bool = False,
    actor_user_id: uuid.UUID | None = None,
) -> None:
    contact = await db.get(Contact, contact_id)
    if contact is None or contact.merged_into_id is not None:
        raise HTTPException(404, detail="Client not found")

    if mode not in ("hard", "hide"):
        raise HTTPException(422, detail="Delete mode must be 'hard' or 'hide'")

    other_roles = await _get_other_portal_roles(db, contact)

    async def _delete_or_unlink_sales_records(delete_all: bool) -> None:
        order_ids = list(
            (await db.execute(select(ShopOrder.id).where(ShopOrder.contact_id == contact.id)))
            .scalars()
            .all()
        )
        if delete_all:
            if order_ids:
                await db.execute(
                    update(Kit)
                    .where(
                        or_(
                            Kit.sold_to_contact_id == contact.id,
                            Kit.sold_order_id.in_(order_ids),
                        )
                    )
                    .values(sold_to_contact_id=None, sold_order_id=None)
                )
            else:
                await db.execute(
                    update(Kit)
                    .where(Kit.sold_to_contact_id == contact.id)
                    .values(sold_to_contact_id=None)
                )
            await db.execute(
                sa_delete(CommercialDocument).where(CommercialDocument.contact_id == contact.id)
            )
            await db.execute(
                sa_delete(HardwareCoverage).where(HardwareCoverage.contact_id == contact.id)
            )
            await db.execute(
                sa_delete(SupportTicket).where(SupportTicket.contact_id == contact.id)
            )
            await db.execute(
                sa_delete(WebsiteLead).where(
                    WebsiteLead.contact_id == contact.id,
                    WebsiteLead.lead_type == "estimator",
                )
            )
            if order_ids:
                orders = list(
                    (await db.execute(select(ShopOrder).where(ShopOrder.id.in_(order_ids))))
                    .scalars()
                    .all()
                )
                for o in orders:
                    await db.delete(o)
        else:
            await db.execute(
                update(Kit)
                .where(Kit.sold_to_contact_id == contact.id)
                .values(sold_to_contact_id=None)
            )
            await db.execute(
                update(CommercialDocument)
                .where(CommercialDocument.contact_id == contact.id)
                .values(contact_id=None)
            )
            await db.execute(
                update(HardwareCoverage)
                .where(HardwareCoverage.contact_id == contact.id)
                .values(contact_id=None)
            )
            await db.execute(
                update(SupportTicket)
                .where(SupportTicket.contact_id == contact.id)
                .values(contact_id=None)
            )
            await db.execute(
                update(WebsiteLead)
                .where(WebsiteLead.contact_id == contact.id)
                .values(contact_id=None)
            )
            await db.execute(
                update(ShopOrder)
                .where(ShopOrder.contact_id == contact.id)
                .values(contact_id=None)
            )

    # Case 1: Person holds other portal roles (student, instructor, intern, user account, etc.)
    # Only strip their client/lead profile — never delete the contact or touch other roles.
    if other_roles:
        roles_before = list(contact.contact_roles or [])
        non_sales_roles = [r for r in roles_before if r not in ("client", "customer", "lead")]
        if non_sales_roles != roles_before:
            contact.contact_roles = non_sales_roles
            await record_role_diff(
                db,
                contact.id,
                roles_before,
                non_sales_roles,
                source="client_profile_removed",
                changed_by_user_id=actor_user_id,
            )
        if contact.lifecycle_stage == "customer":
            contact.lifecycle_stage = "subscriber"
        contact.client_deleted_at = datetime.now(timezone.utc)
        await _delete_or_unlink_sales_records(delete_all=delete_records)
        await db.commit()
        return

    # Case 2: Client/Lead-only contact — either hide (soft-delete) or delete completely
    if mode == "hide":
        roles_before = list(contact.contact_roles or [])
        stripped = [r for r in roles_before if r not in ("client", "customer", "lead")]
        if stripped != roles_before:
            contact.contact_roles = stripped
            await record_role_diff(
                db,
                contact.id,
                roles_before,
                stripped,
                source="client_hidden",
                changed_by_user_id=actor_user_id,
            )
        contact.client_deleted_at = datetime.now(timezone.utc)
        await db.commit()
        return

    # mode == "hard": permanently delete contact (and optionally its orders & docs)
    await _delete_or_unlink_sales_records(delete_all=delete_records)
    await db.flush()
    await db.delete(contact)
    await db.commit()


async def list_organization_clients(
    db: AsyncSession,
    *,
    q: str | None = None,
    limit: int = 100,
    offset: int = 0,
) -> list[ClientOrganizationOut]:
    limit = max(1, min(limit, 200))
    offset = max(0, offset)

    stmt = (
        select(Organization)
        .where(Organization.owner_user_id.is_(None))
        .order_by(Organization.name_latin.asc())
    )
    search = _clean_opt(q)
    if search:
        pattern = f"%{search}%"
        stmt = stmt.where(
            or_(
                Organization.name_latin.ilike(pattern),
                Organization.name_arabic.ilike(pattern),
                Organization.trn.ilike(pattern),
                Organization.billing_email.ilike(pattern),
                Organization.city.ilike(pattern),
                Organization.country.ilike(pattern),
            )
        )

    orgs = list((await db.execute(stmt.limit(limit).offset(offset))).scalars().all())
    if not orgs:
        return []

    org_ids = [o.id for o in orgs]
    pc_ids = {o.primary_contact_id for o in orgs if o.primary_contact_id}
    pc_names: dict[uuid.UUID, str] = {}
    if pc_ids:
        pc_rows = (
            await db.execute(select(Contact.id, Contact.full_name).where(Contact.id.in_(pc_ids)))
        ).all()
        pc_names = {cid: cname for cid, cname in pc_rows}

    c_counts_rows = (
        await db.execute(
            select(Contact.organization_id, func.count(Contact.id))
            .where(Contact.organization_id.in_(org_ids), Contact.merged_into_id.is_(None))
            .group_by(Contact.organization_id)
        )
    ).all()
    c_counts = {oid: int(cnt) for oid, cnt in c_counts_rows if oid}

    o_counts_rows = (
        await db.execute(
            select(ShopOrder.organization_id, func.count(ShopOrder.id))
            .where(ShopOrder.organization_id.in_(org_ids))
            .group_by(ShopOrder.organization_id)
        )
    ).all()
    o_counts = {oid: int(cnt) for oid, cnt in o_counts_rows if oid}

    d_counts_rows = (
        await db.execute(
            select(CommercialDocument.organization_id, func.count(CommercialDocument.id))
            .where(CommercialDocument.organization_id.in_(org_ids))
            .group_by(CommercialDocument.organization_id)
        )
    ).all()
    d_counts = {oid: int(cnt) for oid, cnt in d_counts_rows if oid}

    return [
        ClientOrganizationOut(
            id=o.id,
            name_latin=o.name_latin,
            name_arabic=o.name_arabic,
            org_type=o.org_type,
            country=o.country,
            city=o.city,
            trn=o.trn,
            billing_address=o.billing_address,
            billing_email=o.billing_email,
            billing_phone=o.billing_phone,
            commercial_notes=o.commercial_notes,
            primary_contact_id=o.primary_contact_id,
            primary_contact_name=pc_names.get(o.primary_contact_id) if o.primary_contact_id else None,
            contact_count=c_counts.get(o.id, 0),
            order_count=o_counts.get(o.id, 0),
            document_count=d_counts.get(o.id, 0),
            created_at=o.created_at,
        )
        for o in orgs
    ]


async def get_organization_client_detail(
    db: AsyncSession, org_id: uuid.UUID
) -> ClientOrganizationDetailOut:
    org = await db.get(Organization, org_id)
    if org is None:
        raise HTTPException(404, detail="Client organization not found")

    primary_name = None
    if org.primary_contact_id:
        pc = await db.get(Contact, org.primary_contact_id)
        primary_name = pc.full_name if pc else None

    contacts = list(
        (
            await db.execute(
                select(Contact)
                .where(Contact.organization_id == org.id, Contact.merged_into_id.is_(None))
                .order_by(Contact.full_name.asc())
            )
        )
        .scalars()
        .all()
    )

    orders = list(
        (
            await db.execute(
                select(ShopOrder)
                .where(ShopOrder.organization_id == org.id)
                .order_by(ShopOrder.created_at.desc())
            )
        )
        .scalars()
        .all()
    )

    docs = list(
        (
            await db.execute(
                select(CommercialDocument)
                .where(CommercialDocument.organization_id == org.id)
                .order_by(CommercialDocument.issue_date.desc(), CommercialDocument.created_at.desc())
            )
        )
        .scalars()
        .all()
    )
    invoiced_aed, paid_aed = _compute_doc_totals(docs)

    return ClientOrganizationDetailOut(
        id=org.id,
        name_latin=org.name_latin,
        name_arabic=org.name_arabic,
        org_type=org.org_type,
        country=org.country,
        city=org.city,
        trn=org.trn,
        billing_address=org.billing_address,
        billing_email=org.billing_email,
        billing_phone=org.billing_phone,
        commercial_notes=org.commercial_notes,
        primary_contact_id=org.primary_contact_id,
        primary_contact_name=primary_name,
        contact_count=len(contacts),
        order_count=len(orders),
        document_count=len(docs),
        created_at=org.created_at,
        contacts=[
            ClientOrganizationContactBrief(
                id=c.id,
                full_name=c.full_name,
                email=c.email,
                primary_phone_e164=c.primary_phone_e164,
                trn=c.trn,
            )
            for c in contacts
        ],
        orders=[_order_brief(o) for o in orders],
        documents=[_doc_brief(d) for d in docs],
        total_orders=len(orders),
        total_invoiced_aed=invoiced_aed,
        total_paid_aed=paid_aed,
    )


async def create_organization_client(
    db: AsyncSession, *, data: dict
) -> ClientOrganizationDetailOut:
    name_latin = data["name_latin"].strip()
    if len(name_latin) < 2:
        raise HTTPException(422, detail="Organization name must be at least 2 characters")

    dup = await db.scalar(
        select(Organization.id).where(func.lower(Organization.name_latin) == name_latin.lower())
    )
    if dup is not None:
        raise HTTPException(409, detail=f"Organization '{name_latin}' already exists")

    pc_id = data.get("primary_contact_id")
    if pc_id is not None:
        pc = await db.get(Contact, pc_id)
        if pc is None:
            raise HTTPException(404, detail="Primary contact not found")

    org = Organization(
        id=uuid.uuid4(),
        name_latin=name_latin,
        name_arabic=_clean_opt(data.get("name_arabic")),
        org_type=(_clean_opt(data.get("org_type")) or "company"),
        country=_clean_opt(data.get("country")),
        city=_clean_opt(data.get("city")),
        trn=_clean_opt(data.get("trn")),
        billing_address=_clean_opt(data.get("billing_address")),
        billing_email=normalize_email(_clean_opt(data.get("billing_email"))),
        billing_phone=_clean_opt(data.get("billing_phone")),
        commercial_notes=_clean_opt(data.get("commercial_notes")),
        primary_contact_id=pc_id,
    )
    db.add(org)
    await db.commit()
    await db.refresh(org)
    return await get_organization_client_detail(db, org.id)


async def update_organization_client(
    db: AsyncSession, *, org_id: uuid.UUID, data: dict
) -> ClientOrganizationDetailOut:
    org = await db.get(Organization, org_id)
    if org is None:
        raise HTTPException(404, detail="Client organization not found")

    if "name_latin" in data and data["name_latin"] is not None:
        name = data["name_latin"].strip()
        if len(name) < 2:
            raise HTTPException(422, detail="Organization name must be at least 2 characters")
        clash = await db.scalar(
            select(Organization.id).where(
                func.lower(Organization.name_latin) == name.lower(),
                Organization.id != org.id,
            )
        )
        if clash is not None:
            raise HTTPException(409, detail=f"Organization '{name}' already exists")
        org.name_latin = name

    if "primary_contact_id" in data:
        pc_id = data["primary_contact_id"]
        if pc_id is not None:
            pc = await db.get(Contact, pc_id)
            if pc is None:
                raise HTTPException(404, detail="Primary contact not found")
        org.primary_contact_id = pc_id

    if "billing_email" in data:
        org.billing_email = normalize_email(_clean_opt(data["billing_email"]))

    for field in (
        "name_arabic",
        "org_type",
        "country",
        "city",
        "trn",
        "billing_address",
        "billing_phone",
        "commercial_notes",
    ):
        if field in data:
            val = data[field]
            if field == "org_type" and not _clean_opt(val):
                continue
            setattr(org, field, _clean_opt(val) if isinstance(val, str) or val is None else val)

    await db.commit()
    await db.refresh(org)
    return await get_organization_client_detail(db, org.id)
