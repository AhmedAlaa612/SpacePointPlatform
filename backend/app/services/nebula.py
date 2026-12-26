"""Nebula Studio domain service — tenant isolation, permissions, attachment resolution,
AI JSON slide normalization, and zero-N+1 hydrators.
"""

from __future__ import annotations

import json
import re
import uuid
from dataclasses import dataclass
from typing import Any

from fastapi import HTTPException, status
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.nebula.deck import (
    NebulaAsset,
    NebulaBrandKit,
    NebulaComment,
    NebulaDeck,
    NebulaDeckAttachment,
    NebulaFolder,
    NebulaIcon,
    NebulaTheme,
)
from app.models.sessions.cohort import Cohort
from app.models.sessions.program import Program
from app.models.sessions.registration import Registration
from app.models.sessions.session import Session, SessionInstructor
from app.models.spine.organization import Organization
from app.models.user import User
from app.services import storage
from app.services.org_access import (
    effective_org_roles,
    is_ops_or_admin,
    is_org_manager,
)
from app.services.website_events import resolve_user_organization

NEBULA_ASSET_BUCKET = "nebula-assets"
VALID_FORMATS = {"16:9", "1:1", "4:5", "9:16", "a4", "wide"}
VALID_STATUSES = {"draft", "in_review", "approved"}
VALID_TEAM_ACCESS = {"org_members", "managers_only", "private"}


@dataclass
class NebulaActorContext:
    user: User
    is_ops_admin: bool
    org: Organization | None
    org_id: uuid.UUID | None
    is_org_owner_or_coordinator: bool
    is_instructor: bool
    is_sp_brand_manager: bool = False


async def resolve_nebula_actor(db: AsyncSession, user: User) -> NebulaActorContext:
    ops = is_ops_or_admin(user)
    roles = set(user.role_values)
    org: Organization | None = None
    org_mgr = False
    is_inst = any(r in roles for r in ("instructor", "facilitator"))

    if "organization" in roles:
        org = await resolve_user_organization(db, user)
        if org is not None:
            is_owner = org.owner_user_id == user.id
            o_roles = effective_org_roles(user, is_owner=is_owner)
            org_mgr = is_owner or ("coordinator" in o_roles)
            if "instructor" in o_roles:
                is_inst = True
            if not ops and not bool(getattr(org, "nebula_enabled", True)):
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Nebula Studio is disabled for this organization.",
                )
    elif not ops and not is_inst:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have access to Nebula Studio.",
        )

    sp_brand_mgr = ops or ("facilitator" in roles and org is None)
    return NebulaActorContext(
        user=user,
        is_ops_admin=ops,
        org=org,
        org_id=org.id if org is not None and not ops else None,
        is_org_owner_or_coordinator=org_mgr,
        is_instructor=is_inst,
        is_sp_brand_manager=sp_brand_mgr,
    )


def can_manage_brand_resource(ctx: NebulaActorContext, resource_org_id: uuid.UUID | None) -> bool:
    """SpacePoint team (ops/admin/facilitator) manages global assets (org=NULL).
    Organization owners/coordinators manage their own org's assets.
    """
    if ctx.is_ops_admin:
        return True
    if resource_org_id is None:
        return ctx.is_sp_brand_manager
    if ctx.org is not None:
        return resource_org_id == ctx.org.id and ctx.is_org_owner_or_coordinator
    return False


_SVG_DANGEROUS_BLOCKS_RE = re.compile(
    r"<\s*(script|foreignObject|iframe|object|embed)\b[^>]*>[\s\S]*?<\s*/\s*\1\s*>|"
    r"<\s*(script|foreignObject|iframe|object|embed)\b[^>]*/\s*>",
    re.IGNORECASE,
)
_SVG_EVENT_ATTR_RE = re.compile(r"\s+on[a-zA-Z]+\s*=\s*(\"[^\"]*\"|'[^']*'|[^\s>]+)", re.IGNORECASE)
_SVG_JS_URI_RE = re.compile(r"(href|xlink:href)\s*=\s*([\"'])\s*javascript:[\s\S]*?\2", re.IGNORECASE)


