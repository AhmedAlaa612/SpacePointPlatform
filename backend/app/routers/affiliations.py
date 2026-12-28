"""Public searchable affiliations endpoint + admin curation/merge endpoints.

Affiliations represent self-reported schools, universities, companies, or
institutions — deliberately separate from partner `organizations`.
"""

from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.dependencies import require_admin
from app.db.session import get_db
from app.models.affiliation import Affiliation
from app.models.user import User
from app.services.affiliations import (
    affiliation_search_filter,
    clean_affiliation_display_name,
    normalize_affiliation_name,
    sanitize_affiliation_kind,
)

router = APIRouter(tags=["affiliations"])


class AffiliationOut(BaseModel):
    id: UUID
    name: str
    kind: str
    aliases: list[str] = []
    is_verified: bool = False
    user_count: int = 0


class AffiliationUpdateBody(BaseModel):
    name: str | None = None
    kind: str | None = None
    aliases: list[str] | None = None
    is_verified: bool | None = None


class AffiliationMergeBody(BaseModel):
    source_id: UUID


@router.get("/public/affiliations", response_model=list[AffiliationOut])
async def list_public_affiliations(
    q: str | None = Query(default=None),
    kind: str | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    db: AsyncSession = Depends(get_db),
):
    """Searchable affiliations list (no auth required so pre-login apply/signup
    forms can render the combobox). Does not expose per-role user counts."""
    stmt = select(Affiliation)
    if q and q.strip():
        filt = affiliation_search_filter(q)
        if filt is not None:
            stmt = stmt.where(filt)
    if kind and kind.strip():
        stmt = stmt.where(Affiliation.kind == sanitize_affiliation_kind(kind))

    stmt = stmt.order_by(Affiliation.is_verified.desc(), Affiliation.name.asc()).limit(limit)
    rows = (await db.execute(stmt)).scalars().all()
    return [
        AffiliationOut(
            id=aff.id,
            name=aff.name,
            kind=aff.kind,
            aliases=list(aff.aliases or []),
            is_verified=bool(aff.is_verified),
            user_count=0,
        )
        for aff in rows
    ]


@router.get("/admin/affiliations", response_model=list[AffiliationOut])
async def list_admin_affiliations(
    q: str | None = Query(default=None),
    kind: str | None = Query(default=None),
    role: str | None = Query(default=None),
    limit: int = Query(default=200, ge=1, le=500),
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_admin),
):
    from app.models.enums import UserRole

    count_join_cond = User.affiliation_id == Affiliation.id
    if role and role != "all":
        try:
            role_enum = UserRole(role)
            count_join_cond = (User.affiliation_id == Affiliation.id) & User.roles.any(role_enum)
        except ValueError:
            pass

    user_count = func.count(User.id).label("user_count")
    stmt = (
        select(Affiliation, user_count)
        .outerjoin(User, count_join_cond)
        .group_by(Affiliation.id)
    )
    if q and q.strip():
        filt = affiliation_search_filter(q)
        if filt is not None:
            stmt = stmt.where(filt)
    if kind and kind.strip():
        stmt = stmt.where(Affiliation.kind == sanitize_affiliation_kind(kind))
    stmt = stmt.order_by(user_count.desc(), Affiliation.is_verified.desc(), Affiliation.name.asc()).limit(limit)
    rows = (await db.execute(stmt)).all()
    return [
        AffiliationOut(
            id=aff.id,
            name=aff.name,
            kind=aff.kind,
            aliases=list(aff.aliases or []),
            is_verified=bool(aff.is_verified),
            user_count=int(cnt or 0),
        )
        for aff, cnt in rows
    ]


@router.patch("/admin/affiliations/{affiliation_id}", response_model=AffiliationOut)
async def update_affiliation(
    affiliation_id: UUID,
    body: AffiliationUpdateBody,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_admin),
):
    aff = await db.get(Affiliation, affiliation_id)
    if not aff:
        raise HTTPException(status_code=404, detail="Affiliation not found")
    if body.name is not None:
        cleaned = clean_affiliation_display_name(body.name)
        if not cleaned:
            raise HTTPException(status_code=400, detail="Affiliation name cannot be empty")
        norm = cleaned.lower()
        clash = (
            await db.execute(
                select(Affiliation).where(
                    Affiliation.normalized_name == norm,
                    Affiliation.id != affiliation_id,
                )
            )
        ).scalars().first()
        if clash is not None:
            raise HTTPException(status_code=409, detail="Another affiliation already has that name; merge them instead")
        aff.name = cleaned[:255]
        aff.normalized_name = norm[:255]
    if body.kind is not None:
        aff.kind = sanitize_affiliation_kind(body.kind)
    if body.aliases is not None:
        seen: set[str] = {aff.normalized_name}
        deduped: list[str] = []
        for a in body.aliases:
            ca = clean_affiliation_display_name(a)
            na = normalize_affiliation_name(a)
            if ca and na not in seen:
                seen.add(na)
                deduped.append(ca)
        aff.aliases = deduped
    if body.is_verified is not None:
        aff.is_verified = body.is_verified

    await db.commit()
    await db.refresh(aff)
    cnt = int((await db.execute(select(func.count(User.id)).where(User.affiliation_id == aff.id))).scalar() or 0)
    return AffiliationOut(
        id=aff.id,
        name=aff.name,
        kind=aff.kind,
        aliases=list(aff.aliases or []),
        is_verified=bool(aff.is_verified),
        user_count=cnt,
    )


@router.post("/admin/affiliations/{target_id}/merge", response_model=AffiliationOut)
async def merge_affiliations(
    target_id: UUID,
    body: AffiliationMergeBody,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_admin),
):
    if target_id == body.source_id:
        raise HTTPException(status_code=400, detail="Cannot merge an affiliation into itself")
    target = await db.get(Affiliation, target_id)
    source = await db.get(Affiliation, body.source_id)
    if not target or not source:
        raise HTTPException(status_code=404, detail="Affiliation not found")

    # Repoint all users from source -> target
    users = (await db.execute(select(User).where(User.affiliation_id == source.id))).scalars().all()
    for u in users:
        u.affiliation_id = target.id

    # Preserve source's name and aliases on target so future lookups still resolve
    seen = {target.normalized_name}
    merged_aliases: list[str] = []
    for candidate in list(target.aliases or []) + [source.name] + list(source.aliases or []):
        if not isinstance(candidate, str):
            continue
        cleaned = clean_affiliation_display_name(candidate)
        norm = cleaned.lower()
        if cleaned and norm not in seen:
            seen.add(norm)
            merged_aliases.append(cleaned)
    target.aliases = merged_aliases

    await db.delete(source)
    await db.commit()
    await db.refresh(target)
    cnt = int((await db.execute(select(func.count(User.id)).where(User.affiliation_id == target.id))).scalar() or 0)
    return AffiliationOut(
        id=target.id,
        name=target.name,
        kind=target.kind,
        aliases=list(target.aliases or []),
        is_verified=bool(target.is_verified),
        user_count=cnt,
    )
