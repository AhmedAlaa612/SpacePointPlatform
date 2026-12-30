"""Sales Leads, Curated Pool, Pending Approvals, and Website Leads bridge."""

from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone

from fastapi import HTTPException
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.inventory.commercial_document import CommercialDocument
from app.models.inventory.shop_item import ShopItem
from app.models.sales.assignment import SalesAssignment
from app.models.sales.commission import SalesCommission
from app.models.sales.config import SalesPipelineStage
from app.models.sales.lead import (
    SalesLead,
    SalesLeadActivity,
    SalesLeadOffering,
    SalesLeadProduct,
    SalesLeadRead,
)
from app.models.spine.contact import Contact
from app.models.spine.organization import Organization
from app.models.user import User
from app.models.website_estimator import WebsiteEstimatorProgram
from app.models.website_newsletter import WebsiteLead
from app.schemas.pagination import build_page, clamp_pagination
from app.schemas.sales import (
    AccountContactOut,
    AccountDocumentOut,
    AccountHistoryOut,
    AccountOrgSummaryOut,
    AccountRelatedLeadOut,
    ActivityOut,
    AdminLeadOut,
    BulkLeadsActionIn,
    CloseLostIn,
    CloseWonIn,
    LeadActivityCreateIn,
    LeadAttachmentOut,
    LeadContactItem,
    LeadCountsOut,
    LeadLinkItem,
    LeadParkIn,
    LeadPoolVisibilityIn,
    LeadReadOut,
    PartnerLeadSubmitIn,
    PendingLeadDecisionIn,
    PoolLeadOut,
    PoolQuestionAnswerIn,
    PoolQuestionIn,
    PoolQuestionOut,
    SalesAdminOwnerOut,
    TeamLeadCreateIn,
    TeamLeadUpdateIn,
    WebsiteLeadForSalesOut,
)
from app.services import storage
from app.services.notification import create_notification
from app.services.contractor_agreements import assert_partner_can_claim_or_submit
from app.services.sales.config import (
    ensure_sales_defaults_seeded,
    get_rules,
    get_time_limits,
    resolve_commission_rate_pct,
)
from app.services.sales.duplicates import normalize_domain
from app.services.spine.identity import resolve_or_create_contact


_VALID_LEAD_TYPES = ("programs", "products", "partnerships")


def _normalize_lead_types(
    raw: list[str] | None,
    *,
    has_offerings: bool = False,
    has_products: bool = False,
) -> list[str]:
    selected = {str(x).strip().lower() for x in (raw or []) if x}
    if has_offerings:
        selected.add("programs")
    if has_products:
        selected.add("products")
    return [k for k in _VALID_LEAD_TYPES if k in selected]


def _resolve_lead_types(
    lead: SalesLead,
    offering_ids: list[uuid.UUID] | list[str] | None = None,
    product_ids: list[uuid.UUID] | list[str] | None = None,
) -> list[str]:
    return _normalize_lead_types(
        list(lead.lead_types or []),
        has_offerings=bool(offering_ids),
        has_products=bool(product_ids),
    )


def _normalize_contacts(items: list[LeadContactItem] | None) -> list[dict]:
    if not items:
        return []
    out: list[dict] = []
    for item in items:
        name = (item.name or "").strip() or None
        role = (item.role or "").strip() or None
        email = (item.email or "").strip().lower() or None
        phone = (item.phone or "").strip() or None
        if not any((name, role, email, phone)):
            continue
        out.append({"name": name, "role": role, "email": email, "phone": phone})
    return out


def _normalize_links(items: list[LeadLinkItem] | None) -> list[dict]:
    if not items:
        return []
    out: list[dict] = []
    for item in items:
        url = (item.url or "").strip()
        if not url:
            continue
        label = (item.label or "").strip() or None
        out.append({"label": label, "url": url})
    return out


def _resolve_lead_contacts(lead: SalesLead) -> list[LeadContactItem]:
    raw = lead.contacts or []
    out: list[LeadContactItem] = []
    for item in raw:
        if not isinstance(item, dict):
            continue
        name = str(item.get("name") or "").strip() or None
        role = str(item.get("role") or "").strip() or None
        email = str(item.get("email") or "").strip() or None
        phone = str(item.get("phone") or "").strip() or None
        if any((name, role, email, phone)):
            out.append(LeadContactItem(name=name, role=role, email=email, phone=phone))
    if not out and any((lead.contact_name, lead.contact_email, lead.contact_phone)):
        out.append(
            LeadContactItem(
                name=(lead.contact_name or "").strip() or None,
                role=None,
                email=(lead.contact_email or "").strip() or None,
                phone=(lead.contact_phone or "").strip() or None,
            )
        )
    return out


def _resolve_lead_links(lead: SalesLead) -> list[LeadLinkItem]:
    raw = lead.links or []
    out: list[LeadLinkItem] = []
    for item in raw:
        if not isinstance(item, dict):
            continue
        url = str(item.get("url") or "").strip()
        if not url:
            continue
        label = str(item.get("label") or "").strip() or None
        out.append(LeadLinkItem(label=label, url=url))
    if not out and (lead.website_url or "").strip():
        out.append(LeadLinkItem(label="Website", url=lead.website_url.strip()))
    return out


def normalize_labels(raw: list[str] | None) -> list[str]:
    """Trim, drop blanks, dedupe case-insensitively while preserving order."""
    if not raw:
        return []
    out: list[str] = []
    seen: set[str] = set()
    for item in raw:
        clean = str(item or "").strip()[:48]
        if not clean:
            continue
        low = clean.lower()
        if low in seen:
            continue
        seen.add(low)
        out.append(clean)
        if len(out) >= 20:
            break
    return out


async def _notify_sales_admins_in_app(
    db: AsyncSession,
    *,
    title: str,
    body: str,
    notif_type: str,
    link: str = "/bd/leads",
    exclude_user_id: uuid.UUID | None = None,
) -> None:
    """In-app notification ONLY (never sends emails) for lead creation/import."""
    rows = (
        await db.execute(
            select(User.id).where(
                User.status == "active",
                or_(User.roles.any("admin"), User.roles.any("operations")),
            )
        )
    ).scalars().all()
    for uid in rows:
        if exclude_user_id is not None and uid == exclude_user_id:
            continue
        await create_notification(
            db,
            user_id=uid,
            title=title,
            body=body[:240],
            type=notif_type,
            link=link,
        )


async def list_sales_admin_owners(db: AsyncSession) -> list[SalesAdminOwnerOut]:
    rows = (
        (
            await db.execute(
                select(User)
                .where(
                    User.status == "active",
                    or_(User.roles.any("admin"), User.roles.any("operations")),
                )
                .order_by(User.full_name.asc())
            )
        )
        .scalars()
        .all()
    )
    return [SalesAdminOwnerOut(id=u.id, full_name=u.full_name, email=u.email) for u in rows]


async def _stage_label_map(db: AsyncSession) -> dict[str, str]:
    await ensure_sales_defaults_seeded(db)
    rows = (await db.execute(select(SalesPipelineStage))).scalars().all()
    return {r.key: r.label for r in rows}


async def _batch_lead_offerings(
    db: AsyncSession, lead_ids: list[uuid.UUID]
) -> dict[uuid.UUID, list[uuid.UUID]]:
    out: dict[uuid.UUID, list[uuid.UUID]] = {lid: [] for lid in lead_ids}
    if not lead_ids:
        return out
    rows = (
        await db.execute(
            select(SalesLeadOffering.lead_id, SalesLeadOffering.estimator_program_id).where(
                SalesLeadOffering.lead_id.in_(lead_ids)
            )
        )
    ).all()
    for lid, pid in rows:
        out.setdefault(lid, []).append(pid)
    return out


async def _batch_lead_products(
    db: AsyncSession, lead_ids: list[uuid.UUID]
) -> dict[uuid.UUID, list[uuid.UUID]]:
    out: dict[uuid.UUID, list[uuid.UUID]] = {lid: [] for lid in lead_ids}
    if not lead_ids:
        return out
    rows = (
        await db.execute(
            select(SalesLeadProduct.lead_id, SalesLeadProduct.shop_item_id).where(
                SalesLeadProduct.lead_id.in_(lead_ids)
            )
        )
    ).all()
    for lid, pid in rows:
        out.setdefault(lid, []).append(pid)
    return out


