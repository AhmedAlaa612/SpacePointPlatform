"""Student & team kit handover service + cohort ops kit overview.

Simple, permissive, advisory by design:
- Student reports never auto-mutate warehouse `KitItem` stock.
- Duplicate kit claims warn without blocking so ops can compare photos and fix.
- All list/overview reads batch-fetch related rows (zero N+1 queries).
"""

from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import Any

from fastapi import HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.inventory.cohort_kit import CohortKit
from app.models.inventory.item import Item
from app.models.inventory.kit import Kit
from app.models.inventory.kit_handover import CohortKitAllocation, KitHandoverLog
from app.models.inventory.kit_template import KitTemplate, KitTemplateItem, KitTemplatePhoto
from app.models.lms.program import (
    LmsProgramAssignment,
    LmsProgramItem,
    LmsProgramItemProgress,
    LmsProgramTeamItemProgress,
)
from app.models.sessions.cohort import Cohort
from app.models.sessions.registration import Registration
from app.models.spine.contact import Contact
from app.models.team import Team, TeamMember
from app.models.user import User
from app.services import storage
from app.services.lms.program import effective_cohort_program_items

KIT_HANDOVER_PHOTOS_BUCKET = "kit-handover-photos"
MAX_HANDOVER_PHOTO_BYTES = 20 * 1024 * 1024


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _normalize_kit_query(raw: str) -> tuple[str | None, str]:
    """Return (extracted_qr_token, cleaned_raw_label)."""
    q = (raw or "").strip()
    if not q:
        return None, ""
    if "/k/" in q:
        tail = q.split("/k/", 1)[1]
        tail = tail.split("?", 1)[0].split("#", 1)[0].strip("/")
        if tail:
            return tail, q
    return None, q


async def lookup_kit_by_query(db: AsyncSession, query: str) -> Kit | None:
    token, cleaned = _normalize_kit_query(query)
    if not cleaned:
        return None
    if token:
        kit = (await db.execute(select(Kit).where(Kit.public_token == token))).scalars().first()
        if kit is not None:
            return kit
    kit = (await db.execute(select(Kit).where(Kit.public_token == cleaned))).scalars().first()
    if kit is not None:
        return kit
    return (await db.execute(
        select(Kit).where(func.lower(Kit.label) == cleaned.lower())
    )).scalars().first()


async def _user_team_in_cohort(
    db: AsyncSession, *, cohort_id: uuid.UUID, user_id: uuid.UUID, is_observer: bool = False,
) -> Team | None:
    stmt = (
        select(Team)
        .join(TeamMember, TeamMember.team_id == Team.id)
        .where(
            Team.cohort_id == cohort_id,
            TeamMember.user_id == user_id,
            Team.is_observer.is_(is_observer),
        )
        .order_by(Team.created_at.asc())
    )
    return (await db.execute(stmt)).scalars().first()


async def _checklist_items_for_assignment(
    db: AsyncSession, assignment: LmsProgramAssignment,
) -> list[LmsProgramItem]:
    if assignment.cohort_id is not None:
        resolved = await effective_cohort_program_items(db, assignment.cohort_id)
        if resolved is not None and resolved[1]:
            return resolved[1]
    rows = (await db.execute(
        select(LmsProgramItem)
        .where(
            LmsProgramItem.owner_type == "program",
            LmsProgramItem.owner_id == assignment.lms_program_id,
        )
        .order_by(LmsProgramItem.position.asc())
    )).scalars().all()
    return list(rows)


def _handover_steps(items: list[LmsProgramItem]) -> list[LmsProgramItem]:
    return [i for i in items if i.item_type == "kit_handover"]


def _uses_team_scope(handover_steps: list[LmsProgramItem], target_item: LmsProgramItem | None = None) -> bool:
    if target_item is not None:
        return target_item.scope == "team"
    return any(i.scope == "team" for i in handover_steps)


def _datasheets_allowed(handover_steps: list[LmsProgramItem], target_item: LmsProgramItem | None = None) -> bool:
    if target_item is not None:
        return bool(getattr(target_item, "kit_allow_datasheets", True))
    if not handover_steps:
        return True
    return any(bool(getattr(i, "kit_allow_datasheets", True)) for i in handover_steps)


async def get_allocation_for_target(
    db: AsyncSession,
    *,
    cohort_id: uuid.UUID,
    team_id: uuid.UUID | None,
    user_id: uuid.UUID | None,
) -> CohortKitAllocation | None:
    if team_id is not None:
        return (await db.execute(
            select(CohortKitAllocation).where(
                CohortKitAllocation.cohort_id == cohort_id,
                CohortKitAllocation.team_id == team_id,
            )
        )).scalars().first()
    if user_id is not None:
        return (await db.execute(
            select(CohortKitAllocation).where(
                CohortKitAllocation.cohort_id == cohort_id,
                CohortKitAllocation.user_id == user_id,
            )
        )).scalars().first()
    return None


async def get_or_create_allocation(
    db: AsyncSession,
    *,
    cohort_id: uuid.UUID,
    team_id: uuid.UUID | None,
    user_id: uuid.UUID | None,
    assigned_by_user_id: uuid.UUID | None = None,
) -> CohortKitAllocation:
    existing = await get_allocation_for_target(
        db, cohort_id=cohort_id, team_id=team_id, user_id=user_id,
    )
    if existing is not None:
        return existing
    if (team_id is None) == (user_id is None):
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            detail="Provide exactly one of team_id or user_id",
        )
    row = CohortKitAllocation(
        id=uuid.uuid4(),
        cohort_id=cohort_id,
        team_id=team_id,
        user_id=user_id,
        assigned_by_user_id=assigned_by_user_id,
        current_state="ok",
    )
    try:
        async with db.begin_nested():
            db.add(row)
            await db.flush()
        return row
    except IntegrityError:
        existing = await get_allocation_for_target(
            db, cohort_id=cohort_id, team_id=team_id, user_id=user_id,
        )
        if existing is not None:
            return existing
        raise