def sanitize_svg(raw_svg: str) -> str:
    text = (raw_svg or "").strip()
    if not text or not re.search(r"<\s*svg\b", text, re.IGNORECASE):
        raise HTTPException(status_code=422, detail="Invalid SVG file: missing <svg> root element.")
    text = _SVG_DANGEROUS_BLOCKS_RE.sub("", text)
    text = _SVG_EVENT_ATTR_RE.sub("", text)
    text = _SVG_JS_URI_RE.sub("", text)
    return text


async def user_assigned_scopes(
    db: AsyncSession, user_id: uuid.UUID,
) -> tuple[set[uuid.UUID], set[uuid.UUID], set[uuid.UUID]]:
    """Return `(session_ids, cohort_ids, program_ids)` assigned to `user_id`."""
    rows = (
        await db.execute(
            select(Session.id, Session.cohort_id, Cohort.program_id)
            .join(SessionInstructor, SessionInstructor.session_id == Session.id)
            .join(Cohort, Cohort.id == Session.cohort_id)
            .where(SessionInstructor.user_id == user_id)
        )
    ).all()
    session_ids = {r[0] for r in rows if r[0]}
    cohort_ids = {r[1] for r in rows if r[1]}
    program_ids = {r[2] for r in rows if r[2]}
    return session_ids, cohort_ids, program_ids


def org_can_access_global_deck(org: Organization | None, deck: NebulaDeck) -> bool:
    if deck.organization_id is not None:
        return False
    if org is None:
        return False
    if deck.is_template:
        return True
    scope = (getattr(org, "deck_scope", None) or "own").strip().lower()
    if scope == "all":
        return True
    if scope == "selected":
        allowed = {str(x) for x in (getattr(org, "allowed_deck_ids", None) or [])}
        return str(deck.id) in allowed
    return False


async def matching_attachments_for_user(
    db: AsyncSession, deck_id: uuid.UUID, user_id: uuid.UUID,
) -> list[NebulaDeckAttachment]:
    s_ids, c_ids, p_ids = await user_assigned_scopes(db, user_id)
    conds = []
    if s_ids:
        conds.append(NebulaDeckAttachment.session_id.in_(s_ids))
    if c_ids:
        conds.append(NebulaDeckAttachment.cohort_id.in_(c_ids))
    if p_ids:
        conds.append(NebulaDeckAttachment.program_id.in_(p_ids))
    if not conds:
        return []
    return list(
        (
            await db.execute(
                select(NebulaDeckAttachment).where(
                    NebulaDeckAttachment.deck_id == deck_id,
                    or_(*conds),
                )
            )
        ).scalars().all()
    )


async def can_read_deck(db: AsyncSession, deck: NebulaDeck, ctx: NebulaActorContext) -> bool:
    if ctx.is_ops_admin:
        return True
    if deck.created_by == ctx.user.id:
        return True

    # Strict organization sandbox isolation
    if ctx.org is not None:
        if deck.organization_id == ctx.org.id:
            if ctx.is_org_owner_or_coordinator:
                return True
            if deck.team_access == "org_members":
                return True
            return bool(await matching_attachments_for_user(db, deck.id, ctx.user.id))
        if deck.organization_id is not None:
            return False
        if org_can_access_global_deck(ctx.org, deck):
            return True
        return bool(await matching_attachments_for_user(db, deck.id, ctx.user.id))

    # SpacePoint internal instructor / facilitator
    if deck.organization_id is not None:
        return False
    if deck.is_template or deck.team_access == "org_members":
        return True
    return bool(await matching_attachments_for_user(db, deck.id, ctx.user.id))


