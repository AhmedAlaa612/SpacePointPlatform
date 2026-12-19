"""Zero-leakage server-side duplicate check for BD Partner submissions."""

from __future__ import annotations

import uuid
from difflib import SequenceMatcher
from urllib.parse import urlparse

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.sales.lead import SalesLead
from app.models.spine.organization import Organization
from app.schemas.sales import DuplicateMatchOut


def normalize_domain(website_url: str | None) -> str | None:
    if not website_url:
        return None
    raw = website_url.strip().lower()
    if not raw:
        return None
    if "://" not in raw:
        raw = f"https://{raw}"
    host = (urlparse(raw).hostname or "").strip().lower()
    if host.startswith("www."):
        host = host[4:]
    return host or None


def _similarity(a: str, b: str) -> float:
    return SequenceMatcher(None, a.lower().strip(), b.lower().strip()).ratio()


async def find_duplicate_matches(
    db: AsyncSession,
    *,
    org_name: str,
    website_url: str | None = None,
    exclude_lead_id: uuid.UUID | None = None,
    fuzzy_threshold: float = 0.35,
) -> list[DuplicateMatchOut]:
    """Match submitted institution against Spine Organizations & non-rejected SalesLeads."""
    matches: list[DuplicateMatchOut] = []
    seen_keys: set[tuple[str, uuid.UUID]] = set()
    domain = normalize_domain(website_url)
    clean_name = org_name.strip().lower()
    tokens = [t for t in clean_name.split() if len(t) >= 4]

    # 1. Check Spine Organizations
    orgs = (await db.execute(select(Organization))).scalars().all()
    for org in orgs:
        reason: str | None = None
        if domain and org.website_domain and domain == org.website_domain.lower():
            reason = "Exact Website Domain Match"
        else:
            aliases = [str(a).strip().lower() for a in (org.aliases or []) if str(a).strip()]
            org_name_low = (org.name_latin or "").strip().lower()
            if clean_name and org_name_low == clean_name:
                reason = "Exact Organization Name Match"
            elif any(al == clean_name or (len(al) >= 4 and al in clean_name) for al in aliases):
                reason = "Organization Alias Match"
            elif clean_name and org_name_low:
                sim = _similarity(clean_name, org_name_low)
                token_hit = any(tok in org_name_low for tok in tokens)
                if sim >= max(0.65, fuzzy_threshold) or (token_hit and sim >= fuzzy_threshold):
                    reason = "Fuzzy Name Similarity"

        if reason and ("organization", org.id) not in seen_keys:
            seen_keys.add(("organization", org.id))
            matches.append(
                DuplicateMatchOut(
                    kind="organization",
                    id=org.id,
                    name=org.name_latin,
                    detail=org.website_domain or org.country or org.org_type,
                    reason=reason,
                )
            )

    # 2. Check existing non-rejected SalesLeads
    lead_q = select(SalesLead).where(SalesLead.pool_status != "rejected")
    if exclude_lead_id is not None:
        lead_q = lead_q.where(SalesLead.id != exclude_lead_id)
    existing_leads = (await db.execute(lead_q)).scalars().all()
    for other in existing_leads:
        reason = None
        if domain and other.website_domain and domain == other.website_domain.lower():
            reason = "Exact Lead Domain Overlap"
        elif clean_name and other.org_name.strip().lower() == clean_name:
            reason = "Exact Lead Institution Overlap"
        elif clean_name and other.org_name:
            sim = _similarity(clean_name, other.org_name)
            if sim >= max(0.75, fuzzy_threshold + 0.25):
                reason = "Similar Open Lead"
        if reason and ("sales_lead", other.id) not in seen_keys:
            seen_keys.add(("sales_lead", other.id))
            matches.append(
                DuplicateMatchOut(
                    kind="sales_lead",
                    id=other.id,
                    name=other.title,
                    detail=f"{other.pool_status} ({other.country})",
                    reason=reason,
                )
            )

    return matches