async def _batch_lead_pool_questions(
    db: AsyncSession,
    lead_ids: list[uuid.UUID],
    *,
    only_user_id: uuid.UUID | None = None,
) -> dict[uuid.UUID, list[PoolQuestionOut]]:
    out: dict[uuid.UUID, list[PoolQuestionOut]] = {lid: [] for lid in lead_ids}
    if not lead_ids:
        return out
    q = (
        select(SalesLeadActivity)
        .where(
            SalesLeadActivity.lead_id.in_(lead_ids),
            SalesLeadActivity.event_type == "pool_question",
        )
        .order_by(SalesLeadActivity.created_at.desc())
    )
    if only_user_id is not None:
        q = q.where(SalesLeadActivity.actor_user_id == only_user_id)
    rows = (await db.execute(q)).scalars().all()
    for r in rows:
        meta = r.metadata_json or {}
        ans = meta.get("answer")
        out.setdefault(r.lead_id, []).append(
            PoolQuestionOut(
                id=r.id,
                partner_name=r.actor_name,
                question=r.body,
                status="answered" if ans else "open",
                answer=ans,
                answered_by=meta.get("answered_by"),
                answered_at=meta.get("answered_at"),
                created_at=r.created_at,
            )
        )
    return out


async def _batch_lead_activities(
    db: AsyncSession, lead_ids: list[uuid.UUID]
) -> dict[uuid.UUID, list[ActivityOut]]:
    out: dict[uuid.UUID, list[ActivityOut]] = {lid: [] for lid in lead_ids}
    if not lead_ids:
        return out
    rows = (
        (
            await db.execute(
                select(SalesLeadActivity)
                .where(SalesLeadActivity.lead_id.in_(lead_ids))
                .order_by(SalesLeadActivity.created_at.desc())
            )
        )
        .scalars()
        .all()
    )
    for act in rows:
        out.setdefault(act.lead_id, []).append(
            ActivityOut(
                id=act.id,
                lead_id=act.lead_id,
                assignment_id=act.assignment_id,
                actor_name=act.actor_name,
                event_type=act.event_type,
                body=act.body,
                is_internal=act.is_internal,
                created_at=act.created_at,
            )
        )
    return out


async def _batch_lead_reads(
    db: AsyncSession, lead_ids: list[uuid.UUID]
) -> dict[uuid.UUID, list[LeadReadOut]]:
    out: dict[uuid.UUID, list[LeadReadOut]] = {lid: [] for lid in lead_ids}
    if not lead_ids:
        return out
    rows = (
        await db.execute(
            select(SalesLeadRead, User.full_name)
            .join(User, User.id == SalesLeadRead.user_id)
            .where(SalesLeadRead.lead_id.in_(lead_ids))
            .order_by(SalesLeadRead.last_read_at.desc())
        )
    ).all()
    for r, full_name in rows:
        out.setdefault(r.lead_id, []).append(
            LeadReadOut(
                user_id=r.user_id,
                full_name=full_name or "User",
                first_read_at=r.first_read_at,
                last_read_at=r.last_read_at,
            )
        )
    return out


async def mark_lead_read(
    db: AsyncSession, user: User, lead_id: uuid.UUID
) -> list[LeadReadOut]:
    lead = await db.get(SalesLead, lead_id)
    if not lead:
        raise HTTPException(status_code=404, detail="Lead not found")
    now = datetime.now(timezone.utc)
    existing = await db.get(SalesLeadRead, (lead_id, user.id))
    if existing:
        existing.last_read_at = now
    else:
        db.add(
            SalesLeadRead(
                lead_id=lead_id,
                user_id=user.id,
                first_read_at=now,
                last_read_at=now,
            )
        )
    await db.commit()
    return (await _batch_lead_reads(db, [lead_id])).get(lead_id, [])


async def hydrate_admin_leads(
    db: AsyncSession, leads: list[SalesLead], *, include_duplicates: bool = False
) -> list[AdminLeadOut]:
    if not leads:
        return []
    lead_ids = [l.id for l in leads]
    stage_labels = await _stage_label_map(db)
    off_map = await _batch_lead_offerings(db, lead_ids)
    prod_map = await _batch_lead_products(db, lead_ids)
    q_map = await _batch_lead_pool_questions(db, lead_ids)
    act_map = await _batch_lead_activities(db, lead_ids)
    reads_map = await _batch_lead_reads(db, lead_ids)

    sub_ids = list(
        {
            uid
            for l in leads
            for uid in (l.submitted_by_user_id, l.internal_owner_user_id)
            if uid is not None
        }
    )

    asg_rows = (
        await db.execute(
            select(
                SalesAssignment.id,
                SalesAssignment.lead_id,
                SalesAssignment.status,
                SalesAssignment.partner_user_id,
            )
            .where(SalesAssignment.lead_id.in_(lead_ids))
            .order_by(SalesAssignment.created_at.desc())
        )
    ).all()
    active_asg_map: dict[uuid.UUID, uuid.UUID] = {}
    active_partner_map: dict[uuid.UUID, uuid.UUID] = {}
    requested_asg_map: dict[uuid.UUID, uuid.UUID] = {}
    requested_count_map: dict[uuid.UUID, int] = {}
    latest_asg_map: dict[uuid.UUID, uuid.UUID] = {}
    for aid, lid, astatus, puid in asg_rows:
        if lid not in latest_asg_map:
            latest_asg_map[lid] = aid
        if astatus == "ongoing" and lid not in active_asg_map:
            active_asg_map[lid] = aid
            if puid is not None:
                active_partner_map[lid] = puid
                sub_ids.append(puid)
        elif astatus == "requested":
            requested_count_map[lid] = requested_count_map.get(lid, 0) + 1
            if lid not in requested_asg_map:
                requested_asg_map[lid] = aid

    user_names: dict[uuid.UUID, str] = {}
    if sub_ids:
        urows = (
            await db.execute(select(User.id, User.full_name).where(User.id.in_(list(set(sub_ids)))))
        ).all()
        user_names = {uid: uname for uid, uname in urows}

    result: list[AdminLeadOut] = []
    for l in leads:
        att_out: list[LeadAttachmentOut] = []
        for raw in (l.attachments or []):
            if not isinstance(raw, dict):
                continue
            signed_url: str | None = None
            bkt = raw.get("bucket")
            fpath = raw.get("file_path")
            if bkt and fpath:
                try:
                    signed_url = await storage.get_signed_url(bkt, fpath, expires_in=3600)
                except Exception:
                    signed_url = None
            att_out.append(
                LeadAttachmentOut(
                    id=str(raw.get("id") or ""),
                    filename=str(raw.get("filename") or "file"),
                    label=raw.get("label") or None,
                    url=signed_url,
                    content_type=raw.get("content_type"),
                    uploaded_by=raw.get("uploaded_by"),
                    uploaded_at=raw.get("uploaded_at"),
                )
            )
        assigned_puid = active_partner_map.get(l.id)
        result.append(
            AdminLeadOut(
                id=l.id,
                title=l.title,
                source=l.source,
                website_lead_id=l.website_lead_id,
                organization_id=l.organization_id,
                primary_contact_id=l.primary_contact_id,
                submitted_by_user_id=l.submitted_by_user_id,
                submitted_by_name=user_names.get(l.submitted_by_user_id) if l.submitted_by_user_id else None,
                internal_owner_user_id=l.internal_owner_user_id,
                internal_owner_name=user_names.get(l.internal_owner_user_id) if l.internal_owner_user_id else None,
                org_name=l.org_name,
                org_type=l.org_type,
                country=l.country,
                website_url=l.website_url,
                links=_resolve_lead_links(l),
                contact_name=l.contact_name,
                contact_email=l.contact_email,
                contact_phone=l.contact_phone,
                contacts=_resolve_lead_contacts(l),
                visibility=l.visibility or ("pool" if l.pool_status == "pool" else "internal"),
                pool_status=l.pool_status,
                stage_key=l.stage_key,
                stage_label=stage_labels.get(l.stage_key, l.stage_key),
                priority=l.priority,
                estimated_value_aed=float(l.estimated_value_aed or 0),
                business_case=l.business_case,
                existing_connection=l.existing_connection,
                labels=list(l.labels or []),
                next_action_at=l.next_action_at,
                next_action_note=l.next_action_note,
                parked_until=l.parked_until,
                park_reason=l.park_reason,
                is_anonymized_in_pool=l.is_anonymized_in_pool,
                hide_contact_details=bool(l.hide_contact_details),
                pool_label=l.pool_label,
                pool_fit_summary=l.pool_fit_summary,
                loss_reason=l.loss_reason,
                lead_types=_resolve_lead_types(l, off_map.get(l.id, []), prod_map.get(l.id, [])),
                offering_ids=off_map.get(l.id, []),
                product_ids=prod_map.get(l.id, []),
                attachments=att_out,
                questions=q_map.get(l.id, []),
                activities=act_map.get(l.id, []),
                reads=reads_map.get(l.id, []),
                pending_request_count=requested_count_map.get(l.id, 0),
                assigned_partner_user_id=assigned_puid,
                assigned_partner_name=user_names.get(assigned_puid) if assigned_puid else None,
                active_assignment_id=active_asg_map.get(l.id) or requested_asg_map.get(l.id),
                latest_assignment_id=latest_asg_map.get(l.id),
                created_at=l.created_at,
            )
        )
    return result


