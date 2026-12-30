"""Partner assignments, SLA states, extension/info requests, and close flows."""

from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone

from fastapi import HTTPException
from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.models.inventory.commercial_document import CommercialDocument
from app.models.sales.assignment import SalesAssignment, SalesAssignmentRequest
from app.models.sales.commission import SalesCommission
from app.models.sales.config import SalesPipelineStage
from app.models.sales.lead import (
    SalesLead,
    SalesLeadActivity,
    SalesLeadOffering,
    SalesLeadRead,
)
from app.models.sales.partner import SalesPartnerProfile
from app.models.spine.organization import Organization
from app.models.user import User
from app.schemas.pagination import build_page, clamp_pagination
from app.schemas.sales import (
    ActivityOut,
    AssignmentDetailOut,
    AssignmentRequestOut,
    AssignmentRowOut,
    CompetingRequestOut,
    LeadAttachmentOut,
    PartnerOverviewOut,
    SalesTimeLimitsConfig,
    SlaBadgeOut,
)
from app.services.email import try_send_email
from app.services.notification import create_notification
from app.services.contractor_agreements import (
    assert_partner_can_claim_or_submit,
    evaluate_partner_gate,
)
from app.services.sales.config import (
    ensure_sales_defaults_seeded,
    get_rules,
    get_time_limits,
    resolve_commission_rate_pct,
)
from app.services.sales.leads import (
    _batch_lead_offerings,
    _batch_lead_pool_questions,
    _batch_lead_products,
    _batch_lead_reads,
    _resolve_lead_contacts,
    _resolve_lead_links,
    _resolve_lead_types,
    _stage_label_map,
)
from app.services import storage


def compute_sla_states(
    asg: SalesAssignment,
    time_limits: SalesTimeLimitsConfig,
    open_requests: list[SalesAssignmentRequest] | None = None,
    *,
    now: datetime | None = None,
) -> list[SlaBadgeOut]:
    if asg.status != "ongoing":
        return []
    now_dt = now or datetime.now(timezone.utc)
    badges: list[SlaBadgeOut] = []

    if asg.approved_at and asg.first_outreach_at is None:
        if (now_dt - asg.approved_at).days > time_limits.first_outreach_days:
            badges.append(SlaBadgeOut(label="Outreach Overdue", tone="rose"))

    ref_update = asg.last_update_at or asg.approved_at
    if ref_update and (now_dt - ref_update).days > time_limits.update_interval_days:
        badges.append(SlaBadgeOut(label="Update Overdue", tone="rose"))

    if asg.expires_at:
        days_left = (asg.expires_at - now_dt).days
        if days_left <= time_limits.expiry_warning_days:
            badges.append(SlaBadgeOut(label="Expiring Soon", tone="rose"))

    reqs = open_requests or []
    if any(r.request_type == "extension" and r.status == "open" for r in reqs):
        badges.append(SlaBadgeOut(label="Extend Req", tone="purple"))
    if any(r.request_type == "information" and r.status == "open" for r in reqs):
        badges.append(SlaBadgeOut(label="Info Req", tone="purple"))

    if not badges:
        badges.append(SlaBadgeOut(label="On Track", tone="green"))
    return badges


async def _get_partner_effective_cap_and_active(
    db: AsyncSession, partner_user_id: uuid.UUID
) -> tuple[int, int]:
    rules = await get_rules(db)
    prof = await db.get(SalesPartnerProfile, partner_user_id)
    cap = (
        prof.active_cap_override
        if (prof and prof.active_cap_override is not None)
        else rules.default_active_cap
    )
    q = select(func.count(SalesAssignment.id)).where(
        SalesAssignment.partner_user_id == partner_user_id,
        SalesAssignment.status == "ongoing",
    )
    active = int((await db.execute(q)).scalar() or 0)
    return active, int(cap)


