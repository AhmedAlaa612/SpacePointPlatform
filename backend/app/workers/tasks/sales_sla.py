"""Daily ARQ worker task checking BD Partner SLA outreach, update, and expiry timers."""

from __future__ import annotations

import logging
from datetime import datetime, timedelta, timezone

from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import AsyncSessionLocal
from app.models.sales.assignment import SalesAssignment
from app.models.sales.lead import SalesLead, SalesLeadActivity
from app.models.user import User
from app.services.notification import create_notification
from app.services.sales.assignments import compute_sla_states
from app.services.sales.config import get_time_limits

logger = logging.getLogger(__name__)


async def run_check_sales_slas(db: AsyncSession, *, now: datetime | None = None) -> dict[str, int]:
    """Evaluate active assignments against configured SLAs, warn, and optionally auto-reclaim expired."""
    now_dt = now or datetime.now(timezone.utc)
    time_limits = await get_time_limits(db)
    rows = (
        (
            await db.execute(
                select(SalesAssignment).where(SalesAssignment.status == "ongoing")
            )
        )
        .scalars()
        .all()
    )
    lead_ids = list({a.lead_id for a in rows})
    leads_map = {}
    if lead_ids:
        leads_map = {
            l.id: l
            for l in (
                await db.execute(select(SalesLead).where(SalesLead.id.in_(lead_ids)))
            )
            .scalars()
            .all()
        }

    warned = 0
    reclaimed = 0
    admin_ids: list = []
    if time_limits.auto_reclaim_expired:
        admin_ids = list(
            (
                await db.execute(
                    select(User.id).where(
                        User.status == "active",
                        or_(User.roles.any("admin"), User.roles.any("operations")),
                    )
                )
            ).scalars().all()
        )

    for asg in rows:
        lead = leads_map.get(asg.lead_id)
        title = lead.org_name if lead else "Assigned Opportunity"

        if (
            time_limits.auto_reclaim_expired
            and asg.expires_at is not None
            and asg.expires_at < now_dt
        ):
            asg.status = "closed"
            asg.close_outcome = "expired"
            asg.decision_reason = "Protection window expired (auto-reclaimed)."
            if lead is not None:
                lead.visibility = "pool"
                lead.pool_status = "pool"
                db.add(
                    SalesLeadActivity(
                        lead_id=lead.id,
                        assignment_id=asg.id,
                        actor_name="SpacePoint System",
                        event_type="expired",
                        body="Protection window expired — returned to BD Pool automatically.",
                        is_internal=False,
                    )
                )
            await create_notification(
                db,
                user_id=asg.partner_user_id,
                title=f"Assignment Expired: {title}",
                body="The protection window expired and the lead was returned to the BD Pool.",
                type="sales_assignment_expired",
                link="/partners/assignments",
            )
            for aid in admin_ids:
                await create_notification(
                    db,
                    user_id=aid,
                    title=f"Auto-reclaimed: {title}",
                    body="Expired assignment was automatically returned to the BD Pool.",
                    type="sales_assignment_expired",
                    link="/bd/assignments",
                )
            reclaimed += 1
            continue

        if asg.sla_warned_at and (now_dt - asg.sla_warned_at) < timedelta(hours=24):
            continue
        badges = compute_sla_states(asg, time_limits, now=now_dt)
        rose_labels = [b.label for b in badges if b.tone == "rose"]
        if not rose_labels:
            continue
        await create_notification(
            db,
            user_id=asg.partner_user_id,
            title=f"SLA Reminder: {title}",
            body=f"Action needed ({', '.join(rose_labels)}). Post an update or request an extension.",
            type="sales_sla_warning",
            link="/partners/assignments",
        )
        asg.sla_warned_at = now_dt
        warned += 1

    if warned or reclaimed:
        await db.flush()
    return {"warned": warned, "reclaimed": reclaimed}


async def check_sales_slas(ctx: dict) -> dict[str, int]:
    """ARQ cron entrypoint."""
    async with AsyncSessionLocal() as db:
        res = await run_check_sales_slas(db)
        if res["warned"] or res["reclaimed"]:
            await db.commit()
    logger.info("check_sales_slas warned=%s reclaimed=%s", res["warned"], res["reclaimed"])
    return res