async def list_pool_paged(
    db: AsyncSession,
    partner_user: User,
    *,
    q: str | None = None,
    segment: str | None = None,
    country: str | None = None,
    offering_id: uuid.UUID | None = None,
    page: int = 1,
    page_size: int = 20,
) -> dict:
    safe_page, safe_size, offset = clamp_pagination(page, page_size)
    now = datetime.now(timezone.utc)
    filters = [
        SalesLead.visibility == "pool",
        SalesLead.pool_status == "pool",
        or_(SalesLead.parked_until.is_(None), SalesLead.parked_until <= now),
    ]
    if q:
        like_q = f"%{q.strip()}%"
        filters.append(
            SalesLead.pool_label.ilike(like_q)
            | SalesLead.country.ilike(like_q)
            | SalesLead.org_type.ilike(like_q)
            | ((SalesLead.is_anonymized_in_pool == False) & SalesLead.org_name.ilike(like_q))  # noqa: E712
        )
    if segment:
        filters.append(SalesLead.org_type == segment)
    if country:
        filters.append(SalesLead.country == country)
    if offering_id is not None:
        filters.append(
            SalesLead.id.in_(
                select(SalesLeadOffering.lead_id).where(
                    SalesLeadOffering.estimator_program_id == offering_id
                )
            )
        )

    total = (await db.execute(select(func.count(SalesLead.id)).where(*filters))).scalar() or 0
    rows = (
        (
            await db.execute(
                select(SalesLead)
                .where(*filters)
                .order_by(SalesLead.created_at.desc())
                .offset(offset)
                .limit(safe_size)
            )
        )
        .scalars()
        .all()
    )

    lead_ids = [r.id for r in rows]
    stage_labels = await _stage_label_map(db)
    off_map = await _batch_lead_offerings(db, lead_ids)
    prod_map = await _batch_lead_products(db, lead_ids)
    q_map = await _batch_lead_pool_questions(db, lead_ids, only_user_id=partner_user.id)

    requested_ids: set[uuid.UUID] = set()
    if lead_ids:
        req_rows = (
            await db.execute(
                select(SalesAssignment.lead_id).where(
                    SalesAssignment.lead_id.in_(lead_ids),
                    SalesAssignment.partner_user_id == partner_user.id,
                    SalesAssignment.status == "requested",
                )
            )
        ).scalars().all()
        requested_ids = set(req_rows)

    items = [
        PoolLeadOut(
            id=r.id,
            display_label=(r.pool_label or f"{r.org_type} ({r.country})")
            if r.is_anonymized_in_pool
            else r.org_name,
            org_type=r.org_type,
            country=r.country,
            source=r.source,
            stage_key=r.stage_key,
            stage_label=stage_labels.get(r.stage_key, r.stage_key),
            lead_types=_resolve_lead_types(r, off_map.get(r.id, []), prod_map.get(r.id, [])),
            offering_ids=off_map.get(r.id, []),
            product_ids=prod_map.get(r.id, []),
            is_anonymized=r.is_anonymized_in_pool,
            pool_fit_summary=r.pool_fit_summary,
            already_requested=r.id in requested_ids,
            questions=q_map.get(r.id, []),
            created_at=r.created_at,
        )
        for r in rows
    ]
    return build_page(items, total=int(total), page=safe_page, page_size=safe_size)


async def submit_partner_lead(
    db: AsyncSession, partner_user: User, body: PartnerLeadSubmitIn
) -> dict[str, str]:
    """Partner submits a self-sourced lead. Returns neutral zero-leakage confirmation."""
    await ensure_sales_defaults_seeded(db)
    await assert_partner_can_claim_or_submit(db, partner_user)
    valid_offerings = (
        (
            await db.execute(
                select(WebsiteEstimatorProgram).where(
                    WebsiteEstimatorProgram.id.in_(body.offering_ids),
                    WebsiteEstimatorProgram.show_in_sales == True,  # noqa: E712
                )
            )
        )
        .scalars()
        .all()
        if body.offering_ids
        else []
    )
    valid_products = (
        (
            await db.execute(
                select(ShopItem).where(
                    ShopItem.id.in_(body.product_ids),
                    ShopItem.is_published == True,  # noqa: E712
                )
            )
        )
        .scalars()
        .all()
        if body.product_ids
        else []
    )
    resolved_types = _normalize_lead_types(
        body.lead_types,
        has_offerings=bool(valid_offerings),
        has_products=bool(valid_products),
    )
    if not valid_offerings and not valid_products and "partnerships" not in resolved_types:
        raise HTTPException(
            status_code=422,
            detail="Select at least one program, product, or Partnerships",
        )

    lead = SalesLead(
        title=f"{body.org_name.strip()} Opportunity",
        source="BD Partner",
        submitted_by_user_id=partner_user.id,
        requested_track_key=body.track_key,
        org_name=body.org_name.strip(),
        org_type=body.org_type.strip(),
        country=body.country.strip(),
        website_url=body.website_url.strip() if body.website_url else None,
        website_domain=normalize_domain(body.website_url),
        contact_name=body.contact_name.strip() if body.contact_name else None,
        contact_email=str(body.contact_email).strip().lower() if body.contact_email else None,
        contact_phone=body.contact_phone.strip() if body.contact_phone else None,
        visibility="internal",
        pool_status="pending_approval",
        stage_key="target_id",
        priority="B",
        estimated_value_aed=body.estimated_value_aed,
        business_case=body.business_case.strip(),
        existing_connection=body.existing_connection.strip(),
        lead_types=resolved_types,
        is_anonymized_in_pool=True,
        pool_label=f"{body.org_type.strip()} ({body.country.strip()})",
    )
    db.add(lead)
    await db.flush()
    for off in valid_offerings:
        db.add(SalesLeadOffering(lead_id=lead.id, estimator_program_id=off.id))
    for prod in valid_products:
        db.add(SalesLeadProduct(lead_id=lead.id, shop_item_id=prod.id))
    db.add(
        SalesLeadActivity(
            lead_id=lead.id,
            actor_user_id=partner_user.id,
            actor_name=partner_user.full_name,
            event_type="submitted",
            body=body.business_case.strip(),
            is_internal=False,
        )
    )
    await _notify_sales_admins_in_app(
        db,
        title=f"New lead submitted: {lead.org_name}",
        body=f"{partner_user.full_name} submitted {lead.org_name} for review.",
        notif_type="sales_lead_submitted",
        link="/bd/leads",
    )
    await db.commit()
    return {"id": str(lead.id), "message": "Lead submitted for team review"}


async def list_pending_leads_admin(db: AsyncSession) -> list[AdminLeadOut]:
    rows = (
        (
            await db.execute(
                select(SalesLead)
                .where(SalesLead.pool_status == "pending_approval")
                .order_by(SalesLead.created_at.desc())
            )
        )
        .scalars()
        .all()
    )
    return await hydrate_admin_leads(db, rows, include_duplicates=True)