async def can_edit_deck(db: AsyncSession, deck: NebulaDeck, ctx: NebulaActorContext) -> bool:
    if ctx.is_ops_admin:
        return True
    if deck.is_locked:
        return False
    if deck.created_by == ctx.user.id:
        return True

    if ctx.org is not None:
        if deck.organization_id != ctx.org.id:
            return False
        if ctx.is_org_owner_or_coordinator:
            return True
        atts = await matching_attachments_for_user(db, deck.id, ctx.user.id)
        return any(a.instructor_access == "editable" for a in atts)

    # SpacePoint internal instructor
    if deck.organization_id is not None:
        return False
    atts = await matching_attachments_for_user(db, deck.id, ctx.user.id)
    return any(a.instructor_access == "editable" for a in atts)


def can_delete_deck(deck: NebulaDeck, ctx: NebulaActorContext) -> bool:
    if ctx.is_ops_admin:
        return True
    if deck.is_locked:
        return False
    if ctx.org is not None:
        if deck.organization_id != ctx.org.id:
            return False
        return ctx.is_org_owner_or_coordinator or deck.created_by == ctx.user.id
    return deck.organization_id is None and deck.created_by == ctx.user.id


async def can_student_read_deck(db: AsyncSession, deck: NebulaDeck, user: User) -> bool:
    if is_ops_or_admin(user):
        return True
    if not deck.student_access_enabled:
        return False
    if deck.created_by == user.id:
        return True
    # Check active registration in any attached cohort/session/program
    if user.contact_id is None:
        return False
    reg_cohorts = set(
        (
            await db.execute(
                select(Registration.cohort_id).where(
                    Registration.contact_id == user.contact_id,
                    Registration.status.in_(("registered", "attended", "completed")),
                )
            )
        ).scalars().all()
    )
    if not reg_cohorts:
        return False
    atts = (
        await db.execute(
            select(NebulaDeckAttachment).where(NebulaDeckAttachment.deck_id == deck.id)
        )
    ).scalars().all()
    if not atts:
        return False
    cohort_rows = (
        await db.execute(select(Cohort.id, Cohort.program_id).where(Cohort.id.in_(reg_cohorts)))
    ).all()
    reg_programs = {r[1] for r in cohort_rows if r[1]}
    sess_ids = set(
        (
            await db.execute(select(Session.id).where(Session.cohort_id.in_(reg_cohorts)))
        ).scalars().all()
    )
    for att in atts:
        if att.cohort_id and att.cohort_id in reg_cohorts:
            return True
        if att.session_id and att.session_id in sess_ids:
            return True
        if att.program_id and att.program_id in reg_programs:
            return True
    return False


async def can_manage_attachment_target(
    db: AsyncSession,
    ctx: NebulaActorContext,
    *,
    scope_type: str,
    program_id: uuid.UUID | None,
    cohort_id: uuid.UUID | None,
    session_id: uuid.UUID | None,
) -> tuple[bool, uuid.UUID | None]:
    """Return `(allowed, owner_organization_id)` for a target Program/Cohort/Session."""
    target_org_id: uuid.UUID | None = None
    if scope_type == "session" and session_id:
        sess = await db.get(Session, session_id)
        if not sess:
            raise HTTPException(status_code=404, detail="Session not found")
        cohort = await db.get(Cohort, sess.cohort_id)
        program = await db.get(Program, cohort.program_id) if cohort else None
        target_org_id = (cohort.organization_id if cohort and cohort.organization_id else None) or (
            program.organization_id if program else None
        )
        if ctx.is_ops_admin:
            return True, target_org_id
        if ctx.org is not None and ctx.is_org_owner_or_coordinator and target_org_id == ctx.org.id:
            return True, target_org_id
        inst = await db.scalar(
            select(SessionInstructor.id).where(
                SessionInstructor.session_id == session_id,
                SessionInstructor.user_id == ctx.user.id,
            )
        )
        return inst is not None, target_org_id

    if scope_type == "cohort" and cohort_id:
        cohort = await db.get(Cohort, cohort_id)
        if not cohort:
            raise HTTPException(status_code=404, detail="Cohort not found")
        program = await db.get(Program, cohort.program_id)
        target_org_id = cohort.organization_id or (program.organization_id if program else None)
        if ctx.is_ops_admin:
            return True, target_org_id
        if ctx.org is not None and ctx.is_org_owner_or_coordinator and target_org_id == ctx.org.id:
            return True, target_org_id
        return False, target_org_id

    if scope_type == "program" and program_id:
        program = await db.get(Program, program_id)
        if not program:
            raise HTTPException(status_code=404, detail="Program not found")
        target_org_id = program.organization_id
        if ctx.is_ops_admin:
            return True, target_org_id
        if ctx.org is not None and ctx.is_org_owner_or_coordinator and target_org_id == ctx.org.id:
            return True, target_org_id
        return False, target_org_id

    raise HTTPException(status_code=422, detail="Invalid attachment target")