async def _duplicate_holder_names(
    db: AsyncSession,
    *,
    cohort_id: uuid.UUID,
    kit_id: uuid.UUID,
    exclude_allocation_id: uuid.UUID | None = None,
) -> list[str]:
    stmt = select(CohortKitAllocation).where(
        CohortKitAllocation.cohort_id == cohort_id,
        CohortKitAllocation.kit_id == kit_id,
    )
    if exclude_allocation_id is not None:
        stmt = stmt.where(CohortKitAllocation.id != exclude_allocation_id)
    others = list((await db.execute(stmt)).scalars().all())
    if not others:
        return []
    team_ids = {o.team_id for o in others if o.team_id is not None}
    user_ids = {o.user_id for o in others if o.user_id is not None}
    team_names = (
        dict((await db.execute(select(Team.id, Team.name).where(Team.id.in_(team_ids)))).all())
        if team_ids
        else {}
    )
    user_names = (
        dict((await db.execute(select(User.id, User.full_name).where(User.id.in_(user_ids)))).all())
        if user_ids
        else {}
    )
    names: list[str] = []
    for o in others:
        if o.team_id and o.team_id in team_names:
            names.append(team_names[o.team_id])
        elif o.user_id and o.user_id in user_names:
            names.append(user_names[o.user_id])
    return names


async def _recompute_allocation_state(db: AsyncSession, allocation: CohortKitAllocation) -> None:
    open_issues = await db.scalar(
        select(func.count(KitHandoverLog.id)).where(
            KitHandoverLog.allocation_id == allocation.id,
            KitHandoverLog.status == "issue",
            KitHandoverLog.ops_resolution.is_(None),
        )
    )
    allocation.current_state = "issue" if (open_issues or 0) > 0 else "ok"
    allocation.updated_at = _now()


async def build_checklist_kit_summary(
    db: AsyncSession,
    *,
    cohort_id: uuid.UUID,
    user_id: uuid.UUID,
    team_id: uuid.UUID | None,
    checklist_items: list[LmsProgramItem],
) -> dict[str, Any] | None:
    mgmt_mode = await db.scalar(
        select(Cohort.management_mode).where(Cohort.id == cohort_id)
    )
    if mgmt_mode == "partner":
        return None
    steps = _handover_steps(checklist_items)
    team_scoped = _uses_team_scope(steps)
    alloc: CohortKitAllocation | None = None
    if team_scoped and team_id is not None:
        alloc = await get_allocation_for_target(db, cohort_id=cohort_id, team_id=team_id, user_id=None)
    elif not team_scoped:
        alloc = await get_allocation_for_target(db, cohort_id=cohort_id, team_id=None, user_id=user_id)
    if alloc is None and team_id is not None:
        alloc = await get_allocation_for_target(db, cohort_id=cohort_id, team_id=team_id, user_id=None)
    if alloc is None:
        alloc = await get_allocation_for_target(db, cohort_id=cohort_id, team_id=None, user_id=user_id)

    if not steps and (alloc is None or alloc.kit_id is None):
        return None

    kit_label = None
    if alloc is not None and alloc.kit_id is not None:
        kit_label = await db.scalar(select(Kit.label).where(Kit.id == alloc.kit_id))

    open_issue_count = 0
    if alloc is not None:
        open_issue_count = int(
            await db.scalar(
                select(func.count(KitHandoverLog.id)).where(
                    KitHandoverLog.allocation_id == alloc.id,
                    KitHandoverLog.status == "issue",
                    KitHandoverLog.ops_resolution.is_(None),
                )
            )
            or 0
        )

    return {
        "has_handover_steps": bool(steps),
        "allocation_id": alloc.id if alloc else None,
        "kit_id": alloc.kit_id if alloc else None,
        "kit_label": kit_label,
        "current_state": (
            alloc.current_state if (alloc is not None and (alloc.kit_id is not None or open_issue_count > 0))
            else "unassigned"
        ),
        "allow_datasheets": _datasheets_allowed(steps),
        "open_issue_count": open_issue_count,
    }


async def _hydrate_template_detail(
    db: AsyncSession, template_id: uuid.UUID | None,
) -> tuple[dict[str, Any] | None, list[dict[str, Any]]]:
    if template_id is None:
        return None, []
    template = await db.get(KitTemplate, template_id)
    if template is None:
        return None, []
    photos = list((await db.execute(
        select(KitTemplatePhoto)
        .where(KitTemplatePhoto.template_id == template_id)
        .order_by(KitTemplatePhoto.position.asc(), KitTemplatePhoto.created_at.asc())
    )).scalars().all())
    ref_photos = [
        {
            "id": str(p.id),
            "caption": p.caption,
            "position": p.position,
            "url": await storage.resolve_url(p.image_bucket, p.image_path),
        }
        for p in photos
    ]
    bom_rows = (await db.execute(
        select(KitTemplateItem, Item)
        .join(Item, Item.id == KitTemplateItem.item_id)
        .where(KitTemplateItem.template_id == template_id)
        .order_by(Item.category.asc(), Item.name.asc())
    )).all()
    bom_items = [
        {
            "item_id": str(item.id),
            "name": item.name,
            "category": item.category,
            "required_qty": line.required_qty,
            "description": item.description,
            "image_url": (
                await storage.resolve_url(item.image_bucket, item.image_path)
                if item.image_bucket and item.image_path
                else None
            ),
            "has_datasheet": bool(item.datasheet_bucket and item.datasheet_path),
        }
        for line, item in bom_rows
    ]
    return (
        {
            "id": str(template.id),
            "name": template.name,
            "code": template.code,
            "reference_photos": ref_photos,
        },
        bom_items,
    )


