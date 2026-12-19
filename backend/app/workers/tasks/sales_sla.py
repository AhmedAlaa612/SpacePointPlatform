"""Daily ARQ worker task checking BD Partner SLA outreach, update, and expiry timers."""

from __future__ import annotations

import logging
from datetime import datetime, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import AsyncSessionLocal
from app.models.sales.assignment import SalesAssignment
from app.models.sales.lead import SalesLead
from app.services.notification import create_notification
from app.services.sales.assignments import compute_sla_states
from app.services.sales.config import get_time_limits

logger = logging.getLogger(__name__)


async def run_check_sales_slas(db: AsyncSession, *, now: datetime | None = None) -> dict[str, int]:
    """Evaluate active assignments against configured SLAs and create warning notifications."""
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
    for asg in rows:
        if asg.sla_warned_at and (now_dt - asg.sla_warned_at) < timedelta(hours=24):
            continue
        badges = compute_sla_states(asg, time_limits, now=now_dt)
        rose_labels = [b.label for b in badges if b.tone == "rose"]
        if not rose_labels:
            continue
        lead = leads_map.get(asg.lead_id)
        title = lead.org_name if lead else "Assigned Opportunity"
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

    if warned:
        await db.flush()
    return {"warned": warned}


async def check_sales_slas(ctx: dict) -> dict[str, int]:
    """ARQ cron entrypoint."""
    async with AsyncSessionLocal() as db:
        res = await run_check_sales_slas(db)
        if res["warned"]:
            await db.commit()
    logger.info("check_sales_slas warned=%s", res["warned"])
    return res