async def decide_pending_lead(
    db: AsyncSession,
    admin_user: User,
    lead_id: uuid.UUID,
    body: PendingLeadDecisionIn,
) -> AdminLeadOut:
    lead = await db.get(SalesLead, lead_id)
    if not lead:
        raise HTTPException(status_code=404, detail="Lead not found")
    if lead.pool_status != "pending_approval":
        raise HTTPException(status_code=400, detail="Lead is not pending approval")

    if body.action == "reject":
        lead.visibility = "internal"
        lead.pool_status = "rejected"
        lead.decision_reason = body.reason
        db.add(
            SalesLeadActivity(
                lead_id=lead.id,
                actor_user_id=admin_user.id,
                actor_name=admin_user.full_name,
                event_type="rejected",
                body=body.reason or "Submission rejected during duplicate/fit review.",
                is_internal=True,
            )
        )
        if lead.submitted_by_user_id:
            await create_notification(
                db,
                user_id=lead.submitted_by_user_id,
                title="Lead Submission Not Approved",
                body=f"Your submission for {lead.org_name} was not approved.",
                type="sales_lead_rejected",
                link="/partners/assignments",
            )
        await db.commit()
        return (await hydrate_admin_leads(db, [lead]))[0]

    # Link or create Organization
    org: Organization | None = None
    if body.link_organization_id:
        org = await db.get(Organization, body.link_organization_id)
        if not org:
            raise HTTPException(status_code=404, detail="Target organization not found")
    else:
        org = Organization(
            name_latin=lead.org_name,
            org_type=lead.org_type[:24],
            country=lead.country[:64],
            website_url=lead.website_url,
            website_domain=lead.website_domain,
            source=lead.source,
        )
        db.add(org)
        await db.flush()

    lead.organization_id = org.id
    if lead.contact_name and (lead.contact_email or lead.contact_phone):
        contact, _ = await resolve_or_create_contact(
            db,
            full_name=lead.contact_name,
            email=lead.contact_email,
            phone=lead.contact_phone,
            contact_roles=["other"],
            country=lead.country,
            lifecycle_stage="lead",
            role_event_source="sales_lead",
            organization_id=org.id,
        )
        contact.source = contact.source or lead.source
        lead.primary_contact_id = contact.id

    lead.is_anonymized_in_pool = body.is_anonymized_in_pool
    if body.pool_label:
        lead.pool_label = body.pool_label.strip()

    if body.action == "approve_to_pool":
        lead.visibility = "pool"
        lead.pool_status = "pool"
        db.add(
            SalesLeadActivity(
                lead_id=lead.id,
                actor_user_id=admin_user.id,
                actor_name=admin_user.full_name,
                event_type="approved",
                body="Approved to pool.",
                is_internal=False,
            )
        )
    else:
        if not lead.submitted_by_user_id:
            raise HTTPException(
                status_code=400, detail="Lead has no submitter user to assign"
            )
        rules = await get_rules(db)
        time_limits = await get_time_limits(db)
        track_key = lead.requested_track_key or "active_bd"
        rate_pct = resolve_commission_rate_pct(rules)
        now = datetime.now(timezone.utc)

        lead.visibility = "internal"
        lead.pool_status = "assigned"
        if lead.stage_key == "target_id":
            lead.stage_key = "initial_outreach"

        asg = SalesAssignment(
            lead_id=lead.id,
            partner_user_id=lead.submitted_by_user_id,
            intake_source="partner_submission",
            track_key=track_key,
            commission_rate_pct=rate_pct,
            status="ongoing",
            approved_by=admin_user.id,
            approved_at=now,
            last_update_at=now,
            expires_at=now + timedelta(days=time_limits.initial_protection_days),
        )
        db.add(asg)
        await db.flush()
        db.add(
            SalesLeadActivity(
                lead_id=lead.id,
                assignment_id=asg.id,
                actor_user_id=admin_user.id,
                actor_name=admin_user.full_name,
                event_type="approved",
                body="Approved and assigned to submitting partner.",
                is_internal=False,
            )
        )
        await create_notification(
            db,
            user_id=lead.submitted_by_user_id,
            title="Lead Approved & Assigned",
            body=f"{lead.org_name} is approved and active under your assignments.",
            type="sales_lead_approved",
            link="/partners/assignments",
        )

    await db.commit()
    return (await hydrate_admin_leads(db, [lead]))[0]


def _split_csv(val: str | None) -> list[str]:
    if not val:
        return []
    return [part.strip() for part in val.split(",") if part.strip()]


def build_admin_lead_filters(
    *,
    view: str | None = None,
    pool_status: str | None = None,
    q: str | None = None,
    owner_user_id: uuid.UUID | None = None,
    owner_user_ids: str | None = None,
    label: str | None = None,
    labels: str | None = None,
    segment: str | None = None,
    segments: str | None = None,
    country: str | None = None,
    stage_key: str | None = None,
    stage_keys: str | None = None,
    lead_types: str | None = None,
    category: str | None = None,
    now: datetime | None = None,
) -> list:
    now_dt = now or datetime.now(timezone.utc)
    filters: list = [SalesLead.pool_status != "rejected"]
    not_parked = or_(SalesLead.parked_until.is_(None), SalesLead.parked_until <= now_dt)

    if pool_status:
        filters.append(SalesLead.pool_status == pool_status)
    elif view == "internal":
        filters.extend(
            [
                SalesLead.visibility == "internal",
                SalesLead.pool_status == "internal",
                not_parked,
            ]
        )
    elif view == "pool":
        filters.extend(
            [
                SalesLead.visibility == "pool",
                SalesLead.pool_status == "pool",
                not_parked,
            ]
        )
    elif view == "assigned":
        filters.append(SalesLead.pool_status == "assigned")
    elif view == "overdue":
        filters.extend(
            [
                SalesLead.next_action_at.is_not(None),
                SalesLead.next_action_at < now_dt,
                SalesLead.pool_status.notin_(["closed_won", "closed_lost", "pending_approval", "rejected"]),
                not_parked,
            ]
        )
    elif view == "parked":
        filters.extend(
            [
                SalesLead.parked_until.is_not(None),
                SalesLead.parked_until > now_dt,
                SalesLead.pool_status.notin_(["closed_won", "closed_lost", "rejected"]),
            ]
        )
    else:
        filters.append(SalesLead.pool_status != "pending_approval")

    owner_list: list[uuid.UUID] = []
    if owner_user_id is not None:
        owner_list.append(owner_user_id)
    for raw_uid in _split_csv(owner_user_ids):
        try:
            owner_list.append(uuid.UUID(raw_uid))
        except ValueError:
            continue
    if owner_list:
        filters.append(SalesLead.internal_owner_user_id.in_(list(set(owner_list))))

    label_list = _split_csv(labels)
    if label and label.strip():
        label_list.append(label.strip())
    if label_list:
        filters.append(or_(*[SalesLead.labels.contains([lbl]) for lbl in label_list]))

    segment_list = _split_csv(segments)
    if segment and segment.strip():
        segment_list.append(segment.strip())
    if segment_list:
        filters.append(SalesLead.org_type.in_(list(set(segment_list))))

    if country and country.strip():
        filters.append(SalesLead.country == country.strip())

    stage_list = _split_csv(stage_keys)
    if stage_key and stage_key.strip():
        stage_list.append(stage_key.strip())
    if stage_list:
        filters.append(SalesLead.stage_key.in_(list(set(stage_list))))
    type_list = [t for t in (x.lower() for x in _split_csv(lead_types)) if t in _VALID_LEAD_TYPES]
    if type_list:
        filters.append(or_(*[SalesLead.lead_types.contains([t]) for t in type_list]))
    if category == "programs":
        filters.append(SalesLead.id.in_(select(SalesLeadOffering.lead_id)))
    elif category == "products":
        filters.append(SalesLead.id.in_(select(SalesLeadProduct.lead_id)))

    if q and q.strip():
        like_q = f"%{q.strip()}%"
        filters.append(
            or_(
                SalesLead.title.ilike(like_q),
                SalesLead.org_name.ilike(like_q),
                SalesLead.country.ilike(like_q),
                SalesLead.contact_name.ilike(like_q),
                SalesLead.contact_email.ilike(like_q),
                SalesLead.pool_label.ilike(like_q),
            )
        )
    return filters


async def get_admin_lead_counts(db: AsyncSession) -> LeadCountsOut:
    now_dt = datetime.now(timezone.utc)
    counts: dict[str, int] = {}
    for view_key in ("all", "internal", "pool", "assigned", "overdue", "parked"):
        flt = build_admin_lead_filters(view=view_key, now=now_dt)
        val = (await db.execute(select(func.count(SalesLead.id)).where(*flt))).scalar() or 0
        counts[view_key] = int(val)
    pending = (
        await db.execute(
            select(func.count(SalesLead.id)).where(SalesLead.pool_status == "pending_approval")
        )
    ).scalar() or 0
    counts["pending"] = int(pending)
    return LeadCountsOut(**counts)


async def list_admin_leads_paged(
    db: AsyncSession,
    *,
    view: str | None = None,
    pool_status: str | None = None,
    q: str | None = None,
    owner_user_id: uuid.UUID | None = None,
    owner_user_ids: str | None = None,
    label: str | None = None,
    labels: str | None = None,
    segment: str | None = None,
    segments: str | None = None,
    country: str | None = None,
    stage_key: str | None = None,
    stage_keys: str | None = None,
    lead_types: str | None = None,
    category: str | None = None,
    sort: str = "newest",
    page: int = 1,
    page_size: int = 20,
) -> dict:
    safe_page, safe_size, offset = clamp_pagination(page, page_size)
    filters = build_admin_lead_filters(
        view=view,
        pool_status=pool_status,
        q=q,
        owner_user_id=owner_user_id,
        owner_user_ids=owner_user_ids,
        label=label,
        labels=labels,
        segment=segment,
        segments=segments,
        country=country,
        stage_key=stage_key,
        stage_keys=stage_keys,
        lead_types=lead_types,
        category=category,
    )

    if sort == "value_desc":
        order_clause = [SalesLead.estimated_value_aed.desc(), SalesLead.created_at.desc()]
    elif sort == "next_action_asc":
        order_clause = [SalesLead.next_action_at.asc().nullslast(), SalesLead.created_at.desc()]
    else:
        order_clause = [SalesLead.created_at.desc()]

    total = (await db.execute(select(func.count(SalesLead.id)).where(*filters))).scalar() or 0
    rows = (
        (
            await db.execute(
                select(SalesLead)
                .where(*filters)
                .order_by(*order_clause)
                .offset(offset)
                .limit(safe_size)
            )
        )
        .scalars()
        .all()
    )
    items = await hydrate_admin_leads(db, rows, include_duplicates=False)
    return build_page(items, total=int(total), page=safe_page, page_size=safe_size)