async def _serialize_logs(
    db: AsyncSession,
    logs: list[KitHandoverLog],
    item_titles: dict[uuid.UUID, str] | None = None,
) -> list[dict[str, Any]]:
    if not logs:
        return []
    user_ids: set[uuid.UUID] = set()
    missing_item_ids: set[uuid.UUID] = set()
    kit_ids: set[uuid.UUID] = set()
    for lg in logs:
        if lg.logged_by_user_id:
            user_ids.add(lg.logged_by_user_id)
        if lg.ops_resolved_by_user_id:
            user_ids.add(lg.ops_resolved_by_user_id)
        if lg.kit_id:
            kit_ids.add(lg.kit_id)
        if lg.program_item_id and (item_titles is None or lg.program_item_id not in item_titles):
            missing_item_ids.add(lg.program_item_id)

    user_names = (
        dict((await db.execute(select(User.id, User.full_name).where(User.id.in_(user_ids)))).all())
        if user_ids
        else {}
    )
    kit_labels = (
        dict((await db.execute(select(Kit.id, Kit.label).where(Kit.id.in_(kit_ids)))).all())
        if kit_ids
        else {}
    )
    titles = dict(item_titles) if item_titles else {}
    if missing_item_ids:
        extra = dict((await db.execute(
            select(LmsProgramItem.id, LmsProgramItem.title).where(LmsProgramItem.id.in_(missing_item_ids))
        )).all())
        titles.update(extra)

    out: list[dict[str, Any]] = []
    for lg in logs:
        photo_urls: list[str] = []
        raw_photos = lg.photos if isinstance(lg.photos, list) else []
        for p in raw_photos:
            if isinstance(p, dict) and p.get("bucket") and p.get("path"):
                u = await storage.resolve_url(p["bucket"], p["path"])
                if u:
                    photo_urls.append(u)
        out.append({
            "id": str(lg.id),
            "allocation_id": str(lg.allocation_id),
            "kit_id": str(lg.kit_id) if lg.kit_id else None,
            "kit_label": kit_labels.get(lg.kit_id) if lg.kit_id else None,
            "program_item_id": str(lg.program_item_id) if lg.program_item_id else None,
            "program_item_title": titles.get(lg.program_item_id) if lg.program_item_id else None,
            "event_type": lg.event_type,
            "status": lg.status,
            "comment": lg.comment,
            "photo_urls": photo_urls,
            "logged_by_user_id": str(lg.logged_by_user_id) if lg.logged_by_user_id else None,
            "logged_by_name": user_names.get(lg.logged_by_user_id) if lg.logged_by_user_id else None,
            "ops_resolution": lg.ops_resolution,
            "ops_note": lg.ops_note,
            "ops_resolved_by_name": (
                user_names.get(lg.ops_resolved_by_user_id) if lg.ops_resolved_by_user_id else None
            ),
            "ops_resolved_at": lg.ops_resolved_at.isoformat() if lg.ops_resolved_at else None,
            "created_at": lg.created_at.isoformat() if lg.created_at else None,
        })
    return out


async def _resolve_assignment_context(
    db: AsyncSession,
    *,
    assignment: LmsProgramAssignment,
    item_id: uuid.UUID | None = None,
) -> tuple[list[LmsProgramItem], LmsProgramItem | None, Team | None, bool]:
    items = await _checklist_items_for_assignment(db, assignment)
    steps = _handover_steps(items)
    target_item: LmsProgramItem | None = None
    if item_id is not None:
        target_item = next((i for i in items if i.id == item_id), None)
        if target_item is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Checklist item not found")
        if target_item.item_type != "kit_handover":
            raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Item is not a kit handover step")
    is_observer = (getattr(assignment, "mode", None) or "participant") == "observer"
    team = None
    if assignment.cohort_id is not None:
        team = await _user_team_in_cohort(
            db, cohort_id=assignment.cohort_id, user_id=assignment.user_id, is_observer=is_observer,
        )
    team_scoped = _uses_team_scope(steps, target_item)
    return steps, target_item, team, team_scoped


async def get_student_kit_state(
    db: AsyncSession,
    *,
    assignment: LmsProgramAssignment,
    item_id: uuid.UUID | None = None,
) -> dict[str, Any]:
    if assignment.cohort_id is None:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="This checklist is not linked to a cohort")
    steps, target_item, team, team_scoped = await _resolve_assignment_context(
        db, assignment=assignment, item_id=item_id,
    )
    alloc: CohortKitAllocation | None = None
    if team_scoped and team is not None:
        alloc = await get_allocation_for_target(
            db, cohort_id=assignment.cohort_id, team_id=team.id, user_id=None,
        )
    elif not team_scoped:
        alloc = await get_allocation_for_target(
            db, cohort_id=assignment.cohort_id, team_id=None, user_id=assignment.user_id,
        )
    # Fallback read so an ops-assigned kit is visible regardless of step scope mix
    if alloc is None and team is not None:
        alloc = await get_allocation_for_target(
            db, cohort_id=assignment.cohort_id, team_id=team.id, user_id=None,
        )
    if alloc is None:
        alloc = await get_allocation_for_target(
            db, cohort_id=assignment.cohort_id, team_id=None, user_id=assignment.user_id,
        )

    kit: Kit | None = await db.get(Kit, alloc.kit_id) if (alloc is not None and alloc.kit_id) else None
    duplicate_holders: list[str] = []
    if kit is not None:
        duplicate_holders = await _duplicate_holder_names(
            db,
            cohort_id=assignment.cohort_id,
            kit_id=kit.id,
            exclude_allocation_id=alloc.id if alloc else None,
        )

    template_id: uuid.UUID | None = None
    if kit is not None:
        template_id = kit.template_id
    elif target_item is not None and getattr(target_item, "kit_template_id", None):
        template_id = target_item.kit_template_id
    else:
        for s in steps:
            if getattr(s, "kit_template_id", None):
                template_id = s.kit_template_id
                break

    template_info, bom_items = await _hydrate_template_detail(db, template_id)
    logs: list[KitHandoverLog] = []
    if alloc is not None:
        logs = list((await db.execute(
            select(KitHandoverLog)
            .where(KitHandoverLog.allocation_id == alloc.id)
            .order_by(KitHandoverLog.created_at.desc())
        )).scalars().all())

    item_titles = {s.id: s.title for s in steps}
    serialized_logs = await _serialize_logs(db, logs, item_titles=item_titles)
    allow_datasheets = _datasheets_allowed(steps, target_item)

    return {
        "scope": "team" if team_scoped else "individual",
        "team_id": str(team.id) if team else None,
        "team_name": team.name if team else None,
        "needs_team": team_scoped and team is None,
        "allow_datasheets": allow_datasheets,
        "allocation": (
            {
                "id": str(alloc.id),
                "kit_id": str(kit.id) if kit else None,
                "kit_label": kit.label if kit else None,
                "kit_status": kit.status if kit else None,
                "current_state": alloc.current_state,
                "updated_at": alloc.updated_at.isoformat() if alloc.updated_at else None,
            }
            if alloc is not None
            else None
        ),
        "duplicate_holders": duplicate_holders,
        "template": template_info,
        "bom_items": bom_items,
        "logs": serialized_logs,
    }