def normalize_slide(raw: dict[str, Any]) -> dict[str, Any]:
    """Normalize a single slide dict (supports Nebula v1 and v2 AI JSON shapes)."""
    s = dict(raw or {})
    slide_id = str(s.get("id") or f"s_{uuid.uuid4().hex[:10]}")
    stype = str(s.get("type") or "canvas").strip().lower()
    notes = str(s.get("notes") or "")
    hidden = bool(s.get("hidden", False))
    title = str(s.get("title") or "")

    # Map Nebula v1 text/title/image slides into editable canvas elements cleanly
    if stype in ("title", "text", "image") and not s.get("els"):
        els: list[dict[str, Any]] = []
        y = 110
        if s.get("badge"):
            els.append({
                "id": f"e_{uuid.uuid4().hex[:8]}",
                "k": "badge",
                "text": str(s["badge"]),
                "x": 96,
                "y": 76,
                "w": 240,
                "h": 46,
                "fill": "#653F84",
                "color": "#FFFFFF",
                "size": 22,
                "b": True,
                "al": "c",
            })
            y = 152
        if title:
            els.append({
                "id": f"e_{uuid.uuid4().hex[:8]}",
                "k": "text",
                "text": title,
                "x": 96,
                "y": y,
                "w": 1360,
                "h": 130,
                "size": 74 if stype == "title" else 60,
                "b": True,
                "color": "#FFFFFF",
                "al": "l",
            })
            y += 155
        if s.get("subtitle"):
            els.append({
                "id": f"e_{uuid.uuid4().hex[:8]}",
                "k": "text",
                "text": str(s["subtitle"]),
                "x": 96,
                "y": y,
                "w": 1200,
                "h": 110,
                "size": 36,
                "b": False,
                "color": "#D6C7E1",
                "al": "l",
            })
        elif s.get("bullets"):
            bullets_raw = s["bullets"]
            if isinstance(bullets_raw, list):
                text_body = "\n".join(f"- {b}" for b in bullets_raw)
            else:
                text_body = "\n".join(
                    line if line.startswith("-") else f"- {line}"
                    for line in str(bullets_raw).splitlines()
                    if line.strip()
                )
            els.append({
                "id": f"e_{uuid.uuid4().hex[:8]}",
                "k": "text",
                "text": text_body,
                "x": 96,
                "y": y + 10,
                "w": 1360,
                "h": 420,
                "size": 36,
                "b": False,
                "color": "#FFFFFF",
                "al": "l",
            })
        if stype == "image" and s.get("imageUrl"):
            els.append({
                "id": f"e_{uuid.uuid4().hex[:8]}",
                "k": "image",
                "src": str(s["imageUrl"]),
                "x": 160,
                "y": y,
                "w": 1280,
                "h": 500,
            })
        if s.get("caption"):
            els.append({
                "id": f"e_{uuid.uuid4().hex[:8]}",
                "k": "text",
                "text": str(s["caption"]),
                "x": 96,
                "y": 760,
                "w": 1360,
                "h": 60,
                "size": 26,
                "b": False,
                "color": "#D6C7E1",
                "al": "l",
            })
        return {
            "id": slide_id,
            "type": "canvas",
            "title": title or stype.capitalize(),
            "notes": notes,
            "hidden": hidden,
            "els": els,
        }

    if stype == "interactive":
        return {
            "id": slide_id,
            "type": "simulation",
            "title": title or str(s.get("key") or "Simulation"),
            "notes": notes,
            "hidden": hidden,
            "provider": "rover_math",
            "target_id": str(s.get("key") or "forces"),
        }

    if stype == "canvas":
        els_out = []
        for el in (s.get("els") or []):
            if not isinstance(el, dict):
                continue
            item = dict(el)
            item["id"] = str(item.get("id") or f"e_{uuid.uuid4().hex[:8]}")
            els_out.append(item)
        return {
            "id": slide_id,
            "type": "canvas",
            "title": title or "Design Slide",
            "notes": notes,
            "hidden": hidden,
            "bg": s.get("bg"),
            "els": els_out,
        }

    s["id"] = slide_id
    s["type"] = stype if stype in ("canvas", "book", "simulation", "question", "media", "live_game", "html", "pdf") else "canvas"
    s["title"] = title or s["type"].replace("_", " ").title()
    s["notes"] = notes
    s["hidden"] = hidden
    return s