async def _hydrate_assignment_rows(
    db: AsyncSession,
    assignments: list[SalesAssignment],
    *,
    for_partner: bool,
) -> list[AssignmentRowOut]:
    if not assignments:
        return []
    rules = await get_rules(db)
    time_limits = await get_time_limits(db)
    track_map = {t.key: t.label for t in rules.tracks}
    stage_labels = await _stage_label_map(db)

    lead_ids = list({a.lead_id for a in assignments})
    partner_ids = list({a.partner_user_id for a in assignments})
    asg_ids = [a.id for a in assignments]

    leads_map = {
        l.id: l
        for l in (
            await db.execute(select(SalesLead).where(SalesLead.id.in_(lead_ids)))
        )
        .scalars()
        .all()
    }
    users_map = {
        u.id: u.full_name
        for u in (
            await db.execute(select(User).where(User.id.in_(partner_ids)))
        )
        .scalars()
        .all()
    }
    off_map = await _batch_lead_offerings(db, lead_ids)

    open_reqs_by_asg: dict[uuid.UUID, list[SalesAssignmentRequest]] = {aid: [] for aid in asg_ids}
    req_rows = (
        (
            await db.execute(
                select(SalesAssignmentRequest).where(
                    SalesAssignmentRequest.assignment_id.in_(asg_ids),
                    SalesAssignmentRequest.status == "open",
                )
            )
        )
        .scalars()
        .all()
    )
    for r in req_rows:
        open_reqs_by_asg.setdefault(r.assignment_id, []).append(r)

    now = datetime.now(timezone.utc)
    out: list[AssignmentRowOut] = []
    for a in assignments:
        lead = leads_map.get(a.lead_id)
        if not lead:
            continue
        is_hidden = (
            for_partner
            and a.approved_at is None
            and bool(lead.is_anonymized_in_pool)
        )
        display_org = (
            (lead.pool_label or f"{lead.org_type} ({lead.country})")
            if is_hidden
            else lead.org_name
        )
        days_rem: int | None = None
        if a.status == "ongoing" and a.expires_at:
            days_rem = max(0, (a.expires_at - now).days)
        slas = compute_sla_states(
            a, time_limits, open_reqs_by_asg.get(a.id, []), now=now
        )
        out.append(
            AssignmentRowOut(
                id=a.id,
                lead_id=a.lead_id,
                partner_user_id=a.partner_user_id,
                partner_name=users_map.get(a.partner_user_id, "Partner"),
                intake_source=a.intake_source,
                track_key=a.track_key,
                track_label=track_map.get(a.track_key, a.track_key),
                commission_rate_pct=float(a.commission_rate_pct),
                status=a.status,
                close_outcome=a.close_outcome,
                display_org_name=display_org,
                country=lead.country,
                stage_key=lead.stage_key,
                stage_label=stage_labels.get(lead.stage_key, lead.stage_key),
                offering_ids=off_map.get(lead.id, []),
                estimated_value_aed=float(lead.estimated_value_aed or 0),
                days_remaining=days_rem,
                extension_count=a.extension_count,
                sla_badges=slas,
                approved_at=a.approved_at,
                first_outreach_at=a.first_outreach_at,
                last_update_at=a.last_update_at,
                expires_at=a.expires_at,
                created_at=a.created_at,
            )
        )
    return out


async def get_partner_overview(db: AsyncSession, partner_user: User) -> PartnerOverviewOut:
    active, cap = await _get_partner_effective_cap_and_active(db, partner_user.id)

    pending_reqs = int(
        (
            await db.execute(
                select(func.count(SalesAssignment.id)).where(
                    SalesAssignment.partner_user_id == partner_user.id,
                    SalesAssignment.status == "requested",
                )
            )
        ).scalar()
        or 0
    )
    pending_leads = int(
        (
            await db.execute(
                select(func.count(SalesLead.id)).where(
                    SalesLead.submitted_by_user_id == partner_user.id,
                    SalesLead.pool_status == "pending_approval",
                )
            )
        ).scalar()
        or 0
    )
    won = int(
        (
            await db.execute(
                select(func.count(SalesAssignment.id)).where(
                    SalesAssignment.partner_user_id == partner_user.id,
                    SalesAssignment.close_outcome == "won",
                )
            )
        ).scalar()
        or 0
    )
    comm_total = float(
        (
            await db.execute(
                select(func.coalesce(func.sum(SalesCommission.commission_aed), 0)).where(
                    SalesCommission.partner_user_id == partner_user.id,
                    SalesCommission.status != "voided",
                )
            )
        ).scalar()
        or 0
    )

    ongoing_rows = (
        (
            await db.execute(
                select(SalesAssignment)
                .where(
                    SalesAssignment.partner_user_id == partner_user.id,
                    SalesAssignment.status == "ongoing",
                )
                .order_by(SalesAssignment.expires_at.asc().nullslast())
            )
        )
        .scalars()
        .all()
    )
    hydrated = await _hydrate_assignment_rows(db, ongoing_rows, for_partner=True)
    action_needed = [
        row
        for row in hydrated
        if any(b.tone == "rose" for b in row.sla_badges)
    ]

    allowed, gate_reason, active_ag = await evaluate_partner_gate(db, partner_user)
    prof = await db.get(SalesPartnerProfile, partner_user.id)
    ag_signed = bool(
        (active_ag is not None and active_ag.status == "signed")
        or (active_ag is None and prof is not None and prof.agreement_signed_at is not None)
    )

    return PartnerOverviewOut(
        active_assignments=active,
        effective_cap=cap,
        pending_requests=pending_reqs + pending_leads,
        deals_won=won,
        collected_commissions_aed=comm_total,
        agreement_signed=ag_signed,
        agreement_ref=active_ag.ref_number if active_ag else None,
        agreement_status=active_ag.status if active_ag else ("signed" if ag_signed else None),
        can_claim_or_submit=allowed,
        gate_reason=gate_reason,
        ongoing=hydrated,
        action_needed=action_needed,
    )


async def list_partner_assignments_paged(
    db: AsyncSession,
    partner_user: User,
    *,
    status_filter: str | None = None,
    page: int = 1,
    page_size: int = 20,
) -> dict:
    safe_page, safe_size, offset = clamp_pagination(page, page_size)
    filters = [SalesAssignment.partner_user_id == partner_user.id]
    if status_filter and status_filter != "all":
        filters.append(SalesAssignment.status == status_filter)
    total = (
        await db.execute(select(func.count(SalesAssignment.id)).where(*filters))
    ).scalar() or 0
    rows = (
        (
            await db.execute(
                select(SalesAssignment)
                .where(*filters)
                .order_by(SalesAssignment.created_at.desc())
                .offset(offset)
                .limit(safe_size)
            )
        )
        .scalars()
        .all()
    )
    items = await _hydrate_assignment_rows(db, rows, for_partner=True)
    return build_page(items, total=int(total), page=safe_page, page_size=safe_size)