async def lookup_kit_for_assignment(
    db: AsyncSession,
    *,
    assignment: LmsProgramAssignment,
    query: str,
) -> dict[str, Any]:
    if assignment.cohort_id is None:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="This checklist is not linked to a cohort")
    kit = await lookup_kit_by_query(db, query)
    if kit is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="No kit found matching that QR or label")
    steps, _, team, team_scoped = await _resolve_assignment_context(db, assignment=assignment)
    alloc = await get_allocation_for_target(
        db,
        cohort_id=assignment.cohort_id,
        team_id=team.id if (team_scoped and team is not None) else None,
        user_id=None if team_scoped else assignment.user_id,
    )
    duplicate_holders = await _duplicate_holder_names(
        db,
        cohort_id=assignment.cohort_id,
        kit_id=kit.id,
        exclude_allocation_id=alloc.id if alloc else None,
    )
    template = await db.get(KitTemplate, kit.template_id)
    template_info, bom_items = await _hydrate_template_detail(db, kit.template_id)
    return {
        "kit_id": str(kit.id),
        "label": kit.label,
        "status": kit.status,
        "template_id": str(kit.template_id),
        "template_name": template.name if template else "",
        "duplicate_holders": duplicate_holders,
        "template": template_info,
        "bom_items": bom_items,
    }


async def _mark_handover_progress_done(
    db: AsyncSession,
    *,
    assignment: LmsProgramAssignment,
    item: LmsProgramItem,
    team_id: uuid.UUID | None,
    actor_user_id: uuid.UUID,
    confirmed_by_user_id: uuid.UUID | None = None,
) -> None:
    now = _now()
    if item.scope == "team":
        if team_id is None:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Join or create a team first")
        existing = (await db.execute(
            select(LmsProgramTeamItemProgress).where(
                LmsProgramTeamItemProgress.item_id == item.id,
                LmsProgramTeamItemProgress.team_id == team_id,
            )
        )).scalars().first()
        if existing is None:
            row = LmsProgramTeamItemProgress(
                id=uuid.uuid4(),
                item_id=item.id,
                team_id=team_id,
                status="done",
                completed_at=now,
                updated_at=now,
                updated_by_user_id=actor_user_id,
                confirmed_by_user_id=confirmed_by_user_id,
            )
            try:
                async with db.begin_nested():
                    db.add(row)
                    await db.flush()
            except IntegrityError:
                existing = (await db.execute(
                    select(LmsProgramTeamItemProgress).where(
                        LmsProgramTeamItemProgress.item_id == item.id,
                        LmsProgramTeamItemProgress.team_id == team_id,
                    )
                )).scalars().first()
                if existing is not None:
                    existing.status = "done"
                    existing.completed_at = now
                    existing.updated_at = now
                    existing.updated_by_user_id = actor_user_id
                    if confirmed_by_user_id is not None:
                        existing.confirmed_by_user_id = confirmed_by_user_id
        else:
            existing.status = "done"
            existing.completed_at = now
            existing.updated_at = now
            existing.updated_by_user_id = actor_user_id
            if confirmed_by_user_id is not None:
                existing.confirmed_by_user_id = confirmed_by_user_id
    else:
        existing_ind = (await db.execute(
            select(LmsProgramItemProgress).where(
                LmsProgramItemProgress.assignment_id == assignment.id,
                LmsProgramItemProgress.item_id == item.id,
            )
        )).scalars().first()
        if existing_ind is None:
            row_ind = LmsProgramItemProgress(
                id=uuid.uuid4(),
                assignment_id=assignment.id,
                item_id=item.id,
                status="done",
                completed_at=now,
                updated_at=now,
                confirmed_by_user_id=confirmed_by_user_id,
            )
            try:
                async with db.begin_nested():
                    db.add(row_ind)
                    await db.flush()
            except IntegrityError:
                existing_ind = (await db.execute(
                    select(LmsProgramItemProgress).where(
                        LmsProgramItemProgress.assignment_id == assignment.id,
                        LmsProgramItemProgress.item_id == item.id,
                    )
                )).scalars().first()
                if existing_ind is not None:
                    existing_ind.status = "done"
                    existing_ind.completed_at = now
                    existing_ind.updated_at = now
                    if confirmed_by_user_id is not None:
                        existing_ind.confirmed_by_user_id = confirmed_by_user_id
        else:
            existing_ind.status = "done"
            existing_ind.completed_at = now
            existing_ind.updated_at = now
            if confirmed_by_user_id is not None:
                existing_ind.confirmed_by_user_id = confirmed_by_user_id


def _clean_photos(photos: list[dict[str, str]] | None) -> list[dict[str, str]]:
    if not photos:
        return []
    cleaned: list[dict[str, str]] = []
    for p in photos:
        bucket = (p.get("bucket") or "").strip()
        path = (p.get("path") or "").strip()
        if bucket and path:
            cleaned.append({"bucket": bucket, "path": path})
    return cleaned