async def create_team_lead(
    db: AsyncSession, admin_user: User, body: TeamLeadCreateIn
) -> AdminLeadOut:
    await ensure_sales_defaults_seeded(db)
    valid_offerings = (
        (
            await db.execute(
                select(WebsiteEstimatorProgram).where(
                    WebsiteEstimatorProgram.id.in_(body.offering_ids)
                )
            )
        )
        .scalars()
        .all()
        if body.offering_ids
        else []
    )
    valid_products = (
        (
            await db.execute(
                select(ShopItem).where(ShopItem.id.in_(body.product_ids))
            )
        )
        .scalars()
        .all()
        if body.product_ids
        else []
    )

    contacts_list = _normalize_contacts(body.contacts)
    if not contacts_list and any((body.contact_name, body.contact_email, body.contact_phone)):
        contacts_list = [
            {
                "name": body.contact_name.strip() if body.contact_name else None,
                "role": None,
                "email": str(body.contact_email).strip().lower() if body.contact_email else None,
                "phone": body.contact_phone.strip() if body.contact_phone else None,
            }
        ]
    links_list = _normalize_links(body.links)
    if not links_list and body.website_url and body.website_url.strip():
        links_list = [{"label": "Website", "url": body.website_url.strip()}]

    primary_website_url = links_list[0]["url"] if links_list else None
    primary_contact = contacts_list[0] if contacts_list else None

    org = Organization(
        name_latin=body.org_name.strip(),
        org_type=body.org_type[:24],
        country=body.country[:64],
        website_url=primary_website_url,
        website_domain=normalize_domain(primary_website_url),
        source=body.source,
    )
    db.add(org)
    await db.flush()

    contact_id: uuid.UUID | None = None
    for c in contacts_list:
        if c.get("name") and (c.get("email") or c.get("phone")):
            contact, _ = await resolve_or_create_contact(
                db,
                full_name=c["name"],
                email=c.get("email"),
                phone=c.get("phone"),
                contact_roles=["other"],
                country=body.country,
                lifecycle_stage="lead",
                role_event_source="sales_team_lead",
                organization_id=org.id,
            )
            contact.source = contact.source or body.source
            if contact_id is None:
                contact_id = contact.id

    vis = body.visibility if body.visibility in ("internal", "pool") else "pool"
    lead = SalesLead(
        title=f"{body.org_name.strip()} Opportunity",
        source=body.source,
        organization_id=org.id,
        primary_contact_id=contact_id,
        submitted_by_user_id=admin_user.id,
        internal_owner_user_id=body.internal_owner_user_id or admin_user.id,
        org_name=body.org_name.strip(),
        org_type=body.org_type.strip(),
        country=body.country.strip(),
        website_url=primary_website_url,
        website_domain=normalize_domain(primary_website_url),
        links=links_list,
        contact_name=primary_contact["name"] if primary_contact else None,
        contact_email=primary_contact["email"] if primary_contact else None,
        contact_phone=primary_contact["phone"] if primary_contact else None,
        contacts=contacts_list,
        visibility=vis,
        pool_status="pool" if vis == "pool" else "internal",
        stage_key="target_id",
        priority=body.priority,
        estimated_value_aed=body.estimated_value_aed,
        business_case=body.business_case,
        lead_types=_normalize_lead_types(
            body.lead_types,
            has_offerings=bool(valid_offerings),
            has_products=bool(valid_products),
        ),
        labels=normalize_labels(body.labels),
        next_action_at=body.next_action_at,
        next_action_note=body.next_action_note.strip() if body.next_action_note else None,
        is_anonymized_in_pool=body.is_anonymized_in_pool,
        hide_contact_details=body.hide_contact_details,
        pool_label=(body.pool_label or f"{body.org_type.strip()} ({body.country.strip()})").strip(),
        pool_fit_summary=body.pool_fit_summary,
    )
    db.add(lead)
    await db.flush()
    for off in valid_offerings:
        db.add(SalesLeadOffering(lead_id=lead.id, estimator_program_id=off.id))
    for prod in valid_products:
        db.add(SalesLeadProduct(lead_id=lead.id, shop_item_id=prod.id))
    db.add(
        SalesLeadActivity(
            lead_id=lead.id,
            actor_user_id=admin_user.id,
            actor_name=admin_user.full_name,
            event_type="submitted",
            body="Added to BD Pool." if vis == "pool" else "Added to internal lead library.",
            is_internal=(vis == "internal"),
        )
    )
    await _notify_sales_admins_in_app(
        db,
        title=f"New lead: {lead.org_name}",
        body=f"{admin_user.full_name} added {lead.org_name} ({'BD Pool' if vis == 'pool' else 'Internal'}).",
        notif_type="sales_lead_created",
        link="/bd/leads",
        exclude_user_id=admin_user.id,
    )
    await db.commit()
    return (await hydrate_admin_leads(db, [lead]))[0]


async def update_admin_lead(
    db: AsyncSession, admin_user: User, lead_id: uuid.UUID, body: TeamLeadUpdateIn
) -> AdminLeadOut:
    lead = await db.get(SalesLead, lead_id)
    if not lead:
        raise HTTPException(status_code=404, detail="Lead not found")

    old_stage = lead.stage_key
    for field in (
        "title",
        "org_name",
        "org_type",
        "country",
        "website_url",
        "contact_name",
        "contact_email",
        "contact_phone",
        "business_case",
        "stage_key",
        "priority",
        "estimated_value_aed",
        "is_anonymized_in_pool",
        "hide_contact_details",
        "pool_label",
        "pool_fit_summary",
    ):
        val = getattr(body, field)
        if val is not None:
            setattr(lead, field, val)
    if body.contacts is not None:
        normalized_contacts = _normalize_contacts(body.contacts)
        lead.contacts = normalized_contacts
        primary_c = normalized_contacts[0] if normalized_contacts else None
        lead.contact_name = primary_c["name"] if primary_c else None
        lead.contact_email = primary_c["email"] if primary_c else None
        lead.contact_phone = primary_c["phone"] if primary_c else None
    if body.links is not None:
        normalized_links = _normalize_links(body.links)
        lead.links = normalized_links
        primary_url = normalized_links[0]["url"] if normalized_links else None
        lead.website_url = primary_url
        lead.website_domain = normalize_domain(primary_url)
    elif body.website_url is not None:
        lead.website_domain = normalize_domain(body.website_url)
    if body.clear_internal_owner:
        lead.internal_owner_user_id = None
    elif body.internal_owner_user_id is not None:
        lead.internal_owner_user_id = body.internal_owner_user_id
    if body.labels is not None:
        lead.labels = normalize_labels(body.labels)
    if body.clear_next_action:
        lead.next_action_at = None
        lead.next_action_note = None
    else:
        if body.next_action_at is not None:
            lead.next_action_at = body.next_action_at
        if body.next_action_note is not None:
            lead.next_action_note = body.next_action_note.strip() or None

    if body.offering_ids is not None:
        old_rows = (
            await db.execute(
                select(SalesLeadOffering).where(SalesLeadOffering.lead_id == lead.id)
            )
        ).scalars().all()
        for r in old_rows:
            await db.delete(r)
        await db.flush()
        for pid in body.offering_ids:
            db.add(SalesLeadOffering(lead_id=lead.id, estimator_program_id=pid))

    if body.product_ids is not None:
        old_prod_rows = (
            await db.execute(
                select(SalesLeadProduct).where(SalesLeadProduct.lead_id == lead.id)
            )
        ).scalars().all()
        for r in old_prod_rows:
            await db.delete(r)
        await db.flush()
        for pid in body.product_ids:
            db.add(SalesLeadProduct(lead_id=lead.id, shop_item_id=pid))

    if body.lead_types is not None or body.offering_ids is not None or body.product_ids is not None:
        base_types = body.lead_types if body.lead_types is not None else list(lead.lead_types or [])
        has_off = (
            bool(body.offering_ids)
            if body.offering_ids is not None
            else bool(
                (
                    await db.execute(
                        select(SalesLeadOffering.estimator_program_id).where(
                            SalesLeadOffering.lead_id == lead.id
                        ).limit(1)
                    )
                ).first()
            )
        )
        has_prod = (
            bool(body.product_ids)
            if body.product_ids is not None
            else bool(
                (
                    await db.execute(
                        select(SalesLeadProduct.shop_item_id).where(
                            SalesLeadProduct.lead_id == lead.id
                        ).limit(1)
                    )
                ).first()
            )
        )
        lead.lead_types = _normalize_lead_types(
            base_types,
            has_offerings=has_off,
            has_products=has_prod,
        )

    if body.stage_key and body.stage_key != old_stage:
        stage_labels = await _stage_label_map(db)
        db.add(
            SalesLeadActivity(
                lead_id=lead.id,
                actor_user_id=admin_user.id,
                actor_name=admin_user.full_name,
                event_type="stage_changed",
                body=f"Stage changed to {stage_labels.get(body.stage_key, body.stage_key)}.",
                is_internal=False,
            )
        )

    await db.commit()
    return (await hydrate_admin_leads(db, [lead]))[0]


