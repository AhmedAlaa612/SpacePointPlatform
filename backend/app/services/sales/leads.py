"""Sales Leads, Curated Pool, Pending Approvals, and Website Leads bridge."""

from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.sales.assignment import SalesAssignment
from app.models.inventory.shop_item import ShopItem
from app.models.sales.config import SalesPipelineStage
from app.models.sales.lead import (
    SalesLead,
    SalesLeadActivity,
    SalesLeadOffering,
    SalesLeadProduct,
)
from app.models.spine.organization import Organization
from app.models.user import User
from app.models.website_estimator import WebsiteEstimatorProgram
from app.models.website_newsletter import WebsiteLead
from app.schemas.pagination import build_page, clamp_pagination
from app.schemas.sales import (
    ActivityOut,
    AdminLeadOut,
    LeadAttachmentOut,
    PartnerLeadSubmitIn,
    PendingLeadDecisionIn,
    PoolLeadOut,
    PoolQuestionAnswerIn,
    PoolQuestionIn,
    PoolQuestionOut,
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

    sub_ids = list({l.submitted_by_user_id for l in leads if l.submitted_by_user_id})
    user_names: dict[uuid.UUID, str] = {}
    if sub_ids:
        urows = (
            await db.execute(select(User.id, User.full_name).where(User.id.in_(sub_ids)))
        ).all()
        user_names = {uid: uname for uid, uname in urows}

    asg_rows = (
        await db.execute(
            select(SalesAssignment.id, SalesAssignment.lead_id, SalesAssignment.status)
            .where(SalesAssignment.lead_id.in_(lead_ids))
            .order_by(SalesAssignment.created_at.desc())
        )
    ).all()
    active_asg_map: dict[uuid.UUID, uuid.UUID] = {}
    requested_asg_map: dict[uuid.UUID, uuid.UUID] = {}
    latest_asg_map: dict[uuid.UUID, uuid.UUID] = {}
    for aid, lid, astatus in asg_rows:
        if lid not in latest_asg_map:
            latest_asg_map[lid] = aid
        if astatus == "ongoing" and lid not in active_asg_map:
            active_asg_map[lid] = aid
        elif astatus == "requested" and lid not in requested_asg_map:
            requested_asg_map[lid] = aid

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
                org_name=l.org_name,
                org_type=l.org_type,
                country=l.country,
                website_url=l.website_url,
                contact_name=l.contact_name,
                contact_email=l.contact_email,
                contact_phone=l.contact_phone,
                pool_status=l.pool_status,
                stage_key=l.stage_key,
                stage_label=stage_labels.get(l.stage_key, l.stage_key),
                priority=l.priority,
                estimated_value_aed=float(l.estimated_value_aed or 0),
                business_case=l.business_case,
                existing_connection=l.existing_connection,
                is_anonymized_in_pool=l.is_anonymized_in_pool,
                hide_contact_details=bool(l.hide_contact_details),
                pool_label=l.pool_label,
                loss_reason=l.loss_reason,
                offering_ids=off_map.get(l.id, []),
                product_ids=prod_map.get(l.id, []),
                attachments=att_out,
                questions=q_map.get(l.id, []),
                activities=act_map.get(l.id, []),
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
    filters = [SalesLead.pool_status == "pool"]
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
    if not valid_offerings and not valid_products:
        raise HTTPException(
            status_code=422,
            detail="Select at least one valid program or product",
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
        pool_status="pending_approval",
        stage_key="target_id",
        priority="B",
        estimated_value_aed=body.estimated_value_aed,
        business_case=body.business_case.strip(),
        existing_connection=body.existing_connection.strip(),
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


async def list_admin_leads_paged(
    db: AsyncSession,
    *,
    pool_status: str | None = None,
    q: str | None = None,
    page: int = 1,
    page_size: int = 20,
) -> dict:
    safe_page, safe_size, offset = clamp_pagination(page, page_size)
    filters = [SalesLead.pool_status != "rejected"]
    if pool_status:
        filters.append(SalesLead.pool_status == pool_status)
    else:
        filters.append(SalesLead.pool_status != "pending_approval")
    if q:
        like_q = f"%{q.strip()}%"
        filters.append(
            SalesLead.title.ilike(like_q)
            | SalesLead.org_name.ilike(like_q)
            | SalesLead.country.ilike(like_q)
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
    if not valid_offerings and not valid_products:
        raise HTTPException(
            status_code=422,
            detail="Select at least one valid program or product",
        )

    org = Organization(
        name_latin=body.org_name.strip(),
        org_type=body.org_type[:24],
        country=body.country[:64],
        website_url=body.website_url.strip() if body.website_url else None,
        website_domain=normalize_domain(body.website_url),
        source=body.source,
    )
    db.add(org)
    await db.flush()

    contact_id: uuid.UUID | None = None
    if body.contact_name and (body.contact_email or body.contact_phone):
        contact, _ = await resolve_or_create_contact(
            db,
            full_name=body.contact_name,
            email=body.contact_email,
            phone=body.contact_phone,
            contact_roles=["other"],
            country=body.country,
            lifecycle_stage="lead",
            role_event_source="sales_team_lead",
            organization_id=org.id,
        )
        contact.source = contact.source or body.source
        contact_id = contact.id

    lead = SalesLead(
        title=f"{body.org_name.strip()} Opportunity",
        source=body.source,
        organization_id=org.id,
        primary_contact_id=contact_id,
        submitted_by_user_id=admin_user.id,
        internal_owner_user_id=admin_user.id,
        org_name=body.org_name.strip(),
        org_type=body.org_type.strip(),
        country=body.country.strip(),
        website_url=body.website_url.strip() if body.website_url else None,
        website_domain=normalize_domain(body.website_url),
        contact_name=body.contact_name,
        contact_email=str(body.contact_email).strip().lower() if body.contact_email else None,
        contact_phone=body.contact_phone,
        pool_status="pool",
        stage_key="target_id",
        priority=body.priority,
        estimated_value_aed=body.estimated_value_aed,
        business_case=body.business_case,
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
            body="Added to pool.",
            is_internal=False,
        )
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
    if body.website_url is not None:
        lead.website_domain = normalize_domain(body.website_url)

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
