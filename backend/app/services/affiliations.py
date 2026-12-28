"""Helpers for resolving and managing user affiliations (decoupled from partner organizations)."""

import re
from uuid import UUID, uuid4

from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.affiliation import Affiliation
from app.models.user import User

_VALID_KINDS = {"university", "school", "company", "other"}


def normalize_affiliation_name(name: str) -> str:
    return re.sub(r"\s+", " ", (name or "").strip()).lower()


def clean_affiliation_display_name(name: str) -> str:
    return re.sub(r"\s+", " ", (name or "").strip())


def sanitize_affiliation_kind(kind: str | None) -> str:
    k = (kind or "university").strip().lower()
    return k if k in _VALID_KINDS else "other"


async def resolve_or_create_affiliation(
    db: AsyncSession,
    name: str | None,
    *,
    kind: str = "university",
) -> Affiliation | None:
    """Find an Affiliation by normalized name or alias (case-insensitive),
    or create a new unverified row if none exists. Never touches `organizations`."""
    display = clean_affiliation_display_name(name or "")
    if not display:
        return None
    norm = display.lower()

    existing = (
        await db.execute(select(Affiliation).where(Affiliation.normalized_name == norm))
    ).scalars().first()
    if existing is not None:
        return existing

    # Fallback: match against aliases (e.g. "KU" -> "Khalifa University").
    alias_rows = (
        await db.execute(
            select(Affiliation).where(func.jsonb_array_length(Affiliation.aliases) > 0)
        )
    ).scalars().all()
    for row in alias_rows:
        for alias in (row.aliases or []):
            if isinstance(alias, str) and normalize_affiliation_name(alias) == norm:
                return row

    aff = Affiliation(
        id=uuid4(),
        name=display[:255],
        normalized_name=norm[:255],
        kind=sanitize_affiliation_kind(kind),
        aliases=[],
        is_verified=False,
    )
    try:
        async with db.begin_nested():
            db.add(aff)
            await db.flush()
        return aff
    except IntegrityError:
        existing = (
            await db.execute(select(Affiliation).where(Affiliation.normalized_name == norm[:255]))
        ).scalars().first()
        if existing is not None:
            return existing
        raise


async def resolve_affiliation_input(
    db: AsyncSession,
    *,
    affiliation_id: UUID | None = None,
    affiliation_name: str | None = None,
    kind: str = "university",
) -> Affiliation | None:
    """Prefer an explicit `affiliation_id` when valid, otherwise find-or-create by name."""
    if affiliation_id is not None:
        aff = await db.get(Affiliation, affiliation_id)
        if aff is not None:
            return aff
    if affiliation_name is not None:
        return await resolve_or_create_affiliation(db, affiliation_name, kind=kind)
    return None


async def set_user_affiliation(
    db: AsyncSession,
    user: User,
    *,
    affiliation_id: UUID | None = None,
    affiliation_name: str | None = None,
    kind: str = "university",
    overwrite_with_none: bool = False,
) -> Affiliation | None:
    """Attach an Affiliation to a User without touching `user.organization_id`."""
    if affiliation_id is None and affiliation_name is None:
        return None
    if affiliation_id is None and affiliation_name is not None and not affiliation_name.strip():
        if overwrite_with_none:
            user.affiliation_id = None
        return None
    aff = await resolve_affiliation_input(
        db,
        affiliation_id=affiliation_id,
        affiliation_name=affiliation_name,
        kind=kind,
    )
    if aff is not None:
        user.affiliation_id = aff.id
    elif overwrite_with_none:
        user.affiliation_id = None
    return aff


async def load_affiliations_map(
    db: AsyncSession,
    affiliation_ids: set[UUID],
) -> dict[UUID, Affiliation]:
    if not affiliation_ids:
        return {}
    rows = (
        await db.execute(select(Affiliation).where(Affiliation.id.in_(affiliation_ids)))
    ).scalars().all()
    return {a.id: a for a in rows}


def affiliation_search_filter(query: str):
    """SQLAlchemy filter matching affiliation name, normalized_name, or aliases."""
    q_norm = normalize_affiliation_name(query)
    if not q_norm:
        return None
    pat = f"%{q_norm}%"
    from sqlalchemy import String, cast

    return or_(
        Affiliation.normalized_name.ilike(pat),
        Affiliation.name.ilike(pat),
        cast(Affiliation.aliases, String).ilike(pat),
    )