async def list_website_leads_for_sales_paged(
    db: AsyncSession, *, page: int = 1, page_size: int = 20
) -> dict:
    safe_page, safe_size, offset = clamp_pagination(page, page_size)
    filters = [WebsiteLead.lead_type != "newsletter"]
    total = (await db.execute(select(func.count(WebsiteLead.id)).where(*filters))).scalar() or 0
    rows = (
        (
            await db.execute(
                select(WebsiteLead)
                .where(*filters)
                .order_by(WebsiteLead.created_at.desc())
                .offset(offset)
                .limit(safe_size)
            )
        )
        .scalars()
        .all()
    )
    wl_ids = [r.id for r in rows]
    promoted: dict[uuid.UUID, uuid.UUID] = {}
    if wl_ids:
        sl_rows = (
            await db.execute(
                select(SalesLead.website_lead_id, SalesLead.id).where(
                    SalesLead.website_lead_id.in_(wl_ids)
                )
            )
        ).all()
        promoted = {w_id: sl_id for w_id, sl_id in sl_rows if w_id is not None}

    items = [
        WebsiteLeadForSalesOut(
            id=r.id,
            reference_code=r.reference_code,
            organization_name=r.organization_name,
            contact_name=r.contact_name,
            email=r.email,
            location_pref=r.location_pref,
            program_slug=r.program_slug,
            program_name=r.program_name,
            participants=r.participants,
            estimated_total_aed=r.estimated_total_aed,
            status=r.status,
            sent_to_pool=r.id in promoted,
            sales_lead_id=promoted.get(r.id),
            created_at=r.created_at,
        )
        for r in rows
    ]
    return build_page(items, total=int(total), page=safe_page, page_size=safe_size)


async def send_website_lead_to_pool(
    db: AsyncSession, admin_user: User, website_lead_id: uuid.UUID
) -> AdminLeadOut:
    wl = await db.get(WebsiteLead, website_lead_id)
    if not wl:
        raise HTTPException(status_code=404, detail="Website inquiry not found")

    existing = (
        await db.execute(
            select(SalesLead).where(SalesLead.website_lead_id == website_lead_id)
        )
    ).scalars().first()
    if existing:
        return (await hydrate_admin_leads(db, [existing]))[0]

    org_name = (wl.organization_name or wl.contact_name or wl.email).strip()
    org_type = (wl.audience_label or "School / School Group")[:64]
    country = (wl.location_pref or "UAE")[:100]

    matched_prog = None
    if wl.program_slug:
        matched_prog = (
            await db.execute(
                select(WebsiteEstimatorProgram).where(
                    WebsiteEstimatorProgram.slug == wl.program_slug
                )
            )
        ).scalars().first()

    lead = SalesLead(
        title=f"{org_name} Inquiry",
        source="Website",
        website_lead_id=wl.id,
        primary_contact_id=wl.contact_id,
        submitted_by_user_id=admin_user.id,
        internal_owner_user_id=admin_user.id,
        org_name=org_name,
        org_type=org_type,
        country=country,
        contact_name=wl.contact_name,
        contact_email=wl.email,
        contact_phone=wl.phone,
        visibility="pool",
        pool_status="pool",
        stage_key="target_id",
        priority="A",
        estimated_value_aed=float(wl.estimated_total_aed or 0),
        business_case=wl.goal_text or f"Promoted from Website Inquiry {wl.reference_code or wl.id}.",
        is_anonymized_in_pool=True,
        pool_label=f"{org_type} ({country})",
    )
    db.add(lead)
    await db.flush()
    if matched_prog:
        db.add(SalesLeadOffering(lead_id=lead.id, estimator_program_id=matched_prog.id))
    db.add(
        SalesLeadActivity(
            lead_id=lead.id,
            actor_user_id=admin_user.id,
            actor_name=admin_user.full_name,
            event_type="submitted",
            body=f"Sent from Website Program Requests ({wl.reference_code or wl.id}) to BD Pool.",
            is_internal=False,
        )
    )
    await db.commit()
    return (await hydrate_admin_leads(db, [lead]))[0]


SALES_LEAD_ATTACHMENTS_BUCKET = "sales-lead-attachments"


async def upload_lead_attachment(
    db: AsyncSession,
    admin_user: User,
    lead_id: uuid.UUID,
    file_bytes: bytes,
    filename: str,
    content_type: str | None = None,
    label: str | None = None,
) -> AdminLeadOut:
    lead = await db.get(SalesLead, lead_id)
    if not lead:
        raise HTTPException(status_code=404, detail="Lead not found")

    att_id = str(uuid.uuid4())
    safe_name = (
        "".join(ch if ch.isalnum() or ch in (".", "-", "_") else "_" for ch in (filename or "file"))
        .strip("_")
        or "attachment"
    )
    file_path = f"{lead.id}/{att_id}_{safe_name}"
    await storage.upload_to_path(
        SALES_LEAD_ATTACHMENTS_BUCKET,
        file_path,
        file_bytes,
        content_type or "application/octet-stream",
    )
    now_iso = datetime.now(timezone.utc).isoformat()
    next_atts = list(lead.attachments or [])
    clean_label = (label or "").strip() or None
    next_atts.append(
        {
            "id": att_id,
            "filename": filename or safe_name,
            "label": clean_label,
            "bucket": SALES_LEAD_ATTACHMENTS_BUCKET,
            "file_path": file_path,
            "content_type": content_type,
            "uploaded_by": admin_user.full_name,
            "uploaded_at": now_iso,
        }
    )
    lead.attachments = next_atts
    db.add(
        SalesLeadActivity(
            lead_id=lead.id,
            actor_user_id=admin_user.id,
            actor_name=admin_user.full_name,
            event_type="attachment_added",
            body=f"Uploaded attachment: {filename or safe_name}",
            is_internal=False,
        )
    )
    await db.commit()
    return (await hydrate_admin_leads(db, [lead]))[0]


async def delete_lead_attachment(
    db: AsyncSession, lead_id: uuid.UUID, attachment_id: str
) -> AdminLeadOut:
    lead = await db.get(SalesLead, lead_id)
    if not lead:
        raise HTTPException(status_code=404, detail="Lead not found")

    remaining = []
    removed = None
    for item in (lead.attachments or []):
        if isinstance(item, dict) and str(item.get("id")) == attachment_id:
            removed = item
        else:
            remaining.append(item)
    if removed is None:
        raise HTTPException(status_code=404, detail="Attachment not found")

    if removed.get("bucket") and removed.get("file_path"):
        try:
            await storage.delete_file(removed["bucket"], removed["file_path"])
        except Exception:
            pass
    lead.attachments = remaining
    await db.commit()
    return (await hydrate_admin_leads(db, [lead]))[0]


async def ask_pool_lead_question(
    db: AsyncSession,
    partner_user: User,
    lead_id: uuid.UUID,
    body: PoolQuestionIn,
) -> PoolQuestionOut:
    lead = await db.get(SalesLead, lead_id)
    if not lead or lead.pool_status != "pool":
        raise HTTPException(status_code=404, detail="Pool lead not found")

    act = SalesLeadActivity(
        lead_id=lead.id,
        actor_user_id=partner_user.id,
        actor_name=partner_user.full_name,
        event_type="pool_question",
        body=body.question.strip(),
        metadata_json={"status": "open"},
        is_internal=False,
    )
    db.add(act)
    await db.flush()

    admins = (
        await db.execute(select(User).where(User.roles.any("admin")))
    ).scalars().all()
    for admin in admins:
        await create_notification(
            db,
            user_id=admin.id,
            title=f"Pool Lead Question: {lead.org_name}",
            body=f"{partner_user.full_name} asked: {body.question.strip()[:140]}",
            type="sales_pool_question",
            link="/bd/leads",
        )
    await db.commit()
    await db.refresh(act)
    return PoolQuestionOut(
        id=act.id,
        partner_name=act.actor_name,
        question=act.body,
        status="open",
        answer=None,
        answered_by=None,
        answered_at=None,
        created_at=act.created_at,
    )