def parse_nebula_json_slides(payload: dict[str, Any] | str) -> tuple[str | None, str | None, list[dict[str, Any]]]:
    """Parse AI-generated JSON (Nebula v1 `spacepoint-rover-slides` or v2 `spacepoint-nebula`)."""
    data: Any = payload
    if isinstance(payload, str):
        cleaned = payload.strip()
        if cleaned.startswith("```"):
            lines = cleaned.splitlines()
            if len(lines) >= 2:
                cleaned = "\n".join(lines[1:-1] if lines[-1].strip().startswith("```") else lines[1:])
        try:
            data = json.loads(cleaned)
        except json.JSONDecodeError as exc:
            raise HTTPException(status_code=422, detail=f"Invalid JSON: {exc.msg}") from exc

    if not isinstance(data, dict) or not isinstance(data.get("slides"), list):
        raise HTTPException(status_code=422, detail="JSON must be an object containing a 'slides' array.")

    title = str(data["title"]).strip()[:255] if data.get("title") else None
    fmt = str(data["format"]).strip() if data.get("format") in VALID_FORMATS else None
    if not fmt and str(data.get("size") or "") in VALID_FORMATS:
        fmt = str(data["size"])
    slides = [normalize_slide(s) for s in data["slides"] if isinstance(s, dict)]
    if not slides:
        raise HTTPException(status_code=422, detail="No valid slides found in JSON payload.")
    return title, fmt, slides


async def resolve_brand_kit_out(
    kit: NebulaBrandKit,
    ctx: NebulaActorContext | None = None,
) -> dict[str, Any]:
    logo_url = kit.logo_url
    if kit.logo_bucket and kit.logo_path:
        logo_url = await storage.resolve_url(kit.logo_bucket, kit.logo_path, kit.logo_url)
    return {
        "id": kit.id,
        "organization_id": kit.organization_id,
        "scope": "organization" if kit.organization_id else "spacepoint",
        "name": kit.name,
        "logo_url": logo_url,
        "tokens_json": kit.tokens_json or {},
        "is_default": bool(kit.is_default),
        "can_manage": can_manage_brand_resource(ctx, kit.organization_id) if ctx is not None else False,
        "created_at": kit.created_at,
        "updated_at": kit.updated_at,
    }