async def list_admin_assignments_paged(
    db: AsyncSession,
    *,
    status_filter: str | None = None,
    partner_user_id: uuid.UUID | None = None,
    page: int = 1,
    page_size: int = 20,
) -> dict:
    safe_page, safe_size, offset = clamp_pagination(page, page_size)
    filters = []
    if status_filter and status_filter != "all":
        filters.append(SalesAssignment.status == status_filter)
    if partner_user_id is not None:
        filters.append(SalesAssignment.partner_user_id == partner_user_id)
    total = (
        await db.execute(select(func.count(SalesAssignment.id)).where(*filters))
    ).scalar() or 0
    rows = (
        (
            await db.execute(
                select(SalesAssignment)
                .where(*filters)
                .order_by(SalesAssignment.created_at.desc())
                .offset(offset)
                .limit(safe_size)
            )
        )
        .scalars()
        .all()
    )
    items = await _hydrate_assignment_rows(db, rows, for_partner=False)
    return build_page(items, total=int(total), page=safe_page, page_size=safe_size)


async def request_pool_assignment(
    db: AsyncSession,
    partner_user: User,
    lead_id: uuid.UUID,
    track_key: str,
    request_note: str | None = None,
) -> AssignmentRowOut:
    await ensure_sales_defaults_seeded(db)
    await assert_partner_can_claim_or_submit(db, partner_user)

    now = datetime.now(timezone.utc)
    lead = await db.get(SalesLead, lead_id)
    if (
        not lead
        or lead.visibility != "pool"
        or lead.pool_status != "pool"
        or (lead.parked_until is not None and lead.parked_until > now)
    ):
        raise HTTPException(status_code=404, detail="Lead is not available in the pool")

    active, cap = await _get_partner_effective_cap_and_active(db, partner_user.id)
    if active >= cap:
        raise HTTPException(
            status_code=400,
            detail=f"Active assignment cap reached ({active}/{cap})",
        )

    dup_req = (
        await db.execute(
            select(SalesAssignment).where(
                SalesAssignment.lead_id == lead.id,
                SalesAssignment.partner_user_id == partner_user.id,
                SalesAssignment.status == "requested",
            )
        )
    ).scalars().first()
    if dup_req:
        raise HTTPException(status_code=409, detail="Assignment already requested")

    rules = await get_rules(db)
    rate_pct = resolve_commission_rate_pct(rules)

    asg = SalesAssignment(
        lead_id=lead.id,
        partner_user_id=partner_user.id,
        intake_source="curated_pool",
        track_key=track_key,
        commission_rate_pct=rate_pct,
        status="requested",
        request_note=request_note.strip() if request_note else None,
    )
    db.add(asg)
    await db.flush()

    admins = (
        (
            await db.execute(
                select(User).where(
                    User.status == "active",
                    or_(User.roles.any("admin"), User.roles.any("operations")),
                )
            )
        )
        .scalars()
        .all()
    )
    track_label = next((t.label for t in rules.tracks if t.key == track_key), track_key)
    for admin in admins:
        await create_notification(
            db,
            user_id=admin.id,
            title=f"Pool request: {lead.org_name}",
            body=f"{partner_user.full_name} requested {lead.org_name} ({track_label}).",
            type="sales_assignment_requested",
            link="/bd/assignments",
        )
        if admin.email:
            await try_send_email(
                admin.email,
                f"SpacePoint BD Pool Request: {lead.org_name}",
                (
                    f"Hi {admin.full_name},\n\n"
                    f"{partner_user.full_name} requested assignment on {lead.org_name} ({track_label}).\n"
                    + (f"Note: {request_note.strip()}\n\n" if request_note and request_note.strip() else "\n")
                    + f"Review in portal: {settings.FRONTEND_URL}/bd/assignments\n\n— SpacePoint"
                ),
            )

    await db.commit()
    return (await _hydrate_assignment_rows(db, [asg], for_partner=True))[0]