async def _resolve_kit_input(
    db: AsyncSession,
    *,
    kit_id: uuid.UUID | None,
    kit_query: str | None,
) -> Kit | None:
    if kit_id is not None:
        kit = await db.get(Kit, kit_id)
        if kit is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Kit not found")
        return kit
    if kit_query and kit_query.strip():
        kit = await lookup_kit_by_query(db, kit_query)
        if kit is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, detail="No kit found matching that QR or label")
        return kit
    return None


async def submit_kit_handover(
    db: AsyncSession,
    *,
    assignment: LmsProgramAssignment,
    item_id: uuid.UUID,
    actor_user_id: uuid.UUID,
    kit_id: uuid.UUID | None,
    kit_query: str | None,
    report_status: str,
    comment: str | None,
    photos: list[dict[str, str]],
) -> dict[str, Any]:
    if assignment.cohort_id is None:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="This checklist is not linked to a cohort")
    if report_status not in ("ok", "issue"):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Status must be 'ok' or 'issue'")
    _, target_item, team, team_scoped = await _resolve_assignment_context(
        db, assignment=assignment, item_id=item_id,
    )
    assert target_item is not None
    if team_scoped and team is None:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Join or create a team first")

    alloc = await get_or_create_allocation(
        db,
        cohort_id=assignment.cohort_id,
        team_id=team.id if team_scoped and team else None,
        user_id=None if team_scoped else assignment.user_id,
        assigned_by_user_id=actor_user_id,
    )
    resolved_kit = await _resolve_kit_input(db, kit_id=kit_id, kit_query=kit_query)
    if resolved_kit is not None:
        alloc.kit_id = resolved_kit.id
        alloc.assigned_by_user_id = actor_user_id
    if alloc.kit_id is None:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Scan a kit QR code or enter a kit label first")

    log = KitHandoverLog(
        id=uuid.uuid4(),
        allocation_id=alloc.id,
        cohort_id=assignment.cohort_id,
        kit_id=alloc.kit_id,
        program_item_id=target_item.id,
        event_type="handover",
        status=report_status,
        comment=comment.strip() if comment and comment.strip() else None,
        photos=_clean_photos(photos),
        logged_by_user_id=actor_user_id,
    )
    db.add(log)
    await db.flush()
    await _recompute_allocation_state(db, alloc)
    await _mark_handover_progress_done(
        db,
        assignment=assignment,
        item=target_item,
        team_id=team.id if team else None,
        actor_user_id=actor_user_id,
    )
    await db.commit()
    return await get_student_kit_state(db, assignment=assignment, item_id=item_id)


async def submit_kit_issue_update(
    db: AsyncSession,
    *,
    assignment: LmsProgramAssignment,
    actor_user_id: uuid.UUID,
    kit_id: uuid.UUID | None,
    kit_query: str | None,
    report_status: str,
    comment: str | None,
    photos: list[dict[str, str]],
) -> dict[str, Any]:
    if assignment.cohort_id is None:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="This checklist is not linked to a cohort")
    if report_status not in ("ok", "issue"):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Status must be 'ok' or 'issue'")
    _, _, team, team_scoped = await _resolve_assignment_context(db, assignment=assignment)
    if team_scoped and team is None:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Join or create a team first")

    alloc = await get_or_create_allocation(
        db,
        cohort_id=assignment.cohort_id,
        team_id=team.id if team_scoped and team else None,
        user_id=None if team_scoped else assignment.user_id,
        assigned_by_user_id=actor_user_id,
    )
    resolved_kit = await _resolve_kit_input(db, kit_id=kit_id, kit_query=kit_query)
    if resolved_kit is not None:
        alloc.kit_id = resolved_kit.id
        alloc.assigned_by_user_id = actor_user_id

    log = KitHandoverLog(
        id=uuid.uuid4(),
        allocation_id=alloc.id,
        cohort_id=assignment.cohort_id,
        kit_id=alloc.kit_id,
        program_item_id=None,
        event_type="issue_update",
        status=report_status,
        comment=comment.strip() if comment and comment.strip() else None,
        photos=_clean_photos(photos),
        logged_by_user_id=actor_user_id,
    )
    db.add(log)
    await db.flush()
    await _recompute_allocation_state(db, alloc)
    await db.commit()
    return await get_student_kit_state(db, assignment=assignment)


async def get_kit_item_datasheet_url(
    db: AsyncSession,
    *,
    assignment: LmsProgramAssignment,
    item_id: uuid.UUID,
) -> dict[str, str]:
    if assignment.cohort_id is None:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="This checklist is not linked to a cohort")
    steps, _, team, team_scoped = await _resolve_assignment_context(db, assignment=assignment)
    if not _datasheets_allowed(steps):
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail="Datasheets are disabled for this program")

    alloc = await get_allocation_for_target(
        db,
        cohort_id=assignment.cohort_id,
        team_id=team.id if (team_scoped and team is not None) else None,
        user_id=None if team_scoped else assignment.user_id,
    )
    if alloc is None and team is not None:
        alloc = await get_allocation_for_target(
            db, cohort_id=assignment.cohort_id, team_id=team.id, user_id=None,
        )
    template_id: uuid.UUID | None = None
    if alloc is not None and alloc.kit_id is not None:
        kit = await db.get(Kit, alloc.kit_id)
        if kit is not None:
            template_id = kit.template_id
    if template_id is None:
        for s in steps:
            if getattr(s, "kit_template_id", None):
                template_id = s.kit_template_id
                break
    if template_id is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="No kit template linked")

    in_bom = await db.scalar(
        select(KitTemplateItem.id).where(
            KitTemplateItem.template_id == template_id,
            KitTemplateItem.item_id == item_id,
        )
    )
    if in_bom is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Item not part of this kit")

    item = await db.get(Item, item_id)
    if item is None or not item.datasheet_bucket or not item.datasheet_path:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="No datasheet available for this item")
    url = await storage.resolve_url(item.datasheet_bucket, item.datasheet_path)
    if not url:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Datasheet could not be loaded")
    return {
        "url": url,
        "filename": item.datasheet_path.rsplit("/", 1)[-1],
        "item_name": item.name,
    }