async def answer_pool_lead_question(
    db: AsyncSession,
    admin_user: User,
    lead_id: uuid.UUID,
    question_id: uuid.UUID,
    body: PoolQuestionAnswerIn,
) -> AdminLeadOut:
    lead = await db.get(SalesLead, lead_id)
    if not lead:
        raise HTTPException(status_code=404, detail="Lead not found")

    act = await db.get(SalesLeadActivity, question_id)
    if not act or act.lead_id != lead.id or act.event_type != "pool_question":
        raise HTTPException(status_code=404, detail="Question not found")

    now_iso = datetime.now(timezone.utc).isoformat()
    meta = dict(act.metadata_json or {})
    meta.update(
        {
            "status": "answered",
            "answer": body.answer.strip(),
            "answered_by": admin_user.full_name,
            "answered_at": now_iso,
        }
    )
    act.metadata_json = meta

    if act.actor_user_id:
        display_lbl = (
            lead.pool_label or f"{lead.org_type} ({lead.country})"
            if lead.is_anonymized_in_pool
            else lead.org_name
        )
        await create_notification(
            db,
            user_id=act.actor_user_id,
            title=f"Answer on Pool Lead: {display_lbl}",
            body=body.answer.strip()[:160],
            type="sales_pool_answer",
            link="/partners/pool",
        )

    await db.commit()
    return (await hydrate_admin_leads(db, [lead]))[0]


# ── CRM Library Actions (Activity, Pool Visibility, Park, Internal Close, Bulk, History) ──
async def log_lead_activity(
    db: AsyncSession, admin_user: User, lead_id: uuid.UUID, body: LeadActivityCreateIn
) -> AdminLeadOut:
    lead = await db.get(SalesLead, lead_id)
    if not lead:
        raise HTTPException(status_code=404, detail="Lead not found")

    activity_body = body.body.strip()
    followup_parts: list[str] = []
    if body.next_action_at is not None:
        followup_parts.append(body.next_action_at.strftime("%d %b %Y"))
    if body.next_action_note and body.next_action_note.strip():
        followup_parts.append(body.next_action_note.strip())
    if followup_parts:
        activity_body = f"{activity_body}\n\nNext follow-up: {' — '.join(followup_parts)}"

    db.add(
        SalesLeadActivity(
            lead_id=lead.id,
            actor_user_id=admin_user.id,
            actor_name=admin_user.full_name,
            event_type=body.event_type,
            body=activity_body,
            is_internal=body.is_internal,
        )
    )
    if body.next_action_at is not None:
        lead.next_action_at = body.next_action_at
    if body.next_action_note is not None:
        lead.next_action_note = body.next_action_note.strip() or None
    await db.commit()
    return (await hydrate_admin_leads(db, [lead]))[0]


async def set_lead_pool_visibility(
    db: AsyncSession, admin_user: User, lead_id: uuid.UUID, body: LeadPoolVisibilityIn
) -> AdminLeadOut:
    lead = await db.get(SalesLead, lead_id)
    if not lead:
        raise HTTPException(status_code=404, detail="Lead not found")
    if lead.pool_status in ("closed_won", "closed_lost", "rejected", "pending_approval"):
        raise HTTPException(
            status_code=400,
            detail=f"Cannot change pool visibility for a {lead.pool_status.replace('_', ' ')} lead",
        )
    if lead.pool_status == "assigned":
        raise HTTPException(
            status_code=400,
            detail="Return the active assignment to pool before changing visibility",
        )

    if body.is_anonymized_in_pool is not None:
        lead.is_anonymized_in_pool = body.is_anonymized_in_pool
    if body.hide_contact_details is not None:
        lead.hide_contact_details = body.hide_contact_details
    if body.pool_label is not None:
        lead.pool_label = body.pool_label.strip() or f"{lead.org_type} ({lead.country})"
    if body.pool_fit_summary is not None:
        lead.pool_fit_summary = body.pool_fit_summary.strip() or None

    if body.visibility == "pool":
        lead.visibility = "pool"
        lead.pool_status = "pool"
        lead.parked_until = None
        lead.park_reason = None
        if not lead.pool_label:
            lead.pool_label = f"{lead.org_type} ({lead.country})"
        db.add(
            SalesLeadActivity(
                lead_id=lead.id,
                actor_user_id=admin_user.id,
                actor_name=admin_user.full_name,
                event_type="pushed_to_pool",
                body="Published to BD Pool.",
                is_internal=False,
            )
        )
    else:
        lead.visibility = "internal"
        lead.pool_status = "internal"
        open_reqs = (
            (
                await db.execute(
                    select(SalesAssignment).where(
                        SalesAssignment.lead_id == lead.id,
                        SalesAssignment.status == "requested",
                    )
                )
            )
            .scalars()
            .all()
        )
        anon_label = (
            (lead.pool_label or f"{lead.org_type} ({lead.country})")
            if lead.is_anonymized_in_pool
            else lead.org_name
        )
        for req in open_reqs:
            req.status = "closed"
            req.close_outcome = "voided"
            req.decision_reason = "Opportunity withdrawn from BD Pool."
            await create_notification(
                db,
                user_id=req.partner_user_id,
                title="Opportunity Withdrawn",
                body=f"{anon_label} is no longer available in the BD Pool.",
                type="sales_assignment_rejected",
                link="/partners/assignments",
            )
        db.add(
            SalesLeadActivity(
                lead_id=lead.id,
                actor_user_id=admin_user.id,
                actor_name=admin_user.full_name,
                event_type="pulled_from_pool",
                body=(
                    f"Pulled from BD Pool back to internal library ({len(open_reqs)} pending request(s) voided)."
                    if open_reqs
                    else "Pulled from BD Pool back to internal library."
                ),
                is_internal=True,
            )
        )

    await db.commit()
    return (await hydrate_admin_leads(db, [lead]))[0]


async def park_lead(
    db: AsyncSession, admin_user: User, lead_id: uuid.UUID, body: LeadParkIn
) -> AdminLeadOut:
    lead = await db.get(SalesLead, lead_id)
    if not lead:
        raise HTTPException(status_code=404, detail="Lead not found")
    if lead.pool_status in ("closed_won", "closed_lost", "rejected"):
        raise HTTPException(status_code=400, detail="Cannot park a closed lead")
    lead.parked_until = body.parked_until
    lead.park_reason = body.park_reason.strip() if body.park_reason else None
    until_str = body.parked_until.strftime("%d %b %Y")
    msg = f"Parked until {until_str}."
    if lead.park_reason:
        msg += f" Reason: {lead.park_reason}"
    db.add(
        SalesLeadActivity(
            lead_id=lead.id,
            actor_user_id=admin_user.id,
            actor_name=admin_user.full_name,
            event_type="parked",
            body=msg,
            is_internal=True,
        )
    )
    await db.commit()
    return (await hydrate_admin_leads(db, [lead]))[0]


async def unpark_lead(
    db: AsyncSession, admin_user: User, lead_id: uuid.UUID
) -> AdminLeadOut:
    lead = await db.get(SalesLead, lead_id)
    if not lead:
        raise HTTPException(status_code=404, detail="Lead not found")
    lead.parked_until = None
    lead.park_reason = None
    db.add(
        SalesLeadActivity(
            lead_id=lead.id,
            actor_user_id=admin_user.id,
            actor_name=admin_user.full_name,
            event_type="unparked",
            body="Unparked and returned to active list.",
            is_internal=True,
        )
    )
    await db.commit()
    return (await hydrate_admin_leads(db, [lead]))[0]


async def close_lead_lost(
    db: AsyncSession, admin_user: User, lead_id: uuid.UUID, body: CloseLostIn
) -> AdminLeadOut:
    lead = await db.get(SalesLead, lead_id)
    if not lead:
        raise HTTPException(status_code=404, detail="Lead not found")

    ongoing = (
        await db.execute(
            select(SalesAssignment).where(
                SalesAssignment.lead_id == lead.id,
                SalesAssignment.status == "ongoing",
            )
        )
    ).scalars().first()
    if ongoing is not None:
        from app.services.sales.assignments import close_assignment_lost

        await close_assignment_lost(db, admin_user, ongoing.id, body.loss_reason, body.notes)
        lead = await db.get(SalesLead, lead_id)
        lead.visibility = "internal"
        lead.parked_until = None
        await db.commit()
        return (await hydrate_admin_leads(db, [lead]))[0]

    open_reqs = (
        await db.execute(
            select(SalesAssignment).where(
                SalesAssignment.lead_id == lead.id,
                SalesAssignment.status == "requested",
            )
        )
    ).scalars().all()
    for req in open_reqs:
        req.status = "closed"
        req.close_outcome = "voided"
        req.decision_reason = "Opportunity closed."

    lead.visibility = "internal"
    lead.pool_status = "closed_lost"
    lead.loss_reason = body.loss_reason.strip()
    lead.parked_until = None
    lead.park_reason = None
    msg = f"Closed Lost ({lead.loss_reason})"
    if body.notes and body.notes.strip():
        msg += f": {body.notes.strip()}"
    db.add(
        SalesLeadActivity(
            lead_id=lead.id,
            actor_user_id=admin_user.id,
            actor_name=admin_user.full_name,
            event_type="closed_lost",
            body=msg,
            is_internal=True,
        )
    )
    await db.commit()
    return (await hydrate_admin_leads(db, [lead]))[0]