async def decide_assignment_request(
    db: AsyncSession,
    admin_user: User,
    assignment_id: uuid.UUID,
    approve: bool,
    reason: str | None = None,
) -> AssignmentRowOut:
    asg = await db.get(SalesAssignment, assignment_id)
    if not asg:
        raise HTTPException(status_code=404, detail="Assignment not found")
    if asg.status != "requested":
        raise HTTPException(status_code=400, detail="Assignment is not pending request review")

    lead = await db.get(SalesLead, asg.lead_id)
    if not lead:
        raise HTTPException(status_code=404, detail="Lead not found")

    if not approve:
        clean_reason = (reason or "").strip() or None
        asg.status = "closed"
        asg.close_outcome = "rejected"
        asg.decision_reason = clean_reason
        db.add(
            SalesLeadActivity(
                lead_id=lead.id,
                assignment_id=asg.id,
                actor_user_id=admin_user.id,
                actor_name=admin_user.full_name,
                event_type="rejected",
                body=clean_reason or "Assignment request declined.",
                is_internal=False,
            )
        )
        anon_label = (
            (lead.pool_label or f"{lead.org_type} ({lead.country})")
            if lead.is_anonymized_in_pool
            else lead.org_name
        )
        await create_notification(
            db,
            user_id=asg.partner_user_id,
            title="Assignment Request Declined",
            body=(
                f"Your assignment request for {anon_label} was declined. {clean_reason}"
                if clean_reason
                else f"Your assignment request for {anon_label} was declined."
            ),
            type="sales_assignment_rejected",
            link="/partners/assignments",
        )
        rej_partner = await db.get(User, asg.partner_user_id)
        if rej_partner and rej_partner.email:
            await try_send_email(
                rej_partner.email,
                f"SpacePoint Assignment Request Update: {anon_label}",
                (
                    f"Hi {rej_partner.full_name},\n\n"
                    f"Your request for {anon_label} was declined.\n"
                    + (f"Reason: {clean_reason}\n\n" if clean_reason else "\n")
                    + f"View portal: {settings.FRONTEND_URL}/partners/pool\n\n— SpacePoint"
                ),
            )
        await db.commit()
        return (await _hydrate_assignment_rows(db, [asg], for_partner=False))[0]

    active, cap = await _get_partner_effective_cap_and_active(db, asg.partner_user_id)
    if active >= cap:
        raise HTTPException(
            status_code=400,
            detail=f"Partner active cap reached ({active}/{cap})",
        )

    time_limits = await get_time_limits(db)
    now = datetime.now(timezone.utc)
    try:
        async with db.begin_nested():
            asg.status = "ongoing"
            asg.approved_by = admin_user.id
            asg.approved_at = now
            asg.last_update_at = now
            asg.expires_at = now + timedelta(days=time_limits.initial_protection_days)
            lead.visibility = "internal"
            lead.pool_status = "assigned"
            lead.parked_until = None
            lead.park_reason = None
            if lead.stage_key == "target_id":
                lead.stage_key = "initial_outreach"
            await db.flush()
    except IntegrityError:
        raise HTTPException(
            status_code=409,
            detail="Lead already has an ongoing assignment",
        )

    # Auto-close competing open requests on the same lead so stale cards do not remain
    competing_reqs = (
        (
            await db.execute(
                select(SalesAssignment).where(
                    SalesAssignment.lead_id == lead.id,
                    SalesAssignment.id != asg.id,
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
    for other in competing_reqs:
        other.status = "closed"
        other.close_outcome = "voided"
        other.decision_reason = "Opportunity assigned to another partner."
        await create_notification(
            db,
            user_id=other.partner_user_id,
            title="Opportunity Assigned",
            body=f"{anon_label} has been assigned to another partner.",
            type="sales_assignment_rejected",
            link="/partners/assignments",
        )

    partner_user = await db.get(User, asg.partner_user_id)
    clean_note = (reason or "").strip() or None
    if clean_note:
        asg.decision_reason = clean_note
    db.add(
        SalesLeadActivity(
            lead_id=lead.id,
            assignment_id=asg.id,
            actor_user_id=admin_user.id,
            actor_name=admin_user.full_name,
            event_type="approved",
            body=(
                f"Assigned to {partner_user.full_name if partner_user else 'Partner'}. {clean_note}"
                if clean_note
                else f"Assigned to {partner_user.full_name if partner_user else 'Partner'}."
            ),
            is_internal=False,
        )
    )
    await create_notification(
        db,
        user_id=asg.partner_user_id,
        title="Assignment Approved",
        body=(
            f"{lead.org_name} is now assigned to you for {time_limits.initial_protection_days} days. {clean_note}"
            if clean_note
            else f"{lead.org_name} is now assigned to you for {time_limits.initial_protection_days} days."
        ),
        type="sales_assignment_approved",
        link="/partners/assignments",
    )
    if partner_user and partner_user.email:
        await try_send_email(
            partner_user.email,
            f"SpacePoint Assignment Approved: {lead.org_name}",
            (
                f"Hi {partner_user.full_name},\n\n"
                f"{lead.org_name} has been assigned to you for {time_limits.initial_protection_days} days.\n"
                + (f"Note: {clean_note}\n\n" if clean_note else "\n")
                + f"Open assignment: {settings.FRONTEND_URL}/partners/assignments\n\n— SpacePoint"
            ),
        )
    await db.commit()
    return (await _hydrate_assignment_rows(db, [asg], for_partner=False))[0]


async def list_competing_requests_for_lead(
    db: AsyncSession, lead_id: uuid.UUID
) -> list[CompetingRequestOut]:
    """Side-by-side list of all open requested assignments for a lead."""
    lead = await db.get(SalesLead, lead_id)
    if not lead:
        raise HTTPException(status_code=404, detail="Lead not found")

    reqs = (
        (
            await db.execute(
                select(SalesAssignment)
                .where(
                    SalesAssignment.lead_id == lead_id,
                    SalesAssignment.status == "requested",
                )
                .order_by(SalesAssignment.created_at.asc())
            )
        )
        .scalars()
        .all()
    )
    if not reqs:
        return []

    rules = await get_rules(db)
    track_map = {t.key: t.label for t in rules.tracks}
    puids = list({r.partner_user_id for r in reqs})

    users_map = {
        u.id: u
        for u in (await db.execute(select(User).where(User.id.in_(puids)))).scalars().all()
    }
    profs_map = {
        p.user_id: p
        for p in (
            await db.execute(
                select(SalesPartnerProfile).where(SalesPartnerProfile.user_id.in_(puids))
            )
        )
        .scalars()
        .all()
    }
    active_counts = {
        uid: int(cnt)
        for uid, cnt in (
            await db.execute(
                select(SalesAssignment.partner_user_id, func.count(SalesAssignment.id))
                .where(
                    SalesAssignment.partner_user_id.in_(puids),
                    SalesAssignment.status == "ongoing",
                )
                .group_by(SalesAssignment.partner_user_id)
            )
        ).all()
    }
    won_counts = {
        uid: int(cnt)
        for uid, cnt in (
            await db.execute(
                select(SalesAssignment.partner_user_id, func.count(SalesAssignment.id))
                .where(
                    SalesAssignment.partner_user_id.in_(puids),
                    SalesAssignment.close_outcome == "won",
                )
                .group_by(SalesAssignment.partner_user_id)
            )
        ).all()
    }
    comm_totals = {
        uid: float(total or 0)
        for uid, total in (
            await db.execute(
                select(
                    SalesCommission.partner_user_id,
                    func.coalesce(func.sum(SalesCommission.commission_aed), 0),
                )
                .where(
                    SalesCommission.partner_user_id.in_(puids),
                    SalesCommission.status != "voided",
                )
                .group_by(SalesCommission.partner_user_id)
            )
        ).all()
    }

    out: list[CompetingRequestOut] = []
    for r in reqs:
        u = users_map.get(r.partner_user_id)
        prof = profs_map.get(r.partner_user_id)
        cap = (
            prof.active_cap_override
            if (prof and prof.active_cap_override is not None)
            else rules.default_active_cap
        )
        out.append(
            CompetingRequestOut(
                assignment_id=r.id,
                lead_id=r.lead_id,
                partner_user_id=r.partner_user_id,
                partner_name=u.full_name if u else "Partner",
                partner_email=u.email if u else "",
                partner_country=prof.country if prof else None,
                track_key=r.track_key,
                track_label=track_map.get(r.track_key, r.track_key),
                commission_rate_pct=float(r.commission_rate_pct or 0),
                request_note=r.request_note,
                created_at=r.created_at,
                active_assignments=active_counts.get(r.partner_user_id, 0),
                effective_cap=int(cap),
                won_count=won_counts.get(r.partner_user_id, 0),
                collected_commissions_aed=comm_totals.get(r.partner_user_id, 0.0),
            )
        )
    return out


async def get_assignment_detail(
    db: AsyncSession, user: User, assignment_id: uuid.UUID, *, is_admin: bool
) -> AssignmentDetailOut:
    asg = await db.get(SalesAssignment, assignment_id)
    if not asg:
        raise HTTPException(status_code=404, detail="Assignment not found")
    if not is_admin and asg.partner_user_id != user.id:
        raise HTTPException(status_code=403, detail="Operation not permitted")

    lead = await db.get(SalesLead, asg.lead_id)
    if not lead:
        raise HTTPException(status_code=404, detail="Lead not found")

    if not is_admin:
        now = datetime.now(timezone.utc)
        existing_read = await db.get(SalesLeadRead, (lead.id, user.id))
        if existing_read:
            existing_read.last_read_at = now
        else:
            db.add(
                SalesLeadRead(
                    lead_id=lead.id,
                    user_id=user.id,
                    first_read_at=now,
                    last_read_at=now,
                )
            )
        await db.commit()

    base = (await _hydrate_assignment_rows(db, [asg], for_partner=not is_admin))[0]
    is_hidden = (
        (not is_admin)
        and asg.approved_at is None
        and bool(lead.is_anonymized_in_pool)
    )

    act_q = select(SalesLeadActivity).where(SalesLeadActivity.lead_id == lead.id)
    if not is_admin:
        if asg.approved_at is None:
            act_q = act_q.where(
                SalesLeadActivity.is_internal == False,  # noqa: E712
                SalesLeadActivity.assignment_id == asg.id,
            )
        else:
            act_q = act_q.where(
                SalesLeadActivity.is_internal == False,  # noqa: E712
                or_(
                    SalesLeadActivity.assignment_id == asg.id,
                    SalesLeadActivity.assignment_id.is_(None),
                    SalesLeadActivity.event_type.notin_(["message", "rejected"]),
                ),
            )
    act_rows = (
        (await db.execute(act_q.order_by(SalesLeadActivity.created_at.desc())))
        .scalars()
        .all()
    )

    req_rows = (
        (
            await db.execute(
                select(SalesAssignmentRequest)
                .where(SalesAssignmentRequest.assignment_id == asg.id)
                .order_by(SalesAssignmentRequest.created_at.desc())
            )
        )
        .scalars()
        .all()
    )

    contacts_hidden = is_hidden or (not is_admin and bool(lead.hide_contact_details))
    prod_map = await _batch_lead_products(db, [lead.id])
    q_map = await _batch_lead_pool_questions(db, [lead.id]) if is_admin else {}
    reads_map = await _batch_lead_reads(db, [lead.id]) if is_admin else {}
    att_out: list[LeadAttachmentOut] = []
    for raw in (lead.attachments or []):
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
    owner_name: str | None = None
    if lead.internal_owner_user_id:
        owner_u = await db.get(User, lead.internal_owner_user_id)
        owner_name = owner_u.full_name if owner_u else None
    return AssignmentDetailOut(
        **base.model_dump(),
        org_type=lead.org_type,
        website_url=None if is_hidden else lead.website_url,
        links=[] if is_hidden else _resolve_lead_links(lead),
        contact_name=None if contacts_hidden else lead.contact_name,
        contact_email=None if contacts_hidden else lead.contact_email,
        contact_phone=None if contacts_hidden else lead.contact_phone,
        contacts=[] if contacts_hidden else _resolve_lead_contacts(lead),
        business_case=lead.business_case,
        request_note=asg.request_note,
        loss_reason=lead.loss_reason,
        source=lead.source,
        visibility=lead.visibility or ("pool" if lead.pool_status == "pool" else "internal"),
        pool_status=lead.pool_status,
        priority=lead.priority,
        internal_owner_user_id=lead.internal_owner_user_id if is_admin else None,
        internal_owner_name=owner_name if is_admin else None,
        labels=list(lead.labels or []) if is_admin else [],
        next_action_at=lead.next_action_at if is_admin else None,
        next_action_note=lead.next_action_note if is_admin else None,
        parked_until=lead.parked_until if is_admin else None,
        park_reason=lead.park_reason if is_admin else None,
        is_anonymized_in_pool=bool(lead.is_anonymized_in_pool),
        hide_contact_details=bool(lead.hide_contact_details),
        pool_label=lead.pool_label,
        pool_fit_summary=lead.pool_fit_summary,
        lead_types=_resolve_lead_types(lead, base.offering_ids, prod_map.get(lead.id, [])),
        product_ids=prod_map.get(lead.id, []),
        attachments=[] if is_hidden else att_out,
        questions=q_map.get(lead.id, []),
        activities=[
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
            for act in act_rows
        ],
        reads=reads_map.get(lead.id, []) if is_admin else [],
        requests=[
            AssignmentRequestOut(
                id=r.id,
                assignment_id=r.assignment_id,
                lead_id=r.lead_id,
                request_type=r.request_type,
                category=r.category,
                status=r.status,
                requested_days=r.requested_days,
                message=r.message,
                response_text=r.response_text,
                created_at=r.created_at,
                resolved_at=r.resolved_at,
            )
            for r in req_rows
        ],
    )


async def log_assignment_update(
    db: AsyncSession,
    user: User,
    assignment_id: uuid.UUID,
    body_text: str,
    stage_key: str | None = None,
    *,
    is_internal: bool = False,
    is_admin: bool = False,
) -> AssignmentDetailOut:
    asg = await db.get(SalesAssignment, assignment_id)
    if not asg:
        raise HTTPException(status_code=404, detail="Assignment not found")
    if not is_admin and asg.partner_user_id != user.id:
        raise HTTPException(status_code=403, detail="Operation not permitted")
    if asg.status not in ("ongoing", "requested"):
        raise HTTPException(status_code=400, detail="Assignment is closed")

    lead = await db.get(SalesLead, asg.lead_id)
    if not lead:
        raise HTTPException(status_code=404, detail="Lead not found")

    now = datetime.now(timezone.utc)
    if asg.status == "ongoing":
        if asg.first_outreach_at is None:
            asg.first_outreach_at = now
        asg.last_update_at = now

    if asg.status == "ongoing" and stage_key and stage_key != lead.stage_key:
        stage_row = (
            await db.execute(
                select(SalesPipelineStage).where(
                    SalesPipelineStage.key == stage_key,
                    SalesPipelineStage.is_active == True,  # noqa: E712
                )
            )
        ).scalars().first()
        if not stage_row:
            raise HTTPException(status_code=422, detail="Invalid sales stage")
        if not is_admin and not stage_row.partner_can_set:
            raise HTTPException(
                status_code=403, detail="Partners cannot move opportunities to this stage"
            )
        lead.stage_key = stage_key

    event_type = "message" if asg.status == "requested" else "outreach_logged"
    db.add(
        SalesLeadActivity(
            lead_id=lead.id,
            assignment_id=asg.id,
            actor_user_id=user.id,
            actor_name=user.full_name,
            event_type=event_type,
            body=body_text.strip(),
            is_internal=is_internal if is_admin else False,
        )
    )
    if is_admin and not is_internal:
        await create_notification(
            db,
            user_id=asg.partner_user_id,
            title=f"Message on {lead.org_name if not lead.is_anonymized_in_pool else (lead.pool_label or lead.org_type)}",
            body=body_text.strip()[:160],
            type="sales_assignment_message",
            link="/partners/assignments",
        )
    elif not is_admin:
        admins = (
            await db.execute(select(User).where(User.roles.any("admin")))
        ).scalars().all()
        for admin in admins:
            await create_notification(
                db,
                user_id=admin.id,
                title=f"Update from {user.full_name}: {lead.org_name}",
                body=body_text.strip()[:160],
                type="sales_assignment_message",
                link="/bd/assignments",
            )
    await db.commit()
    return await get_assignment_detail(db, user, assignment_id, is_admin=is_admin)


async def handoff_referral(
    db: AsyncSession, partner_user: User, assignment_id: uuid.UUID, note: str | None = None
) -> AssignmentDetailOut:
    asg = await db.get(SalesAssignment, assignment_id)
    if not asg:
        raise HTTPException(status_code=404, detail="Assignment not found")
    if asg.partner_user_id != partner_user.id:
        raise HTTPException(status_code=403, detail="Operation not permitted")
    if asg.status != "ongoing":
        raise HTTPException(status_code=400, detail="Assignment is not ongoing")

    asg.close_outcome = "handed_off"
    asg.last_update_at = datetime.now(timezone.utc)
    if asg.first_outreach_at is None:
        asg.first_outreach_at = asg.last_update_at

    db.add(
        SalesLeadActivity(
            lead_id=asg.lead_id,
            assignment_id=asg.id,
            actor_user_id=partner_user.id,
            actor_name=partner_user.full_name,
            event_type="handed_off",
            body=(note or "Decision-maker introduction handed off to SpacePoint sales team.").strip(),
            is_internal=False,
        )
    )
    await db.commit()
    return await get_assignment_detail(db, partner_user, assignment_id, is_admin=False)


async def create_assignment_request(
    db: AsyncSession,
    partner_user: User,
    assignment_id: uuid.UUID,
    request_type: str,
    category: str | None,
    requested_days: int | None,
    message: str,
) -> AssignmentDetailOut:
    asg = await db.get(SalesAssignment, assignment_id)
    if not asg:
        raise HTTPException(status_code=404, detail="Assignment not found")
    if asg.partner_user_id != partner_user.id:
        raise HTTPException(status_code=403, detail="Operation not permitted")
    if asg.status != "ongoing":
        raise HTTPException(status_code=400, detail="Assignment is not ongoing")

    time_limits = await get_time_limits(db)
    if request_type == "extension":
        if asg.extension_count >= time_limits.max_extensions:
            raise HTTPException(
                status_code=400,
                detail=f"Maximum extensions reached ({asg.extension_count}/{time_limits.max_extensions})",
            )
        days_val = requested_days or time_limits.default_extension_days
    else:
        days_val = None

    req = SalesAssignmentRequest(
        assignment_id=asg.id,
        lead_id=asg.lead_id,
        request_type=request_type,
        category=category,
        status="open",
        requested_days=days_val,
        message=message.strip(),
        requested_by=partner_user.id,
    )
    db.add(req)
    await db.commit()
    return await get_assignment_detail(db, partner_user, assignment_id, is_admin=False)


async def resolve_assignment_request(
    db: AsyncSession,
    admin_user: User,
    req_id: uuid.UUID,
    approve: bool,
    response_text: str | None = None,
) -> AssignmentDetailOut:
    req = await db.get(SalesAssignmentRequest, req_id)
    if not req:
        raise HTTPException(status_code=404, detail="Request not found")
    if req.status != "open":
        raise HTTPException(status_code=400, detail="Request already resolved")

    asg = await db.get(SalesAssignment, req.assignment_id)
    if not asg:
        raise HTTPException(status_code=404, detail="Assignment not found")

    now = datetime.now(timezone.utc)
    req.resolved_by = admin_user.id
    req.resolved_at = now
    req.response_text = response_text.strip() if response_text else None

    if req.request_type == "extension":
        req.status = "approved" if approve else "rejected"
        if approve:
            days = req.requested_days or (await get_time_limits(db)).default_extension_days
            base_exp = asg.expires_at or now
            asg.expires_at = base_exp + timedelta(days=days)
            asg.extension_count += 1
            db.add(
                SalesLeadActivity(
                    lead_id=asg.lead_id,
                    assignment_id=asg.id,
                    actor_user_id=admin_user.id,
                    actor_name=admin_user.full_name,
                    event_type="extended",
                    body=f"Protection window extended by +{days} days.",
                    is_internal=False,
                )
            )
    else:
        req.status = "answered"
        db.add(
            SalesLeadActivity(
                lead_id=asg.lead_id,
                assignment_id=asg.id,
                actor_user_id=admin_user.id,
                actor_name=admin_user.full_name,
                event_type="info_answered",
                body=req.response_text or "Information request answered by SpacePoint team.",
                is_internal=False,
            )
        )

    await create_notification(
        db,
        user_id=asg.partner_user_id,
        title=f"{req.request_type.capitalize()} Request Updated",
        body=req.response_text or f"Your request status is now {req.status}.",
        type="sales_request_resolved",
        link="/partners/assignments",
    )
    await db.commit()
    return await get_assignment_detail(db, admin_user, asg.id, is_admin=True)


async def update_assignment_rate(
    db: AsyncSession, admin_user: User, assignment_id: uuid.UUID, commission_rate_pct: float
) -> AssignmentDetailOut:
    asg = await db.get(SalesAssignment, assignment_id)
    if not asg:
        raise HTTPException(status_code=404, detail="Assignment not found")
    old_rate = float(asg.commission_rate_pct or 0)
    asg.commission_rate_pct = commission_rate_pct
    db.add(
        SalesLeadActivity(
            lead_id=asg.lead_id,
            assignment_id=asg.id,
            actor_user_id=admin_user.id,
            actor_name=admin_user.full_name,
            event_type="rate_updated",
            body=f"Commission rate updated from {old_rate}% to {commission_rate_pct}%.",
            is_internal=False,
        )
    )
    await db.commit()
    return await get_assignment_detail(db, admin_user, asg.id, is_admin=True)


async def return_assignment_to_pool(
    db: AsyncSession, admin_user: User, assignment_id: uuid.UUID, reason: str | None = None
) -> AssignmentDetailOut:
    asg = await db.get(SalesAssignment, assignment_id)
    if not asg:
        raise HTTPException(status_code=404, detail="Assignment not found")
    lead = await db.get(SalesLead, asg.lead_id)
    if not lead:
        raise HTTPException(status_code=404, detail="Lead not found")

    asg.status = "closed"
    asg.close_outcome = "released"
    asg.decision_reason = reason
    lead.visibility = "pool"
    lead.pool_status = "pool"

    stage_labels = await _stage_label_map(db)
    stage_name = stage_labels.get(lead.stage_key, lead.stage_key)
    db.add(
        SalesLeadActivity(
            lead_id=lead.id,
            assignment_id=asg.id,
            actor_user_id=admin_user.id,
            actor_name=admin_user.full_name,
            event_type="returned_to_pool",
            body=(reason or f"Returned to pool at stage {stage_name} with history preserved.").strip(),
            is_internal=False,
        )
    )
    await db.commit()
    return await get_assignment_detail(db, admin_user, asg.id, is_admin=True)


async def close_assignment_lost(
    db: AsyncSession,
    admin_user: User,
    assignment_id: uuid.UUID,
    loss_reason: str,
    notes: str | None = None,
) -> AssignmentDetailOut:
    asg = await db.get(SalesAssignment, assignment_id)
    if not asg:
        raise HTTPException(status_code=404, detail="Assignment not found")
    lead = await db.get(SalesLead, asg.lead_id)
    if not lead:
        raise HTTPException(status_code=404, detail="Lead not found")

    asg.status = "closed"
    asg.close_outcome = "lost"
    asg.decision_reason = notes
    lead.pool_status = "closed_lost"
    lead.loss_reason = loss_reason.strip()

    body_msg = f"Closed Lost ({lead.loss_reason})"
    if notes and notes.strip():
        body_msg += f": {notes.strip()}"
    db.add(
        SalesLeadActivity(
            lead_id=lead.id,
            assignment_id=asg.id,
            actor_user_id=admin_user.id,
            actor_name=admin_user.full_name,
            event_type="closed_lost",
            body=body_msg,
            is_internal=False,
        )
    )
    await db.commit()
    return await get_assignment_detail(db, admin_user, asg.id, is_admin=True)


async def close_assignment_won(
    db: AsyncSession,
    admin_user: User,
    assignment_id: uuid.UUID,
    *,
    commercial_document_id: uuid.UUID | None = None,
    eligible_collected_aed: float | None = None,
    receipt_number: str | None = None,
    notes: str | None = None,
) -> AssignmentDetailOut:
    asg = await db.get(SalesAssignment, assignment_id)
    if not asg:
        raise HTTPException(status_code=404, detail="Assignment not found")
    lead = await db.get(SalesLead, asg.lead_id)
    if not lead:
        raise HTTPException(status_code=404, detail="Lead not found")

    asg.status = "closed"
    asg.close_outcome = "won"
    lead.pool_status = "closed_won"

    # Ensure Client Organization record exists & carries source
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

    if commercial_document_id is not None:
        doc = await db.get(CommercialDocument, commercial_document_id)
        if not doc or doc.doc_type != "receipt":
            raise HTTPException(status_code=422, detail="Linked document must be a receipt")
        doc.sales_lead_id = lead.id
        collected = float(doc.subtotal_aed or 0)
        rate = float(asg.commission_rate_pct or 0)
        db.add(
            SalesCommission(
                assignment_id=asg.id,
                lead_id=lead.id,
                partner_user_id=asg.partner_user_id,
                commercial_document_id=doc.id,
                receipt_number=doc.doc_number,
                eligible_collected_aed=collected,
                rate_pct=rate,
                commission_aed=round(collected * rate / 100.0, 2),
                status="pending_approval",
                collected_at=datetime.now(timezone.utc),
                notes=notes,
            )
        )
    elif eligible_collected_aed is not None and eligible_collected_aed > 0:
        rate = float(asg.commission_rate_pct or 0)
        db.add(
            SalesCommission(
                assignment_id=asg.id,
                lead_id=lead.id,
                partner_user_id=asg.partner_user_id,
                receipt_number=(receipt_number or f"REC-{str(asg.id)[:8].upper()}").strip(),
                eligible_collected_aed=eligible_collected_aed,
                rate_pct=rate,
                commission_aed=round(eligible_collected_aed * rate / 100.0, 2),
                status="pending_approval",
                collected_at=datetime.now(timezone.utc),
                notes=notes,
            )
        )

    db.add(
        SalesLeadActivity(
            lead_id=lead.id,
            assignment_id=asg.id,
            actor_user_id=admin_user.id,
            actor_name=admin_user.full_name,
            event_type="closed_won",
            body=(notes or "Deal closed won and converted to client.").strip(),
            is_internal=False,
        )
    )
    await create_notification(
        db,
        user_id=asg.partner_user_id,
        title="Opportunity Closed Won",
        body=f"{lead.org_name} was marked Closed Won.",
        type="sales_deal_won",
        link="/partners/commissions",
    )
    await db.commit()
    return await get_assignment_detail(db, admin_user, asg.id, is_admin=True)