async def resolve_theme_out(
    theme: NebulaTheme,
    ctx: NebulaActorContext | None = None,
) -> dict[str, Any]:
    bg_image_url = theme.bg_image_url
    if theme.bg_image_bucket and theme.bg_image_path:
        bg_image_url = await storage.resolve_url(theme.bg_image_bucket, theme.bg_image_path, theme.bg_image_url)
    return {
        "id": theme.id,
        "organization_id": theme.organization_id,
        "scope": "organization" if theme.organization_id else "spacepoint",
        "name": theme.name,
        "category": theme.category or "Custom",
        "tokens_json": theme.tokens_json or {},
        "bg_image_url": bg_image_url,
        "is_default": bool(theme.is_default),
        "can_manage": can_manage_brand_resource(ctx, theme.organization_id) if ctx is not None else False,
        "created_at": theme.created_at,
        "updated_at": theme.updated_at,
    }


async def resolve_icon_out(
    icon: NebulaIcon,
    ctx: NebulaActorContext | None = None,
) -> dict[str, Any]:
    url: str | None = None
    if icon.file_bucket and icon.file_path:
        url = await storage.resolve_url(icon.file_bucket, icon.file_path)
    return {
        "id": icon.id,
        "organization_id": icon.organization_id,
        "scope": "organization" if icon.organization_id else "spacepoint",
        "name": icon.name,
        "category": icon.category or "SpacePoint",
        "tags": list(icon.tags or []),
        "mime_type": icon.mime_type,
        "svg_content": icon.svg_content,
        "url": url,
        "colorable": bool(icon.colorable),
        "can_manage": can_manage_brand_resource(ctx, icon.organization_id) if ctx is not None else False,
        "created_at": icon.created_at,
        "updated_at": icon.updated_at,
    }