# ── Ops / Instructor Cohort Console ─────────────────────────────────────────

async def build_cohort_kits_handover_overview(
    db: AsyncSession, *, cohort_id: uuid.UUID,
) -> dict[str, Any]:
    resolved = await effective_cohort_program_items(db, cohort_id)
    all_items: list[LmsProgramItem] = resolved[1] if resolved else []
    steps = _handover_steps(all_items)
    team_scoped = _uses_team_scope(steps)

    # Fallback: if no handover steps exist yet, infer team vs individual from teams presence
    teams = list((await db.execute(
        select(Team)
        .where(Team.cohort_id == cohort_id, Team.is_observer.is_(False))
        .order_by(Team.name.asc())
    )).scalars().all())
    if not steps and teams:
        team_scoped = True

    allocs = list((await db.execute(
        select(CohortKitAllocation).where(CohortKitAllocation.cohort_id == cohort_id)
    )).scalars().all())
    alloc_by_team = {a.team_id: a for a in allocs if a.team_id is not None}
    alloc_by_user = {a.user_id: a for a in allocs if a.user_id is not None}

    logs = list((await db.execute(
        select(KitHandoverLog)
        .where(KitHandoverLog.cohort_id == cohort_id)
        .order_by(KitHandoverLog.created_at.desc())
    )).scalars().all())
    item_titles = {s.id: s.title for s in steps}
    serialized_logs = await _serialize_logs(db, logs, item_titles=item_titles)
    logs_by_alloc: dict[uuid.UUID, list[dict[str, Any]]] = {}
    for lg in serialized_logs:
        aid = uuid.UUID(lg["allocation_id"])
        logs_by_alloc.setdefault(aid, []).append(lg)

    # Batch kit counts for conflict detection
    holders_by_kit: dict[uuid.UUID, list[str]] = {}
    team_name_by_id = {t.id: t.name for t in teams}

    # Fetch individual cohort users (always useful if individual-scoped or mixed)
    students: list[tuple[uuid.UUID, str, str | None]] = []
    if not team_scoped:
        reg_rows = (await db.execute(
            select(Registration, Contact)
            .join(Contact, Contact.id == Registration.contact_id)
            .where(Registration.cohort_id == cohort_id, Registration.status != "cancelled")
        )).all()
        contact_ids = [c.id for _, c in reg_rows]
        emails = [c.email.lower() for _, c in reg_rows if c.email]
        users_by_contact: dict[uuid.UUID, User] = {}
        users_by_email: dict[str, User] = {}
        if contact_ids:
            u_rows = (await db.execute(select(User).where(User.contact_id.in_(contact_ids)))).scalars().all()
            users_by_contact = {u.contact_id: u for u in u_rows if u.contact_id}
        if emails:
            u_rows_e = (await db.execute(
                select(User).where(func.lower(User.email).in_(emails))
            )).scalars().all()
            users_by_email = {u.email.lower(): u for u in u_rows_e if u.email}

        seen_uids: set[uuid.UUID] = set()
        for _, contact in reg_rows:
            u = users_by_contact.get(contact.id) or (
                users_by_email.get(contact.email.lower()) if contact.email else None
            )
            if u is not None and u.id not in seen_uids:
                seen_uids.add(u.id)
                students.append((u.id, u.full_name, u.email))
        # Include any user who already has an allocation in this cohort
        extra_uids = set(alloc_by_user.keys()) - seen_uids
        if extra_uids:
            extra_users = (await db.execute(select(User).where(User.id.in_(extra_uids)))).scalars().all()
            for u in extra_users:
                students.append((u.id, u.full_name, u.email))
        students.sort(key=lambda x: x[1].lower())

    user_name_by_id = {uid: name for uid, name, _ in students}

    # Build holders map for duplicate kit detection
    for a in allocs:
        if a.kit_id is None:
            continue
        label = None
        if a.team_id and a.team_id in team_name_by_id:
            label = team_name_by_id[a.team_id]
        elif a.user_id and a.user_id in user_name_by_id:
            label = user_name_by_id[a.user_id]
        if label:
            holders_by_kit.setdefault(a.kit_id, []).append(label)

    # Batch kit metadata
    all_kit_ids = {a.kit_id for a in allocs if a.kit_id is not None}
    default_kit_ids = set((await db.execute(
        select(CohortKit.kit_id).where(CohortKit.cohort_id == cohort_id)
    )).scalars().all())
    all_kit_ids.update(default_kit_ids)
    kits_by_id: dict[uuid.UUID, Kit] = {}
    if all_kit_ids:
        k_rows = (await db.execute(select(Kit).where(Kit.id.in_(all_kit_ids)))).scalars().all()
        kits_by_id = {k.id: k for k in k_rows}
    tpl_ids = {k.template_id for k in kits_by_id.values()}
    tpl_names = (
        dict((await db.execute(select(KitTemplate.id, KitTemplate.name).where(KitTemplate.id.in_(tpl_ids)))).all())
        if tpl_ids
        else {}
    )

    # Progress lookup for handover steps
    step_ids = [s.id for s in steps]
    team_progress_map: dict[tuple[uuid.UUID, uuid.UUID], LmsProgramTeamItemProgress] = {}
    ind_progress_map: dict[tuple[uuid.UUID, uuid.UUID], LmsProgramItemProgress] = {}
    assignment_by_user: dict[uuid.UUID, uuid.UUID] = {}
    if step_ids:
        if team_scoped and teams:
            tp_rows = (await db.execute(
                select(LmsProgramTeamItemProgress).where(
                    LmsProgramTeamItemProgress.item_id.in_(step_ids),
                    LmsProgramTeamItemProgress.team_id.in_([t.id for t in teams]),
                )
            )).scalars().all()
            team_progress_map = {(r.team_id, r.item_id): r for r in tp_rows}
        elif not team_scoped and students:
            assignments = (await db.execute(
                select(LmsProgramAssignment).where(
                    LmsProgramAssignment.cohort_id == cohort_id,
                    LmsProgramAssignment.user_id.in_([uid for uid, _, _ in students]),
                )
            )).scalars().all()
            assignment_by_user = {a.user_id: a.id for a in assignments}
            if assignment_by_user:
                ip_rows = (await db.execute(
                    select(LmsProgramItemProgress).where(
                        LmsProgramItemProgress.item_id.in_(step_ids),
                        LmsProgramItemProgress.assignment_id.in_(list(assignment_by_user.values())),
                    )
                )).scalars().all()
                inv_map = {aid: uid for uid, aid in assignment_by_user.items()}
                for r in ip_rows:
                    uid = inv_map.get(r.assignment_id)
                    if uid:
                        ind_progress_map[(uid, r.item_id)] = r

    # Team member counts in one query
    member_counts: dict[uuid.UUID, int] = {}
    if team_scoped and teams:
        mc_rows = (await db.execute(
            select(TeamMember.team_id, func.count(TeamMember.user_id))
            .where(TeamMember.team_id.in_([t.id for t in teams]))
            .group_by(TeamMember.team_id)
        )).all()
        member_counts = dict(mc_rows)

    def _build_row(
        *,
        row_key: str,
        name: str,
        email: str | None,
        team_id: uuid.UUID | None,
        user_id: uuid.UUID | None,
        member_count: int | None,
        alloc: CohortKitAllocation | None,
    ) -> dict[str, Any]:
        kit = kits_by_id.get(alloc.kit_id) if (alloc and alloc.kit_id) else None
        row_logs = logs_by_alloc.get(alloc.id, []) if alloc else []
        open_issues = [lg for lg in row_logs if lg["status"] == "issue" and not lg["ops_resolution"]]
        duplicate_holders = (
            [h for h in holders_by_kit.get(kit.id, []) if h != name]
            if kit is not None
            else []
        )
        step_states: list[dict[str, Any]] = []
        for s in steps:
            if team_scoped and team_id is not None:
                p = team_progress_map.get((team_id, s.id))
                done = p is not None and p.status == "done"
                completed_at = p.completed_at.isoformat() if (p and p.completed_at) else None
            elif not team_scoped and user_id is not None:
                p_ind = ind_progress_map.get((user_id, s.id))
                done = p_ind is not None and p_ind.status == "done"
                completed_at = p_ind.completed_at.isoformat() if (p_ind and p_ind.completed_at) else None
            else:
                done = False
                completed_at = None
            step_log = next(
                (lg for lg in row_logs if lg["program_item_id"] == str(s.id)),
                None,
            )
            step_states.append({
                "item_id": str(s.id),
                "title": s.title,
                "done": done or (step_log is not None),
                "completed_at": completed_at or (step_log["created_at"] if step_log else None),
                "latest_log": step_log,
            })

        return {
            "row_key": row_key,
            "name": name,
            "email": email,
            "team_id": str(team_id) if team_id else None,
            "user_id": str(user_id) if user_id else None,
            "member_count": member_count,
            "allocation_id": str(alloc.id) if alloc else None,
            "kit_id": str(kit.id) if kit else None,
            "kit_label": kit.label if kit else None,
            "kit_status": kit.status if kit else None,
            "kit_template_name": tpl_names.get(kit.template_id) if kit else None,
            "current_state": alloc.current_state if alloc else "unassigned",
            "open_issue_count": len(open_issues),
            "duplicate_holders": duplicate_holders,
            "step_states": step_states,
            "logs": row_logs,
        }

    rows: list[dict[str, Any]] = []
    if team_scoped:
        for t in teams:
            rows.append(_build_row(
                row_key=f"team:{t.id}",
                name=t.name,
                email=None,
                team_id=t.id,
                user_id=None,
                member_count=member_counts.get(t.id, 0),
                alloc=alloc_by_team.get(t.id),
            ))
    else:
        for uid, uname, uemail in students:
            rows.append(_build_row(
                row_key=f"user:{uid}",
                name=uname,
                email=uemail,
                team_id=None,
                user_id=uid,
                member_count=None,
                alloc=alloc_by_user.get(uid),
            ))

    conflicts = [
        {
            "kit_id": str(kid),
            "kit_label": kits_by_id[kid].label if kid in kits_by_id else "",
            "holders": holders,
        }
        for kid, holders in holders_by_kit.items()
        if len(holders) > 1
    ]

    # All selectable kits for pre-assignment dropdown (cohort defaults first)
    all_kits_rows = list((await db.execute(
        select(Kit).where(Kit.status.in_(("working", "damaged"))).order_by(Kit.label.asc())
    )).scalars().all())
    all_tpl_ids = {k.template_id for k in all_kits_rows}
    all_tpl_names = (
        dict((await db.execute(
            select(KitTemplate.id, KitTemplate.name).where(KitTemplate.id.in_(all_tpl_ids))
        )).all())
        if all_tpl_ids
        else {}
    )
    available_kits = sorted(
        [
            {
                "id": str(k.id),
                "label": k.label,
                "status": k.status,
                "template_name": all_tpl_names.get(k.template_id, ""),
                "is_cohort_default": k.id in default_kit_ids,
            }
            for k in all_kits_rows
        ],
        key=lambda x: (not x["is_cohort_default"], x["label"]),
    )

    assigned_count = sum(1 for r in rows if r["kit_id"])
    open_issues_count = sum(r["open_issue_count"] for r in rows)
    completed_handovers = sum(
        sum(1 for st in r["step_states"] if st["done"]) for r in rows
    )
    total_handovers = len(rows) * len(steps)

    return {
        "scope": "team" if team_scoped else "individual",
        "handover_steps": [{"id": str(s.id), "title": s.title, "scope": s.scope} for s in steps],
        "rows": rows,
        "conflicts": conflicts,
        "available_kits": available_kits,
        "summary": {
            "total_rows": len(rows),
            "assigned_count": assigned_count,
            "completed_handovers": completed_handovers,
            "total_handovers": total_handovers,
            "open_issues_count": open_issues_count,
            "conflict_count": len(conflicts),
        },
    }