async def close_lead_won(
    db: AsyncSession, admin_user: User, lead_id: uuid.UUID, body: CloseWonIn | None = None
) -> AdminLeadOut:
    payload = body or CloseWonIn()
    lead = await db.get(SalesLead, lead_id)
    if not lead:
        raise HTTPException(status_code=404, detail="Lead not found")

    ongoing = (
        await db.execute(
            select(SalesAssignment).where(
                SalesAssignment.lead_id == lead.id,
                SalesAssignment.status == "ongoing",
            )
        )
    ).scalars().first()
    if ongoing is not None:
        from app.services.sales.assignments import close_assignment_won

        await close_assignment_won(
            db,
            admin_user,
            ongoing.id,
            commercial_document_id=payload.commercial_document_id,
            eligible_collected_aed=payload.eligible_collected_aed,
            receipt_number=payload.receipt_number,
            notes=payload.notes,
        )
        lead = await db.get(SalesLead, lead_id)
        lead.visibility = "internal"
        lead.parked_until = None
        await db.commit()
        return (await hydrate_admin_leads(db, [lead]))[0]

    open_reqs = (
        await db.execute(
            select(SalesAssignment).where(
                SalesAssignment.lead_id == lead.id,
                SalesAssignment.status == "requested",
            )
        )
    ).scalars().all()
    for req in open_reqs:
        req.status = "closed"
        req.close_outcome = "voided"
        req.decision_reason = "Opportunity closed."

    lead.visibility = "internal"
    lead.pool_status = "closed_won"
    lead.parked_until = None
    lead.park_reason = None

    if lead.organization_id is None:
        org = Organization(
            name_latin=lead.org_name,
            org_type=lead.org_type[:24],
            country=lead.country[:64],
            website_url=lead.website_url,
            website_domain=lead.website_domain,
            source=lead.source,
        )
        db.add(org)
        await db.flush()
        lead.organization_id = org.id

    if payload.commercial_document_id is not None:
        doc = await db.get(CommercialDocument, payload.commercial_document_id)
        if not doc or doc.doc_type != "receipt":
            raise HTTPException(status_code=422, detail="Linked document must be a receipt")
        doc.sales_lead_id = lead.id

    db.add(
        SalesLeadActivity(
            lead_id=lead.id,
            actor_user_id=admin_user.id,
            actor_name=admin_user.full_name,
            event_type="closed_won",
            body=(payload.notes or "Closed Won internally and converted to client.").strip(),
            is_internal=True,
        )
    )
    await db.commit()
    return (await hydrate_admin_leads(db, [lead]))[0]


async def bulk_update_leads(
    db: AsyncSession, admin_user: User, body: BulkLeadsActionIn
) -> dict[str, int]:
    rows = (
        (await db.execute(select(SalesLead).where(SalesLead.id.in_(body.lead_ids))))
        .scalars()
        .all()
    )
    updated = 0
    clean_label = (body.label or "").strip()[:48]
    stage_labels = await _stage_label_map(db) if body.action == "set_stage" else {}

    for lead in rows:
        if body.action == "set_owner":
            lead.internal_owner_user_id = body.internal_owner_user_id
            updated += 1
        elif body.action == "set_stage" and body.stage_key:
            if lead.stage_key != body.stage_key:
                lead.stage_key = body.stage_key
                db.add(
                    SalesLeadActivity(
                        lead_id=lead.id,
                        actor_user_id=admin_user.id,
                        actor_name=admin_user.full_name,
                        event_type="stage_changed",
                        body=f"Stage changed to {stage_labels.get(body.stage_key, body.stage_key)} (bulk).",
                        is_internal=False,
                    )
                )
            updated += 1
        elif body.action == "add_label" and clean_label:
            cur = list(lead.labels or [])
            if all(existing.lower() != clean_label.lower() for existing in cur):
                lead.labels = normalize_labels([*cur, clean_label])
            updated += 1
        elif body.action == "remove_label" and clean_label:
            lead.labels = [x for x in (lead.labels or []) if x.lower() != clean_label.lower()]
            updated += 1
        elif body.action == "push_to_pool":
            if lead.pool_status in ("internal", "pool"):
                lead.visibility = "pool"
                lead.pool_status = "pool"
                lead.parked_until = None
                lead.park_reason = None
                if not lead.pool_label:
                    lead.pool_label = f"{lead.org_type} ({lead.country})"
                updated += 1
        elif body.action == "pull_from_pool":
            if lead.pool_status in ("internal", "pool"):
                lead.visibility = "internal"
                lead.pool_status = "internal"
                updated += 1
        elif body.action == "park" and body.parked_until is not None:
            if lead.pool_status not in ("closed_won", "closed_lost", "rejected"):
                lead.parked_until = body.parked_until
                lead.park_reason = body.park_reason.strip() if body.park_reason else None
                updated += 1
        elif body.action == "unpark":
            lead.parked_until = None
            lead.park_reason = None
            updated += 1

    await db.commit()
    return {"updated_count": updated}


async def get_lead_account_history(db: AsyncSession, lead_id: uuid.UUID) -> AccountHistoryOut:
    lead = await db.get(SalesLead, lead_id)
    if not lead:
        raise HTTPException(status_code=404, detail="Lead not found")

    stage_labels = await _stage_label_map(db)
    org: Organization | None = None
    if lead.organization_id:
        org = await db.get(Organization, lead.organization_id)
    elif lead.website_domain:
        org = (
            await db.execute(
                select(Organization).where(
                    func.lower(Organization.website_domain) == lead.website_domain.lower()
                )
            )
        ).scalars().first()

    org_out = (
        AccountOrgSummaryOut(
            id=org.id,
            name=org.name_latin,
            org_type=org.org_type,
            country=org.country,
            city=org.city,
            website_url=org.website_url,
            website_domain=org.website_domain,
            trn=org.trn,
            source=org.source,
        )
        if org
        else None
    )

    contacts_out: list[AccountContactOut] = []
    if org:
        crows = (
            (
                await db.execute(
                    select(Contact)
                    .where(Contact.organization_id == org.id)
                    .order_by(Contact.created_at.desc())
                    .limit(50)
                )
            )
            .scalars()
            .all()
        )
        contacts_out = [
            AccountContactOut(
                id=c.id,
                full_name=c.full_name,
                email=c.email,
                phone=c.primary_phone_e164 or c.whatsapp_e164,
                lifecycle_stage=c.lifecycle_stage,
                contact_roles=list(c.contact_roles or []),
            )
            for c in crows
        ]
    elif lead.primary_contact_id:
        c = await db.get(Contact, lead.primary_contact_id)
        if c:
            contacts_out.append(
                AccountContactOut(
                    id=c.id,
                    full_name=c.full_name,
                    email=c.email,
                    phone=c.primary_phone_e164 or c.whatsapp_e164,
                    lifecycle_stage=c.lifecycle_stage,
                    contact_roles=list(c.contact_roles or []),
                )
            )

    rel_filters = [SalesLead.pool_status != "rejected"]
    match_ors = []
    if org:
        match_ors.append(SalesLead.organization_id == org.id)
    if lead.website_domain:
        match_ors.append(func.lower(SalesLead.website_domain) == lead.website_domain.lower())
    related_out: list[AccountRelatedLeadOut] = []
    if match_ors:
        rrows = (
            (
                await db.execute(
                    select(SalesLead)
                    .where(*rel_filters, or_(*match_ors))
                    .order_by(SalesLead.created_at.desc())
                    .limit(30)
                )
            )
            .scalars()
            .all()
        )
        related_out = [
            AccountRelatedLeadOut(
                id=r.id,
                org_name=r.org_name,
                pool_status=r.pool_status,
                visibility=r.visibility or "internal",
                stage_key=r.stage_key,
                stage_label=stage_labels.get(r.stage_key, r.stage_key),
                estimated_value_aed=float(r.estimated_value_aed or 0),
                created_at=r.created_at,
            )
            for r in rrows
        ]

    doc_ors = [CommercialDocument.sales_lead_id == lead.id]
    if org:
        doc_ors.append(CommercialDocument.organization_id == org.id)
    if lead.org_name:
        doc_ors.append(
            func.lower(CommercialDocument.client_organization_name) == lead.org_name.strip().lower()
        )
    drows = (
        (
            await db.execute(
                select(CommercialDocument)
                .where(or_(*doc_ors))
                .order_by(CommercialDocument.created_at.desc())
                .limit(30)
            )
        )
        .scalars()
        .all()
    )
    docs_out = [
        AccountDocumentOut(
            id=d.id,
            doc_type=d.doc_type,
            doc_number=d.doc_number,
            status=d.status,
            title=d.title,
            subtotal_aed=float(d.subtotal_aed or 0),
            total_aed=float(d.total_aed or 0),
            issue_date=d.issue_date.isoformat() if d.issue_date else None,
        )
        for d in drows
    ]

    return AccountHistoryOut(
        organization=org_out,
        contacts=contacts_out,
        related_leads=related_out,
        commercial_documents=docs_out,
    )