async def hydrate_deck_summaries(
    db: AsyncSession,
    decks: list[NebulaDeck],
    ctx: NebulaActorContext | None = None,
) -> list[dict[str, Any]]:
    """Batch-hydrate deck metadata with ZERO N+1 queries."""
    if not decks:
        return []
    deck_ids = [d.id for d in decks]
    org_ids = {d.organization_id for d in decks if d.organization_id}
    folder_ids = {d.folder_id for d in decks if d.folder_id}
    kit_ids = {d.brand_kit_id for d in decks if d.brand_kit_id}
    user_ids = {d.created_by for d in decks if d.created_by}

    orgs = {}
    if org_ids:
        orgs = {
            o.id: o.name_latin
            for o in (await db.execute(select(Organization).where(Organization.id.in_(org_ids)))).scalars().all()
        }
    folders = {}
    if folder_ids:
        folders = {
            f.id: f.name
            for f in (await db.execute(select(NebulaFolder).where(NebulaFolder.id.in_(folder_ids)))).scalars().all()
        }
    kits = {}
    if kit_ids:
        kits = {
            k.id: k.name
            for k in (await db.execute(select(NebulaBrandKit).where(NebulaBrandKit.id.in_(kit_ids)))).scalars().all()
        }
    users = {}
    if user_ids:
        users = {
            u.id: (u.full_name or u.email)
            for u in (await db.execute(select(User).where(User.id.in_(user_ids)))).scalars().all()
        }

    att_rows = (
        await db.execute(
            select(NebulaDeckAttachment)
            .where(NebulaDeckAttachment.deck_id.in_(deck_ids))
            .order_by(NebulaDeckAttachment.sort_order.asc(), NebulaDeckAttachment.attached_at.asc())
        )
    ).scalars().all()

    att_prog_ids = {a.program_id for a in att_rows if a.program_id}
    att_coh_ids = {a.cohort_id for a in att_rows if a.cohort_id}
    att_sess_ids = {a.session_id for a in att_rows if a.session_id}

    prog_labels = {}
    if att_prog_ids:
        prog_labels = {
            p.id: p.name
            for p in (await db.execute(select(Program).where(Program.id.in_(att_prog_ids)))).scalars().all()
        }
    coh_labels = {}
    if att_coh_ids:
        coh_labels = {
            c.id: c.name
            for c in (await db.execute(select(Cohort).where(Cohort.id.in_(att_coh_ids)))).scalars().all()
        }
    sess_labels = {}
    if att_sess_ids:
        for s in (await db.execute(select(Session).where(Session.id.in_(att_sess_ids)))).scalars().all():
            date_str = s.meeting_date.isoformat() if s.meeting_date else ""
            sess_labels[s.id] = f"{s.title or 'Session'} ({date_str})" if date_str else (s.title or "Session")

    atts_by_deck: dict[uuid.UUID, list[dict[str, Any]]] = {}
    for a in att_rows:
        if a.scope_type == "session":
            label = sess_labels.get(a.session_id, "Session")
        elif a.scope_type == "cohort":
            label = f"{coh_labels.get(a.cohort_id, 'Cohort')} (All sessions)"
        else:
            label = prog_labels.get(a.program_id, "Program")
        atts_by_deck.setdefault(a.deck_id, []).append({
            "id": a.id,
            "deck_id": a.deck_id,
            "scope_type": a.scope_type,
            "scope_label": label,
            "program_id": a.program_id,
            "cohort_id": a.cohort_id,
            "session_id": a.session_id,
            "instructor_access": a.instructor_access,
            "sort_order": a.sort_order,
            "attached_at": a.attached_at,
        })

    s_ids: set[uuid.UUID] = set()
    c_ids: set[uuid.UUID] = set()
    p_ids: set[uuid.UUID] = set()
    if ctx is not None and not ctx.is_ops_admin:
        s_ids, c_ids, p_ids = await user_assigned_scopes(db, ctx.user.id)

    results: list[dict[str, Any]] = []
    for d in decks:
        deck_atts = atts_by_deck.get(d.id, [])
        editable = False
        deletable = False
        if ctx is not None:
            if ctx.is_ops_admin:
                editable = True
                deletable = True
            elif not d.is_locked:
                if d.created_by == ctx.user.id:
                    editable = True
                    deletable = True
                elif ctx.org is not None and d.organization_id == ctx.org.id and ctx.is_org_owner_or_coordinator:
                    editable = True
                    deletable = True
                else:
                    for a in deck_atts:
                        matches = (
                            (a["session_id"] and a["session_id"] in s_ids)
                            or (a["cohort_id"] and a["cohort_id"] in c_ids)
                            or (a["program_id"] and a["program_id"] in p_ids)
                        )
                        if matches and a["instructor_access"] == "editable":
                            editable = True
                            break

        access_label = "Locked" if d.is_locked else ("Editable" if editable else "Fixed (Present only)")
        results.append({
            "id": d.id,
            "organization_id": d.organization_id,
            "organization_name": orgs.get(d.organization_id) if d.organization_id else "SpacePoint",
            "source_deck_id": d.source_deck_id,
            "folder_id": d.folder_id,
            "folder_name": folders.get(d.folder_id) if d.folder_id else None,
            "brand_kit_id": d.brand_kit_id,
            "brand_kit_name": kits.get(d.brand_kit_id) if d.brand_kit_id else None,
            "title": d.title,
            "description": d.description,
            "format": d.format,
            "theme_key": d.theme_key,
            "show_logo": bool(d.show_logo),
            "logo_pos": d.logo_pos,
            "status": d.status,
            "is_locked": bool(d.is_locked),
            "is_template": bool(d.is_template),
            "template_category": d.template_category,
            "slide_count": d.slide_count,
            "version": d.version,
            "team_access": d.team_access,
            "public_share_enabled": bool(d.public_share_enabled),
            "public_share_token": d.public_share_token if editable or (ctx and ctx.is_ops_admin) else None,
            "student_access_enabled": bool(d.student_access_enabled),
            "created_by": d.created_by,
            "created_by_name": users.get(d.created_by) if d.created_by else None,
            "can_edit": editable,
            "can_delete": deletable,
            "access_label": access_label,
            "attachments": deck_atts,
            "created_at": d.created_at,
            "updated_at": d.updated_at,
        })
    return results