async def ops_assign_kit(
    db: AsyncSession,
    *,
    cohort_id: uuid.UUID,
    team_id: uuid.UUID | None,
    user_id: uuid.UUID | None,
    kit_id: uuid.UUID | None,
    actor_user_id: uuid.UUID,
) -> dict[str, Any]:
    if (team_id is None) == (user_id is None):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Provide exactly one of team_id or user_id")
    if kit_id is not None and await db.get(Kit, kit_id) is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Kit not found")

    alloc = await get_or_create_allocation(
        db,
        cohort_id=cohort_id,
        team_id=team_id,
        user_id=user_id,
        assigned_by_user_id=actor_user_id,
    )
    alloc.kit_id = kit_id
    alloc.assigned_by_user_id = actor_user_id
    alloc.updated_at = _now()
    await db.commit()
    return {"allocation_id": str(alloc.id), "kit_id": str(alloc.kit_id) if alloc.kit_id else None}


async def ops_confirm_handover_step(
    db: AsyncSession,
    *,
    cohort_id: uuid.UUID,
    program_item_id: uuid.UUID,
    team_id: uuid.UUID | None,
    user_id: uuid.UUID | None,
    kit_id: uuid.UUID | None,
    comment: str | None,
    actor_user_id: uuid.UUID,
) -> dict[str, Any]:
    item = await db.get(LmsProgramItem, program_item_id)
    if item is None or item.item_type != "kit_handover":
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Kit handover step not found")

    if item.scope == "team" and team_id is None:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="team_id is required for a team-scoped step")
    if item.scope != "team" and user_id is None:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="user_id is required for an individual step")

    alloc = await get_or_create_allocation(
        db,
        cohort_id=cohort_id,
        team_id=team_id if item.scope == "team" else None,
        user_id=None if item.scope == "team" else user_id,
        assigned_by_user_id=actor_user_id,
    )
    if kit_id is not None:
        if await db.get(Kit, kit_id) is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Kit not found")
        alloc.kit_id = kit_id

    log = KitHandoverLog(
        id=uuid.uuid4(),
        allocation_id=alloc.id,
        cohort_id=cohort_id,
        kit_id=alloc.kit_id,
        program_item_id=item.id,
        event_type="ops_confirm",
        status="ok",
        comment=comment.strip() if comment and comment.strip() else "Confirmed by operations",
        photos=[],
        logged_by_user_id=actor_user_id,
    )
    db.add(log)

    if item.scope == "team":
        dummy_assignment = LmsProgramAssignment(cohort_id=cohort_id, user_id=actor_user_id, lms_program_id=uuid.uuid4())
        await _mark_handover_progress_done(
            db,
            assignment=dummy_assignment,
            item=item,
            team_id=team_id,
            actor_user_id=actor_user_id,
            confirmed_by_user_id=actor_user_id,
        )
    else:
        assignment = (await db.execute(
            select(LmsProgramAssignment).where(
                LmsProgramAssignment.cohort_id == cohort_id,
                LmsProgramAssignment.user_id == user_id,
            )
        )).scalars().first()
        if assignment is not None:
            await _mark_handover_progress_done(
                db,
                assignment=assignment,
                item=item,
                team_id=None,
                actor_user_id=actor_user_id,
                confirmed_by_user_id=actor_user_id,
            )

    await db.flush()
    await _recompute_allocation_state(db, alloc)
    await db.commit()
    return {"ok": True, "log_id": str(log.id)}


async def ops_resolve_log(
    db: AsyncSession,
    *,
    cohort_id: uuid.UUID,
    log_id: uuid.UUID,
    resolution: str,
    note: str | None,
    actor_user_id: uuid.UUID,
) -> dict[str, Any]:
    if resolution not in ("resolved", "inventory_updated", "ignored"):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Invalid resolution")
    log = (await db.execute(
        select(KitHandoverLog).where(
            KitHandoverLog.id == log_id,
            KitHandoverLog.cohort_id == cohort_id,
        )
    )).scalars().first()
    if log is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Handover log not found")
    log.ops_resolution = resolution
    log.ops_note = note.strip() if note and note.strip() else None
    log.ops_resolved_by_user_id = actor_user_id
    log.ops_resolved_at = _now()
    alloc = await db.get(CohortKitAllocation, log.allocation_id)
    if alloc is not None:
        await db.flush()
        await _recompute_allocation_state(db, alloc)
    await db.commit()
    return {"ok": True, "current_state": alloc.current_state if alloc else "ok"}


async def ops_mark_kit_damaged(
    db: AsyncSession,
    *,
    cohort_id: uuid.UUID,
    kit_id: uuid.UUID,
    note: str | None,
    log_id: uuid.UUID | None,
    actor_user_id: uuid.UUID,
) -> dict[str, Any]:
    kit = await db.get(Kit, kit_id)
    if kit is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Kit not found")
    kit.status = "damaged"
    stamp = _now().strftime("%Y-%m-%d")
    addition = f"[{stamp}] Flagged damaged from cohort handover"
    if note and note.strip():
        addition = f"{addition}: {note.strip()}"
    kit.notes = f"{kit.notes}\n{addition}".strip() if kit.notes else addition

    if log_id is not None:
        log = (await db.execute(
            select(KitHandoverLog).where(
                KitHandoverLog.id == log_id,
                KitHandoverLog.cohort_id == cohort_id,
            )
        )).scalars().first()
        if log is not None:
            log.ops_resolution = "inventory_updated"
            log.ops_note = note.strip() if note and note.strip() else "Kit marked damaged in inventory"
            log.ops_resolved_by_user_id = actor_user_id
            log.ops_resolved_at = _now()
            alloc = await db.get(CohortKitAllocation, log.allocation_id)
            if alloc is not None:
                await db.flush()
                await _recompute_allocation_state(db, alloc)
    await db.commit()
    return {"ok": True, "kit_id": str(kit.id), "kit_status": kit.status}
