"""Nebula Studio FastAPI router (`/nebula/*`).

Static/paged endpoints are deliberately registered BEFORE `/{deck_id}` routes
so FastAPI never attempts to parse literals like `paged` or `public` as UUIDs.
"""

from __future__ import annotations

import secrets
import uuid
from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Request, UploadFile, status
from sqlalchemy import and_, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import defer

from app.core.dependencies import get_current_active_user
from app.db.session import get_db
from app.models.games.game import Game, GameQuestion
from app.models.games.run import GameRun
from app.models.games.session_assignment import GameSessionAssignment, GameSessionQuestion
from app.services.games.runs import get_or_create_open_run
from app.models.lms.arcade_game import ArcadeGame
from app.models.lms.book import LmsBook
from app.models.nebula.deck import (
    NebulaAsset,
    NebulaBrandKit,
    NebulaComment,
    NebulaDeck,
    NebulaDeckAttachment,
    NebulaFolder,
    NebulaIcon,
    NebulaLayout,
    NebulaPollSession,
    NebulaPollVote,
    NebulaTheme,
)
from app.models.sessions.cohort import Cohort
from app.models.sessions.program import Program
from app.models.sessions.session import Session, SessionInstructor
from app.models.spine.organization import Organization
from app.models.user import User
from app.schemas.nebula import (
    NebulaAssetOut,
    NebulaAttachmentDetailOut,
    NebulaBrandKitIn,
    NebulaBrandKitOut,
    NebulaBrandKitUpdateIn,
    NebulaCommentIn,
    NebulaCommentOut,
    NebulaCommentUpdateIn,
    NebulaDeckAttachmentIn,
    NebulaDeckAttachmentUpdateIn,
    NebulaDeckCreateIn,
    NebulaDeckDetailOut,
    NebulaDeckDuplicateIn,
    NebulaDeckShareIn,
    NebulaDeckSummaryOut,
    NebulaDeckUpdateIn,
    NebulaEmbeddablesOut,
    NebulaEmbedGameRunOut,
    NebulaLiveGameRunCreateIn,
    NebulaFolderIn,
    NebulaFolderOut,
    NebulaFolderUpdateIn,
    NebulaIconOut,
    NebulaIconUpdateIn,
    NebulaJsonImportIn,
    NebulaLayoutIn,
    NebulaLayoutOut,
    NebulaLayoutUpdateIn,
    NebulaPollCreateIn,
    NebulaPollOut,
    NebulaPollUpdateIn,
    NebulaPollVoteIn,
    NebulaPublicPollOut,
    NebulaThemeIn,
    NebulaThemeOut,
    NebulaThemeUpdateIn,
)
from app.schemas.pagination import DEFAULT_PAGE_SIZE, PaginatedResponse, build_page, clamp_pagination
from app.services import storage
from app.services.lms.books import accessible_org_book_ids
from app.services.nebula_import import import_pdf_to_slides, import_pptx_to_slides
from app.services.nebula_polls import (
    aggregate_poll_results,
    generate_join_code,
    redact_question_for_audience,
    safe_publish_poll,
)
from app.services.nebula import (
    NEBULA_ASSET_BUCKET,
    NebulaActorContext,
    can_delete_deck,
    can_edit_deck,
    can_manage_attachment_target,
    can_manage_brand_resource,
    can_read_deck,
    can_student_read_deck,
    hydrate_deck_summaries,
    normalize_slide,
    parse_nebula_json_slides,
    resolve_brand_kit_out,
    resolve_icon_out,
    resolve_nebula_actor,
    resolve_theme_out,
    sanitize_svg,
    user_assigned_scopes,
)

router = APIRouter(prefix="/nebula", tags=["nebula"])

MAX_ASSET_BYTES = 20 * 1024 * 1024  # 20 MB (images / PDFs)
MAX_VIDEO_ASSET_BYTES = 100 * 1024 * 1024  # 100 MB (videos)
ALLOWED_ASSET_MIME_TYPES = {
    "image/png",
    "image/jpeg",
    "image/jpg",
    "image/webp",
    "image/gif",
    "video/mp4",
    "video/webm",
    "video/quicktime",
    "application/pdf",
}
_ASSET_EXT_TO_MIME = {
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".gif": "image/gif",
    ".mp4": "video/mp4",
    ".webm": "video/webm",
    ".mov": "video/quicktime",
    ".pdf": "application/pdf",
}


def _sanitize_slides_for_viewer(slides: list[dict[str, Any]] | None) -> list[dict[str, Any]]:
    """Strip hidden slides and presenter speaker notes for public/student viewers."""
    out: list[dict[str, Any]] = []
    for raw in slides or []:
        if not isinstance(raw, dict) or raw.get("hidden"):
            continue
        cleaned = {k: v for k, v in raw.items() if k != "notes"}
        out.append(cleaned)
    return out


async def _get_deck_or_404(db: AsyncSession, deck_id: uuid.UUID) -> NebulaDeck:
    deck = await db.get(NebulaDeck, deck_id)
    if deck is None:
        raise HTTPException(status_code=404, detail="Presentation not found")
    return deck


def _target_org_for_create(ctx: NebulaActorContext, requested_org_id: uuid.UUID | None) -> uuid.UUID | None:
    if ctx.is_ops_admin:
        return requested_org_id
    return ctx.org.id if ctx.org is not None else None


# ── Public & Student Viewers (registered first before /{deck_id}) ────────────

@router.get("/public/{public_token}", response_model=NebulaDeckDetailOut)
async def get_public_deck(public_token: str, db: AsyncSession = Depends(get_db)):
    deck = (
        await db.execute(
            select(NebulaDeck).where(
                NebulaDeck.public_share_token == public_token,
                NebulaDeck.public_share_enabled.is_(True),
            )
        )
    ).scalars().first()
    if deck is None:
        raise HTTPException(status_code=404, detail="Shared presentation not found or disabled")
    summary = (await hydrate_deck_summaries(db, [deck], ctx=None))[0]
    kit_out = None
    if deck.brand_kit_id:
        kit = await db.get(NebulaBrandKit, deck.brand_kit_id)
        if kit:
            kit_out = await resolve_brand_kit_out(kit)
    return {
        **summary,
        "public_share_token": None,
        "slides_json": _sanitize_slides_for_viewer(deck.slides_json),
        "brand_kit": kit_out,
        "comments_count": 0,
    }


@router.get("/student/{deck_id}", response_model=NebulaDeckDetailOut)
async def get_student_deck(
    deck_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    deck = await _get_deck_or_404(db, deck_id)
    if not await can_student_read_deck(db, deck, current_user):
        raise HTTPException(status_code=403, detail="This presentation is not available to your account.")
    summary = (await hydrate_deck_summaries(db, [deck], ctx=None))[0]
    kit_out = None
    if deck.brand_kit_id:
        kit = await db.get(NebulaBrandKit, deck.brand_kit_id)
        if kit:
            kit_out = await resolve_brand_kit_out(kit)
    return {
        **summary,
        "public_share_token": None,
        "slides_json": _sanitize_slides_for_viewer(deck.slides_json),
        "brand_kit": kit_out,
        "comments_count": 0,
    }


# ── Portal Embeddables Picker (Books, Arcade Sims, Native 3D) ────────────────

@router.get("/embeddables", response_model=NebulaEmbeddablesOut)
async def list_embeddables(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    ctx = await resolve_nebula_actor(db, current_user)
    book_stmt = select(LmsBook).where(LmsBook.is_published.is_(True)).order_by(LmsBook.title.asc())
    if ctx.org is not None and not ctx.is_ops_admin:
        allowed_ids = await accessible_org_book_ids(db, ctx.org)
        if allowed_ids is not None:
            if not allowed_ids:
                book_rows = []
            else:
                book_stmt = book_stmt.where(LmsBook.id.in_(allowed_ids))
                book_rows = list((await db.execute(book_stmt)).scalars().all())
        else:
            book_rows = list((await db.execute(book_stmt)).scalars().all())
    else:
        book_rows = list((await db.execute(book_stmt)).scalars().all())

    books_out = []
    for b in book_rows:
        chapters_out = []
        for ch in (b.outline or []):
            if not isinstance(ch, dict):
                continue
            spreads = []
            for lesson in (ch.get("lessons") or []):
                if not isinstance(lesson, dict):
                    continue
                spreads.append({
                    "spread": str(lesson.get("spread") or ""),
                    "title_en": str(lesson.get("title_en") or lesson.get("title") or "Page"),
                    "title_ar": lesson.get("title_ar"),
                })
            chapters_out.append({
                "key": str(ch.get("key") or ch.get("code") or "ch"),
                "title_en": str(ch.get("title_en") or ch.get("title") or "Chapter"),
                "title_ar": ch.get("title_ar"),
                "spreads": spreads,
            })
        books_out.append({
            "id": b.id,
            "slug": b.slug,
            "title": b.title,
            "title_ar": b.title_ar,
            "chapters": chapters_out,
        })

    sims_out = [
        {"provider": "satkit", "key": "satkit-assembly", "title": "SatKit 1U 3D Assembly", "module_name": "CubeSat 3D", "blurb": "Interactive 1U CubeSat structural assembly viewer."},
        {"provider": "rocketlab", "key": "rocket-lab", "title": "RocketLab 3D Flight Lab", "module_name": "RocketLab", "blurb": "Standalone 3D launch trajectory, propulsion, and flight campaign sandbox."},
        {"provider": "drone", "key": "drone-flight", "title": "Drone Flight Simulator", "module_name": "DroneBench", "blurb": "3D multirotor flight simulator with hover, gates, landing, and soccer modes."},
        {"provider": "drone", "key": "drone-mechanical", "title": "Drone Airframe Assembly", "module_name": "DroneBench", "blurb": "Interactive 3D quadcopter mechanical build and CG balance bench."},
        {"provider": "drone", "key": "drone-electrical", "title": "Drone Electrical & Motor Test", "module_name": "DroneBench", "blurb": "3D wiring, soldering, multimeter probing, and motor spin test bench."},
        {"provider": "drone", "key": "drone-software", "title": "Drone Firmware & Betaflight", "module_name": "DroneBench", "blurb": "Interactive flight controller tuning, blocks, and C++ firmware bench."},
        {"provider": "drone", "key": "drone-pcb", "title": "Drone PCB Design Bench", "module_name": "DroneBench", "blurb": "Interactive quadcopter PCB layout and power routing simulator."},
        {"provider": "hardware", "key": "uart", "title": "UART Cross-Over Wiring Lab", "module_name": "Hardware Lab", "blurb": "Interactive TX/RX/GND pin wiring and serial link verification lab."},
        {"provider": "hardware", "key": "i2c", "title": "I2C Bus Addressing Lab", "module_name": "Hardware Lab", "blurb": "Interactive SDA/SCL shared bus wiring and device address lab."},
        {"provider": "hardware", "key": "can", "title": "CAN Bus Telemetry Lab", "module_name": "Hardware Lab", "blurb": "Interactive differential CAN-H/CAN-L telemetry wiring lab."},
        {"provider": "hardware", "key": "spi", "title": "SPI Peripheral Wiring Lab", "module_name": "Hardware Lab", "blurb": "Interactive MOSI/MISO/SCK/CS peripheral bus wiring lab."},
        {"provider": "figure3d", "key": "satkit-3d", "title": "3D Model: SatKit CubeSat", "module_name": "3D Model", "blurb": "Turn the CubeSat, switch the Sun and eclipse, see through it, and explode the stack."},
        {"provider": "figure3d", "key": "water-rocket-3d", "title": "3D Model: Water Rocket", "module_name": "3D Model", "blurb": "Choose water and angle, pump, and launch in interactive 3D."},
        {"provider": "rover", "key": "rpm", "title": "Wheel RPM", "module_name": "Rover Math", "blurb": "How fast must the wheels spin?"},
        {"provider": "rover", "key": "forces", "title": "Forces on a slope", "module_name": "Rover Math", "blurb": "How hard must the motors push?"},
        {"provider": "rover", "key": "torque", "title": "Torque per wheel", "module_name": "Rover Math", "blurb": "How much twist does each wheel need?"},
        {"provider": "rover", "key": "gears", "title": "Gearbox", "module_name": "Rover Math", "blurb": "Why the motor has a gearbox"},
        {"provider": "rover", "key": "battery", "title": "Battery run time", "module_name": "Rover Math", "blurb": "How long will the battery last?"},
        {"provider": "rover", "key": "ramp", "title": "Pythagoras: ramp", "module_name": "Rover Math", "blurb": "How long is the ramp?"},
        {"provider": "rover", "key": "step", "title": "Pythagoras: step", "module_name": "Rover Math", "blurb": "Can one wheel climb the step?"},
        {"provider": "rover", "key": "turn", "title": "Pythagoras: turning", "module_name": "Rover Math", "blurb": "Why corner wheels skid when turning"},
        {"provider": "rover", "key": "nav", "title": "Pythagoras: navigation", "module_name": "Rover Math", "blurb": "The shortest way to the target"},
        {"provider": "rover", "key": "tip", "title": "Tipping angle", "module_name": "Rover Math", "blurb": "When does the rover tip over?"},
        {"provider": "rover", "key": "encoder", "title": "Wheel encoder", "module_name": "Rover Math", "blurb": "How far has the rover driven?"},
        {"provider": "rover", "key": "signal", "title": "Signal delay", "module_name": "Rover Math", "blurb": "Why rovers must drive themselves"},
        {"provider": "rover", "key": "design", "title": "Design check", "module_name": "Rover Math", "blurb": "Does our rover pass?"},
    ]
    arcade_rows = (
        await db.execute(
            select(ArcadeGame)
            .where(ArcadeGame.is_active.is_(True))
            .order_by(ArcadeGame.position.asc())
        )
    ).scalars().all()
    for g in arcade_rows:
        sims_out.append({
            "provider": "arcade",
            "key": g.game_key,
            "title": g.title,
            "module_name": g.module_name,
            "blurb": g.blurb,
        })

    # Auto-discover interactive sandboxes inside published LMS Books
    for b in books_out:
        for ch in b["chapters"]:
            for sp in ch["spreads"]:
                sp_key = str(sp.get("spread") or "").strip()
                sp_title = str(sp.get("title_en") or "").strip()
                if not sp_key:
                    continue
                if "box" in sp_key.lower() or "sandbox" in sp_title.lower():
                    sims_out.append({
                        "provider": "book_sim",
                        "key": f"{b['id']}:{sp_key}",
                        "title": sp_title or sp_key,
                        "module_name": "Book Sandbox",
                        "blurb": f"{ch['title_en']} — Interactive sandbox from {b['title']}.",
                    })

    # Live Game Runs (lobby/live prioritized, then most recent)
    run_stmt = (
        select(
            GameRun.id,
            Game.id,
            Game.title,
            Session.id,
            Session.title,
            GameRun.status,
            GameRun.run_no,
            GameRun.created_at,
        )
        .join(GameSessionAssignment, GameSessionAssignment.id == GameRun.assignment_id)
        .join(Game, Game.id == GameSessionAssignment.game_id)
        .join(Session, Session.id == GameSessionAssignment.session_id)
    )
    if not ctx.is_ops_admin:
        s_ids, _, _ = await user_assigned_scopes(db, current_user.id)
        if s_ids:
            run_stmt = run_stmt.where(
                or_(Session.id.in_(s_ids), GameRun.created_by == current_user.id)
            )
        else:
            run_stmt = run_stmt.where(GameRun.created_by == current_user.id)

    run_rows = (
        await db.execute(run_stmt.order_by(GameRun.created_at.desc()).limit(50))
    ).all()
    status_rank = {"live": 0, "lobby": 1, "ended": 2}
    run_rows_sorted = sorted(run_rows, key=lambda r: (status_rank.get(r[5], 3), -r[7].timestamp()))
    game_runs_out = [
        {
            "run_id": r[0],
            "game_id": r[1],
            "game_title": r[2],
            "session_id": r[3],
            "session_title": r[4] or "Session",
            "status": r[5],
            "run_no": int(r[6]),
        }
        for r in run_rows_sorted
    ]

    # Game Templates + Sessions for creating a live run directly from Nebula
    tpl_rows = (
        await db.execute(
            select(
                Game.id,
                Game.title,
                Game.description,
                func.count(GameQuestion.id),
            )
            .outerjoin(GameQuestion, GameQuestion.game_id == Game.id)
            .group_by(Game.id)
            .order_by(Game.created_at.desc())
            .limit(100)
        )
    ).all()
    game_templates_out = [
        {
            "id": r[0],
            "title": r[1],
            "description": r[2],
            "question_count": int(r[3] or 0),
        }
        for r in tpl_rows
    ]

    sess_stmt = select(Session.id, Session.title).order_by(Session.created_at.desc()).limit(50)
    if not ctx.is_ops_admin:
        s_ids, _, _ = await user_assigned_scopes(db, current_user.id)
        if s_ids:
            sess_stmt = sess_stmt.where(Session.id.in_(s_ids))
        else:
            sess_stmt = sess_stmt.where(Session.id.is_(None))
    sess_rows = (await db.execute(sess_stmt)).all()
    sessions_out = [
        {"id": r[0], "title": r[1] or "Session"}
        for r in sess_rows
    ]

    return {
        "books": books_out,
        "simulations": sims_out,
        "game_runs": game_runs_out,
        "game_templates": game_templates_out,
        "sessions": sessions_out,
    }


@router.post("/live-game/runs", response_model=NebulaEmbedGameRunOut, status_code=201)
async def create_nebula_live_game_run(
    payload: NebulaLiveGameRunCreateIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    ctx = await resolve_nebula_actor(db, current_user)
    game = await db.get(Game, payload.game_id)
    if game is None:
        raise HTTPException(status_code=404, detail="Quiz template not found")

    target_session_id = payload.session_id
    if target_session_id is None and payload.deck_id is not None:
        att = (
            await db.execute(
                select(NebulaDeckAttachment.session_id)
                .where(
                    NebulaDeckAttachment.deck_id == payload.deck_id,
                    NebulaDeckAttachment.session_id.isnot(None),
                )
                .limit(1)
            )
        ).first()
        if att:
            target_session_id = att[0]
    if target_session_id is None:
        if not ctx.is_ops_admin:
            s_ids, _, _ = await user_assigned_scopes(db, current_user.id)
            if s_ids:
                target_session_id = next(iter(s_ids))
        else:
            first_sess = (
                await db.execute(select(Session.id).order_by(Session.created_at.desc()).limit(1))
            ).first()
            if first_sess:
                target_session_id = first_sess[0]

    if target_session_id is None:
        raise HTTPException(
            status_code=400,
            detail="No session available to host a live game run. Attach this deck to a session or select a session first.",
        )

    session_row = await db.get(Session, target_session_id)
    if session_row is None:
        raise HTTPException(status_code=404, detail="Session not found")

    assignment = (
        await db.execute(
            select(GameSessionAssignment)
            .where(
                GameSessionAssignment.session_id == target_session_id,
                GameSessionAssignment.game_id == game.id,
            )
            .order_by(GameSessionAssignment.created_at.desc())
            .limit(1)
        )
    ).scalars().first()

    if assignment is None:
        assignment = GameSessionAssignment(
            session_id=target_session_id,
            game_id=game.id,
            time_limit_seconds=game.default_time_limit_seconds,
            floor_pct=game.default_floor_pct,
            blackout_count=game.default_blackout_count,
            assigned_by=current_user.id,
        )
        db.add(assignment)
        await db.flush()

        tpl_qs = (
            await db.execute(
                select(GameQuestion)
                .where(GameQuestion.game_id == game.id)
                .order_by(GameQuestion.position.asc())
            )
        ).scalars().all()
        for q in tpl_qs:
            db.add(
                GameSessionQuestion(
                    assignment_id=assignment.id,
                    position=q.position,
                    prompt=q.prompt,
                    image_url=q.image_url,
                    options=q.options,
                    time_limit_seconds=q.time_limit_seconds,
                    points_mode=q.points_mode,
                )
            )
        await db.flush()

    run = await get_or_create_open_run(db, assignment=assignment, created_by=current_user.id)
    await db.commit()
    await db.refresh(run)
    return {
        "run_id": run.id,
        "game_id": game.id,
        "game_title": game.title,
        "session_id": session_row.id,
        "session_title": session_row.title or "Session",
        "status": run.status,
        "run_no": int(run.run_no),
    }


# ── Live Audience Polls (M3) ─────────────────────────────────────────────────

async def _hydrate_poll_out(db: AsyncSession, poll: NebulaPollSession) -> dict[str, Any]:
    votes = list(
        (
            await db.execute(
                select(NebulaPollVote).where(NebulaPollVote.poll_session_id == poll.id)
            )
        ).scalars().all()
    )
    results = aggregate_poll_results(poll.question_json or {}, votes)
    return {
        "id": poll.id,
        "deck_id": poll.deck_id,
        "slide_id": poll.slide_id,
        "join_code": poll.join_code,
        "status": poll.status,
        "question": poll.question_json or {},
        "total_votes": len(votes),
        "results": results,
        "created_at": poll.created_at,
        "updated_at": poll.updated_at,
    }


def _get_realtime_redis_from_request(request: Request):
    return getattr(request.app.state, "realtime_redis", None)


@router.get("/polls/code/{join_code}", response_model=NebulaPublicPollOut)
async def get_public_poll(join_code: str, db: AsyncSession = Depends(get_db)):
    code = join_code.strip().upper()
    poll = (
        await db.execute(select(NebulaPollSession).where(NebulaPollSession.join_code == code))
    ).scalars().first()
    if poll is None:
        raise HTTPException(status_code=404, detail="Live poll not found.")
    votes = list(
        (
            await db.execute(
                select(NebulaPollVote).where(NebulaPollVote.poll_session_id == poll.id)
            )
        ).scalars().all()
    )
    results = (
        aggregate_poll_results(poll.question_json or {}, votes)
        if poll.status == "revealed"
        else None
    )
    return {
        "join_code": poll.join_code,
        "status": poll.status,
        "question": redact_question_for_audience(poll.question_json or {}, poll.status),
        "total_votes": len(votes),
        "results": results,
    }


@router.post("/polls/code/{join_code}/vote")
async def submit_public_poll_vote(
    join_code: str,
    body: NebulaPollVoteIn,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    code = join_code.strip().upper()
    poll = (
        await db.execute(select(NebulaPollSession).where(NebulaPollSession.join_code == code))
    ).scalars().first()
    if poll is None:
        raise HTTPException(status_code=404, detail="Live poll not found.")
    if poll.status != "open":
        raise HTTPException(status_code=409, detail="Voting is currently closed for this question.")

    ans_payload = body.answer if isinstance(body.answer, dict) else {"value": body.answer}
    existing = (
        await db.execute(
            select(NebulaPollVote).where(
                NebulaPollVote.poll_session_id == poll.id,
                NebulaPollVote.voter_key == body.voter_key.strip(),
            )
        )
    ).scalars().first()
    if existing is not None:
        existing.answer_json = ans_payload
        if body.voter_name is not None:
            existing.voter_name = body.voter_name.strip()[:80] or None
        existing.updated_at = datetime.now(timezone.utc)
    else:
        db.add(
            NebulaPollVote(
                poll_session_id=poll.id,
                voter_key=body.voter_key.strip(),
                voter_name=(body.voter_name or "").strip()[:80] or None,
                answer_json=ans_payload,
            )
        )
    await db.flush()
    await db.commit()

    hydrated = await _hydrate_poll_out(db, poll)
    await safe_publish_poll(
        _get_realtime_redis_from_request(request),
        poll.join_code,
        "vote_update",
        {
            "join_code": poll.join_code,
            "status": poll.status,
            "total_votes": hydrated["total_votes"],
            "results": hydrated["results"],
        },
    )
    return {"ok": True, "total_votes": hydrated["total_votes"]}


@router.get("/polls/{poll_id}/results", response_model=NebulaPollOut)
async def get_poll_results(
    poll_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    ctx = await resolve_nebula_actor(db, current_user)
    poll = await db.get(NebulaPollSession, poll_id)
    if poll is None:
        raise HTTPException(status_code=404, detail="Poll not found.")
    deck = await _get_deck_or_404(db, poll.deck_id)
    if not await can_read_deck(db, deck, ctx):
        raise HTTPException(status_code=403, detail="Forbidden")
    return await _hydrate_poll_out(db, poll)


@router.patch("/polls/{poll_id}", response_model=NebulaPollOut)
async def update_poll(
    poll_id: uuid.UUID,
    body: NebulaPollUpdateIn,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    ctx = await resolve_nebula_actor(db, current_user)
    poll = await db.get(NebulaPollSession, poll_id)
    if poll is None:
        raise HTTPException(status_code=404, detail="Poll not found.")
    deck = await _get_deck_or_404(db, poll.deck_id)
    if not await can_read_deck(db, deck, ctx):
        raise HTTPException(status_code=403, detail="Forbidden")

    if body.clear_votes:
        old_votes = list(
            (
                await db.execute(
                    select(NebulaPollVote).where(NebulaPollVote.poll_session_id == poll.id)
                )
            ).scalars().all()
        )
        for v in old_votes:
            await db.delete(v)
    if body.status is not None:
        poll.status = body.status
    await db.flush()
    await db.commit()

    hydrated = await _hydrate_poll_out(db, poll)
    await safe_publish_poll(
        _get_realtime_redis_from_request(request),
        poll.join_code,
        "poll_state",
        {
            "join_code": poll.join_code,
            "status": poll.status,
            "total_votes": hydrated["total_votes"],
            "question": redact_question_for_audience(poll.question_json or {}, poll.status),
            "results": hydrated["results"] if poll.status == "revealed" else None,
        },
    )
    return hydrated


# ── PPTX / PDF Importers (M3, registered BEFORE /{deck_id}) ──────────────────

@router.post("/decks/import-pptx", response_model=NebulaDeckDetailOut, status_code=201)
async def import_deck_pptx(
    file: UploadFile = File(...),
    title: str | None = Form(None),
    folder_id: uuid.UUID | None = Form(None),
    brand_kit_id: uuid.UUID | None = Form(None),
    deck_id: uuid.UUID | None = Form(None),
    mode: str = Form("editable"),
    organization_id: uuid.UUID | None = Form(None),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    ctx = await resolve_nebula_actor(db, current_user)
    data = await file.read()
    if len(data) > MAX_ASSET_BYTES:
        raise HTTPException(status_code=413, detail="File too large (max 20 MB)")
    orig_name = file.filename or "presentation.pptx"
    raw_name = orig_name.rsplit(".", 1)[0]
    source_ext = ("." + orig_name.rsplit(".", 1)[-1].lower()) if "." in orig_name else ".pptx"
    import_mode = "visual" if mode == "visual" else "editable"

    if deck_id is not None:
        deck = await _get_deck_or_404(db, deck_id)
        if not await can_edit_deck(db, deck, ctx):
            raise HTTPException(status_code=403, detail="You do not have edit access to this deck.")
        _, new_slides = await import_pptx_to_slides(
            db,
            file_bytes=data,
            filename=raw_name,
            org_id=deck.organization_id,
            deck_id=deck.id,
            user_id=current_user.id,
            mode=import_mode,
            source_ext=source_ext,
        )
        merged = list(deck.slides_json or []) + new_slides
        deck.slides_json = merged
        deck.slide_count = len(merged)
        deck.version += 1
        deck.updated_by = current_user.id
        await db.flush()
        await db.commit()
    else:
        target_org = _target_org_for_create(ctx, organization_id)
        fmt_key, new_slides = await import_pptx_to_slides(
            db,
            file_bytes=data,
            filename=raw_name,
            org_id=target_org,
            deck_id=None,
            user_id=current_user.id,
            mode=import_mode,
            source_ext=source_ext,
        )
        deck = NebulaDeck(
            organization_id=target_org,
            folder_id=folder_id,
            brand_kit_id=brand_kit_id,
            title=(title or raw_name or "Imported PPTX").strip()[:255],
            format=fmt_key,
            slides_json=new_slides,
            slide_count=len(new_slides),
            created_by=current_user.id,
            updated_by=current_user.id,
        )
        db.add(deck)
        await db.flush()
        await db.commit()

    summary = (await hydrate_deck_summaries(db, [deck], ctx=ctx))[0]
    kit_out = None
    if deck.brand_kit_id:
        kit = await db.get(NebulaBrandKit, deck.brand_kit_id)
        if kit:
            kit_out = await resolve_brand_kit_out(kit)
    return {**summary, "slides_json": deck.slides_json, "brand_kit": kit_out, "comments_count": 0}


@router.post("/decks/import-pdf", response_model=NebulaDeckDetailOut, status_code=201)
async def import_deck_pdf(
    file: UploadFile = File(...),
    title: str | None = Form(None),
    folder_id: uuid.UUID | None = Form(None),
    brand_kit_id: uuid.UUID | None = Form(None),
    deck_id: uuid.UUID | None = Form(None),
    organization_id: uuid.UUID | None = Form(None),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    ctx = await resolve_nebula_actor(db, current_user)
    data = await file.read()
    if len(data) > MAX_ASSET_BYTES:
        raise HTTPException(status_code=413, detail="File too large (max 20 MB)")
    raw_name = (file.filename or "document.pdf").rsplit(".", 1)[0]

    if deck_id is not None:
        deck = await _get_deck_or_404(db, deck_id)
        if not await can_edit_deck(db, deck, ctx):
            raise HTTPException(status_code=403, detail="You do not have edit access to this deck.")
        _, new_slides = await import_pdf_to_slides(
            db,
            file_bytes=data,
            filename=raw_name,
            org_id=deck.organization_id,
            deck_id=deck.id,
            user_id=current_user.id,
        )
        merged = list(deck.slides_json or []) + new_slides
        deck.slides_json = merged
        deck.slide_count = len(merged)
        deck.version += 1
        deck.updated_by = current_user.id
        await db.flush()
        await db.commit()
    else:
        target_org = _target_org_for_create(ctx, organization_id)
        fmt_key, new_slides = await import_pdf_to_slides(
            db,
            file_bytes=data,
            filename=raw_name,
            org_id=target_org,
            deck_id=None,
            user_id=current_user.id,
        )
        deck = NebulaDeck(
            organization_id=target_org,
            folder_id=folder_id,
            brand_kit_id=brand_kit_id,
            title=(title or raw_name or "Imported PDF").strip()[:255],
            format=fmt_key,
            slides_json=new_slides,
            slide_count=len(new_slides),
            created_by=current_user.id,
            updated_by=current_user.id,
        )
        db.add(deck)
        await db.flush()
        await db.commit()

    summary = (await hydrate_deck_summaries(db, [deck], ctx=ctx))[0]
    kit_out = None
    if deck.brand_kit_id:
        kit = await db.get(NebulaBrandKit, deck.brand_kit_id)
        if kit:
            kit_out = await resolve_brand_kit_out(kit)
    return {**summary, "slides_json": deck.slides_json, "brand_kit": kit_out, "comments_count": 0}


@router.post("/decks/{deck_id}/polls", response_model=NebulaPollOut, status_code=201)
async def create_or_get_deck_poll(
    deck_id: uuid.UUID,
    body: NebulaPollCreateIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    ctx = await resolve_nebula_actor(db, current_user)
    deck = await _get_deck_or_404(db, deck_id)
    if not await can_read_deck(db, deck, ctx):
        raise HTTPException(status_code=403, detail="Forbidden")

    slide = next(
        (s for s in (deck.slides_json or []) if isinstance(s, dict) and str(s.get("id")) == body.slide_id),
        None,
    )
    if slide is None:
        raise HTTPException(status_code=404, detail="Question slide not found in deck.")

    if not body.reset:
        existing = (
            await db.execute(
                select(NebulaPollSession)
                .where(
                    NebulaPollSession.deck_id == deck.id,
                    NebulaPollSession.slide_id == body.slide_id,
                )
                .order_by(NebulaPollSession.created_at.desc())
                .limit(1)
            )
        ).scalars().first()
        if existing is not None:
            existing.question_json = slide
            await db.flush()
            await db.commit()
            return await _hydrate_poll_out(db, existing)

    join_code = generate_join_code(6)
    while (
        await db.execute(select(NebulaPollSession.id).where(NebulaPollSession.join_code == join_code))
    ).first() is not None:
        join_code = generate_join_code(6)

    poll = NebulaPollSession(
        deck_id=deck.id,
        slide_id=body.slide_id,
        join_code=join_code,
        question_json=slide,
        status="open",
        created_by=current_user.id,
    )
    db.add(poll)
    await db.flush()
    await db.commit()
    return await _hydrate_poll_out(db, poll)


# ── Custom Slide Layouts (M2) ────────────────────────────────────────────────

def _layout_out(layout: NebulaLayout, ctx: NebulaActorContext) -> dict[str, Any]:
    can_manage = bool(
        ctx.is_ops_admin
        or (ctx.org is not None and layout.organization_id == ctx.org.id and ctx.is_org_owner_or_coordinator)
    )
    return {
        "id": layout.id,
        "organization_id": layout.organization_id,
        "name": layout.name,
        "format": layout.format,
        "category": layout.category,
        "elements_json": layout.elements_json or [],
        "bg": layout.bg,
        "can_manage": can_manage,
        "created_at": layout.created_at,
        "updated_at": layout.updated_at,
    }


@router.get("/layouts", response_model=list[NebulaLayoutOut])
async def list_layouts(
    format: str | None = Query(None),
    organization_id: uuid.UUID | None = Query(None),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    ctx = await resolve_nebula_actor(db, current_user)
    stmt = select(NebulaLayout).order_by(NebulaLayout.category.asc(), NebulaLayout.name.asc())
    if ctx.is_ops_admin:
        if organization_id is not None:
            stmt = stmt.where(
                or_(NebulaLayout.organization_id == organization_id, NebulaLayout.organization_id.is_(None))
            )
        else:
            stmt = stmt.where(NebulaLayout.organization_id.is_(None))
    elif ctx.org is not None:
        stmt = stmt.where(
            or_(NebulaLayout.organization_id == ctx.org.id, NebulaLayout.organization_id.is_(None))
        )
    else:
        stmt = stmt.where(NebulaLayout.organization_id.is_(None))
    if format:
        stmt = stmt.where(NebulaLayout.format == format)
    rows = list((await db.execute(stmt)).scalars().all())
    return [_layout_out(l, ctx) for l in rows]


@router.post("/layouts", response_model=NebulaLayoutOut, status_code=201)
async def create_layout(
    body: NebulaLayoutIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    ctx = await resolve_nebula_actor(db, current_user)
    if not ctx.is_ops_admin and not ctx.is_org_owner_or_coordinator:
        raise HTTPException(
            status_code=403,
            detail="Only Operations or organization managers can save custom layouts.",
        )
    target_org = _target_org_for_create(ctx, body.organization_id)
    layout = NebulaLayout(
        organization_id=target_org,
        name=body.name.strip(),
        format=body.format,
        category=body.category.strip() or "Custom",
        elements_json=body.elements_json or [],
        bg=body.bg,
        created_by=current_user.id,
    )
    db.add(layout)
    await db.flush()
    await db.commit()
    return _layout_out(layout, ctx)


@router.patch("/layouts/{layout_id}", response_model=NebulaLayoutOut)
async def update_layout(
    layout_id: uuid.UUID,
    body: NebulaLayoutUpdateIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    ctx = await resolve_nebula_actor(db, current_user)
    layout = await db.get(NebulaLayout, layout_id)
    if not layout:
        raise HTTPException(status_code=404, detail="Layout not found")
    if not ctx.is_ops_admin and (
        not ctx.org or layout.organization_id != ctx.org.id or not ctx.is_org_owner_or_coordinator
    ):
        raise HTTPException(status_code=403, detail="Forbidden")
    if body.name is not None:
        layout.name = body.name.strip()
    if body.format is not None:
        layout.format = body.format
    if body.category is not None:
        layout.category = body.category.strip() or "Custom"
    if body.elements_json is not None:
        layout.elements_json = body.elements_json
    if body.bg is not None:
        layout.bg = body.bg
    await db.flush()
    await db.commit()
    return _layout_out(layout, ctx)


@router.delete("/layouts/{layout_id}", status_code=204)
async def delete_layout(
    layout_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    ctx = await resolve_nebula_actor(db, current_user)
    layout = await db.get(NebulaLayout, layout_id)
    if not layout:
        raise HTTPException(status_code=404, detail="Layout not found")
    if not ctx.is_ops_admin and (
        not ctx.org or layout.organization_id != ctx.org.id or not ctx.is_org_owner_or_coordinator
    ):
        raise HTTPException(status_code=403, detail="Forbidden")
    await db.delete(layout)
    await db.flush()
    await db.commit()


# ── Folders ──────────────────────────────────────────────────────────────────

@router.get("/folders", response_model=list[NebulaFolderOut])
async def list_folders(
    organization_id: uuid.UUID | None = Query(None),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    ctx = await resolve_nebula_actor(db, current_user)
    target_org = organization_id if ctx.is_ops_admin else (ctx.org.id if ctx.org else None)
    stmt = select(NebulaFolder).order_by(NebulaFolder.name.asc())
    if target_org is not None:
        stmt = stmt.where(NebulaFolder.organization_id == target_org)
    else:
        stmt = stmt.where(NebulaFolder.organization_id.is_(None))
    folders = list((await db.execute(stmt)).scalars().all())
    counts: dict[uuid.UUID, int] = {}
    if folders:
        rows = (
            await db.execute(
                select(NebulaDeck.folder_id, func.count(NebulaDeck.id))
                .where(NebulaDeck.folder_id.in_([f.id for f in folders]))
                .group_by(NebulaDeck.folder_id)
            )
        ).all()
        counts = {r[0]: int(r[1]) for r in rows if r[0]}
    return [
        {
            "id": f.id,
            "organization_id": f.organization_id,
            "name": f.name,
            "default_brand_kit_id": f.default_brand_kit_id,
            "deck_count": counts.get(f.id, 0),
            "created_at": f.created_at,
        }
        for f in folders
    ]


@router.post("/folders", response_model=NebulaFolderOut, status_code=201)
async def create_folder(
    body: NebulaFolderIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    ctx = await resolve_nebula_actor(db, current_user)
    folder = NebulaFolder(
        organization_id=_target_org_for_create(ctx, body.organization_id),
        name=body.name.strip(),
        default_brand_kit_id=body.default_brand_kit_id,
        created_by=current_user.id,
    )
    db.add(folder)
    await db.flush()
    await db.commit()
    return {
        "id": folder.id,
        "organization_id": folder.organization_id,
        "name": folder.name,
        "default_brand_kit_id": folder.default_brand_kit_id,
        "deck_count": 0,
        "created_at": folder.created_at,
    }


@router.patch("/folders/{folder_id}", response_model=NebulaFolderOut)
async def update_folder(
    folder_id: uuid.UUID,
    body: NebulaFolderUpdateIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    ctx = await resolve_nebula_actor(db, current_user)
    folder = await db.get(NebulaFolder, folder_id)
    if not folder:
        raise HTTPException(status_code=404, detail="Folder not found")
    if not ctx.is_ops_admin and ctx.org and folder.organization_id != ctx.org.id:
        raise HTTPException(status_code=403, detail="Forbidden")
    if body.name is not None:
        folder.name = body.name.strip()
    if body.default_brand_kit_id is not None:
        folder.default_brand_kit_id = body.default_brand_kit_id
    await db.flush()
    await db.commit()
    return {
        "id": folder.id,
        "organization_id": folder.organization_id,
        "name": folder.name,
        "default_brand_kit_id": folder.default_brand_kit_id,
        "deck_count": 0,
        "created_at": folder.created_at,
    }


@router.delete("/folders/{folder_id}", status_code=204)
async def delete_folder(
    folder_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    ctx = await resolve_nebula_actor(db, current_user)
    folder = await db.get(NebulaFolder, folder_id)
    if not folder:
        raise HTTPException(status_code=404, detail="Folder not found")
    if not ctx.is_ops_admin and (not ctx.org or folder.organization_id != ctx.org.id or not ctx.is_org_owner_or_coordinator):
        raise HTTPException(status_code=403, detail="Forbidden")
    await db.delete(folder)
    await db.flush()
    await db.commit()


# ── Brand Kits ───────────────────────────────────────────────────────────────

def _slugify_org(name: str | None) -> str:
    import re as _re
    s = _re.sub(r"[^a-z0-9]+", "-", (name or "").strip().lower()).strip("-")
    return s or "spacepoint"


@router.get("/brand-kit/context")
async def get_brand_kit_context(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    ctx = await resolve_nebula_actor(db, current_user)
    if ctx.org is not None and not ctx.is_ops_admin:
        slug = _slugify_org(ctx.org.name_latin)
        return {
            "scope": "organization",
            "organization_id": str(ctx.org.id),
            "organization_name": ctx.org.name_latin,
            "slug": slug,
            "kit_name": f"brand-kit-{slug}",
            "can_manage": bool(ctx.is_org_owner_or_coordinator),
        }
    if ctx.org is not None:
        slug = _slugify_org(ctx.org.name_latin)
        return {
            "scope": "organization",
            "organization_id": str(ctx.org.id),
            "organization_name": ctx.org.name_latin,
            "slug": slug,
            "kit_name": f"brand-kit-{slug}",
            "can_manage": True,
        }
    return {
        "scope": "spacepoint",
        "organization_id": None,
        "organization_name": "SpacePoint",
        "slug": "spacepoint",
        "kit_name": "brand-kit-spacepoint",
        "can_manage": bool(ctx.is_sp_brand_manager),
    }


_SP_BUILTIN_LOGOS = [
    (uuid.UUID("00000000-0000-0000-0000-000000005001"), "SpacePoint Original", "/nebula-logos/spacepoint-original.png", True),
    (uuid.UUID("00000000-0000-0000-0000-000000005002"), "SpacePoint Light", "/nebula-logos/spacepoint-light.png", False),
    (uuid.UUID("00000000-0000-0000-0000-000000005003"), "SpacePoint Dark", "/nebula-logos/spacepoint-dark.png", False),
]


async def _ensure_builtin_sp_logos(db: AsyncSession) -> None:
    ids = [row[0] for row in _SP_BUILTIN_LOGOS]
    existing_ids = set(
        (await db.execute(select(NebulaBrandKit.id).where(NebulaBrandKit.id.in_(ids)))).scalars().all()
    )
    missing = [row for row in _SP_BUILTIN_LOGOS if row[0] not in existing_ids]
    if not missing:
        return
    for lid, name, url, is_def in missing:
        db.add(
            NebulaBrandKit(
                id=lid,
                organization_id=None,
                name=name,
                logo_url=url,
                tokens_json={"logo_size": 30, "logo_color": "original", "builtin_sp": True},
                is_default=is_def,
            )
        )
    await db.flush()
    await db.commit()


@router.get("/brand-kits", response_model=list[NebulaBrandKitOut])
async def list_brand_kits(
    organization_id: uuid.UUID | None = Query(None),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    await _ensure_builtin_sp_logos(db)
    ctx = await resolve_nebula_actor(db, current_user)
    stmt = select(NebulaBrandKit).order_by(NebulaBrandKit.is_default.desc(), NebulaBrandKit.name.asc())
    if ctx.is_ops_admin:
        if organization_id is not None:
            stmt = stmt.where(or_(NebulaBrandKit.organization_id == organization_id, NebulaBrandKit.organization_id.is_(None)))
        elif ctx.org is not None:
            stmt = stmt.where(or_(NebulaBrandKit.organization_id == ctx.org.id, NebulaBrandKit.organization_id.is_(None)))
        else:
            stmt = stmt.where(NebulaBrandKit.organization_id.is_(None))
    elif ctx.org is not None:
        stmt = stmt.where(or_(NebulaBrandKit.organization_id == ctx.org.id, NebulaBrandKit.organization_id.is_(None)))
    else:
        stmt = stmt.where(NebulaBrandKit.organization_id.is_(None))
    kits = list((await db.execute(stmt)).scalars().all())
    return [await resolve_brand_kit_out(k, ctx) for k in kits]


@router.post("/brand-kits", response_model=NebulaBrandKitOut, status_code=201)
async def create_brand_kit(
    body: NebulaBrandKitIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    ctx = await resolve_nebula_actor(db, current_user)
    target_org = _target_org_for_create(ctx, body.organization_id)
    if ctx.is_ops_admin and target_org is None and ctx.org is not None:
        target_org = ctx.org.id
    if not can_manage_brand_resource(ctx, target_org):
        raise HTTPException(status_code=403, detail="You do not have permission to create brand kits here.")
    if target_org is not None:
        org_row = await db.get(Organization, target_org)
        auto_name = f"brand-kit-{_slugify_org(org_row.name_latin if org_row else None)}"
    else:
        auto_name = "brand-kit-spacepoint"
    raw_name = (body.name or "").strip()
    final_name = auto_name if (not raw_name or raw_name.startswith("brand-kit-")) else raw_name
    if body.is_default:
        existing = (
            await db.execute(
                select(NebulaBrandKit).where(
                    NebulaBrandKit.organization_id == target_org if target_org else NebulaBrandKit.organization_id.is_(None)
                )
            )
        ).scalars().all()
        for e in existing:
            e.is_default = False
    kit = NebulaBrandKit(
        organization_id=target_org,
        name=final_name,
        tokens_json=body.tokens_json or {},
        logo_url=body.logo_url,
        is_default=body.is_default,
        created_by=current_user.id,
    )
    db.add(kit)
    await db.flush()
    await db.commit()
    return await resolve_brand_kit_out(kit, ctx)


@router.patch("/brand-kits/{kit_id}", response_model=NebulaBrandKitOut)
async def update_brand_kit(
    kit_id: uuid.UUID,
    body: NebulaBrandKitUpdateIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    ctx = await resolve_nebula_actor(db, current_user)
    kit = await db.get(NebulaBrandKit, kit_id)
    if not kit:
        raise HTTPException(status_code=404, detail="Brand kit not found")
    if not can_manage_brand_resource(ctx, kit.organization_id):
        raise HTTPException(status_code=403, detail="Forbidden")
    if body.name is not None:
        kit.name = body.name.strip()
    if body.tokens_json is not None:
        kit.tokens_json = body.tokens_json
    if body.logo_url is not None:
        kit.logo_url = body.logo_url
    if body.is_default is not None:
        if body.is_default:
            others = (
                await db.execute(
                    select(NebulaBrandKit).where(
                        NebulaBrandKit.id != kit.id,
                        NebulaBrandKit.organization_id == kit.organization_id
                        if kit.organization_id
                        else NebulaBrandKit.organization_id.is_(None),
                    )
                )
            ).scalars().all()
            for o in others:
                o.is_default = False
        kit.is_default = body.is_default
    await db.flush()
    await db.commit()
    return await resolve_brand_kit_out(kit, ctx)


@router.post("/brand-kits/{kit_id}/logo", response_model=NebulaBrandKitOut)
async def upload_brand_kit_logo(
    kit_id: uuid.UUID,
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    ctx = await resolve_nebula_actor(db, current_user)
    kit = await db.get(NebulaBrandKit, kit_id)
    if not kit:
        raise HTTPException(status_code=404, detail="Brand kit not found")
    if not can_manage_brand_resource(ctx, kit.organization_id):
        raise HTTPException(status_code=403, detail="Forbidden")
    data = await file.read()
    if len(data) > MAX_ASSET_BYTES:
        raise HTTPException(status_code=413, detail="File too large (max 20 MB)")
    ext = (file.filename or "logo.png").rsplit(".", 1)[-1].lower()[:10]
    path = f"brand-kits/{kit.id}/{uuid.uuid4().hex}.{ext}"
    await storage.upload_to_path(NEBULA_ASSET_BUCKET, path, data, file.content_type or "image/png")
    kit.logo_bucket = NEBULA_ASSET_BUCKET
    kit.logo_path = path
    await db.flush()
    await db.commit()
    return await resolve_brand_kit_out(kit, ctx)


@router.delete("/brand-kits/{kit_id}", status_code=204)
async def delete_brand_kit(
    kit_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    ctx = await resolve_nebula_actor(db, current_user)
    kit = await db.get(NebulaBrandKit, kit_id)
    if not kit:
        raise HTTPException(status_code=404, detail="Brand kit not found")
    if not can_manage_brand_resource(ctx, kit.organization_id):
        raise HTTPException(status_code=403, detail="Forbidden")
    if isinstance(kit.tokens_json, dict) and kit.tokens_json.get("builtin_sp"):
        raise HTTPException(status_code=400, detail="Built-in SpacePoint logos cannot be deleted")
    await db.delete(kit)
    await db.flush()
    await db.commit()


# ── Slide Themes (SpacePoint global + Organization-scoped) ───────────────────

@router.get("/themes", response_model=list[NebulaThemeOut])
async def list_themes(
    organization_id: uuid.UUID | None = Query(None),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    ctx = await resolve_nebula_actor(db, current_user)
    stmt = select(NebulaTheme).order_by(NebulaTheme.is_default.desc(), NebulaTheme.name.asc())
    if ctx.is_ops_admin:
        if organization_id is not None:
            stmt = stmt.where(or_(NebulaTheme.organization_id == organization_id, NebulaTheme.organization_id.is_(None)))
        elif ctx.org is not None:
            stmt = stmt.where(or_(NebulaTheme.organization_id == ctx.org.id, NebulaTheme.organization_id.is_(None)))
        else:
            stmt = stmt.where(NebulaTheme.organization_id.is_(None))
    elif ctx.org is not None:
        stmt = stmt.where(or_(NebulaTheme.organization_id == ctx.org.id, NebulaTheme.organization_id.is_(None)))
    else:
        stmt = stmt.where(NebulaTheme.organization_id.is_(None))
    rows = list((await db.execute(stmt)).scalars().all())
    return [await resolve_theme_out(t, ctx) for t in rows]


@router.post("/themes", response_model=NebulaThemeOut, status_code=201)
async def create_theme(
    body: NebulaThemeIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    ctx = await resolve_nebula_actor(db, current_user)
    target_org = _target_org_for_create(ctx, body.organization_id)
    if ctx.is_ops_admin and target_org is None and ctx.org is not None:
        target_org = ctx.org.id
    if not can_manage_brand_resource(ctx, target_org):
        raise HTTPException(status_code=403, detail="You do not have permission to create slide themes here.")
    if body.is_default:
        others = (
            await db.execute(
                select(NebulaTheme).where(
                    NebulaTheme.organization_id == target_org if target_org else NebulaTheme.organization_id.is_(None)
                )
            )
        ).scalars().all()
        for o in others:
            o.is_default = False
    theme = NebulaTheme(
        organization_id=target_org,
        name=body.name.strip(),
        category=(body.category or "Custom").strip()[:48],
        tokens_json=body.tokens_json or {},
        bg_image_url=body.bg_image_url,
        is_default=body.is_default,
        created_by=current_user.id,
    )
    db.add(theme)
    await db.flush()
    await db.commit()
    return await resolve_theme_out(theme, ctx)


@router.patch("/themes/{theme_id}", response_model=NebulaThemeOut)
async def update_theme(
    theme_id: uuid.UUID,
    body: NebulaThemeUpdateIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    ctx = await resolve_nebula_actor(db, current_user)
    theme = await db.get(NebulaTheme, theme_id)
    if not theme:
        raise HTTPException(status_code=404, detail="Theme not found")
    if not can_manage_brand_resource(ctx, theme.organization_id):
        raise HTTPException(status_code=403, detail="Forbidden")
    if body.name is not None:
        theme.name = body.name.strip()
    if body.category is not None:
        theme.category = body.category.strip()[:48]
    if body.tokens_json is not None:
        theme.tokens_json = body.tokens_json
    if body.bg_image_url is not None:
        theme.bg_image_url = body.bg_image_url
    if body.is_default is not None:
        if body.is_default:
            others = (
                await db.execute(
                    select(NebulaTheme).where(
                        NebulaTheme.id != theme.id,
                        NebulaTheme.organization_id == theme.organization_id
                        if theme.organization_id
                        else NebulaTheme.organization_id.is_(None),
                    )
                )
            ).scalars().all()
            for o in others:
                o.is_default = False
        theme.is_default = body.is_default
    await db.flush()
    await db.commit()
    return await resolve_theme_out(theme, ctx)


@router.post("/themes/{theme_id}/background", response_model=NebulaThemeOut)
async def upload_theme_background(
    theme_id: uuid.UUID,
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    ctx = await resolve_nebula_actor(db, current_user)
    theme = await db.get(NebulaTheme, theme_id)
    if not theme:
        raise HTTPException(status_code=404, detail="Theme not found")
    if not can_manage_brand_resource(ctx, theme.organization_id):
        raise HTTPException(status_code=403, detail="Forbidden")
    raw_ctype = (file.content_type or "").split(";", 1)[0].strip().lower()
    if raw_ctype not in ("image/png", "image/jpeg", "image/jpg", "image/webp"):
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail="Unsupported background image type. Allowed: PNG, JPG, or WebP.",
        )
    ctype = "image/jpeg" if raw_ctype == "image/jpg" else raw_ctype
    data = await file.read()
    if len(data) > MAX_ASSET_BYTES:
        raise HTTPException(status_code=413, detail="File too large (max 20 MB)")
    ext = "jpg" if ctype == "image/jpeg" else ("webp" if ctype == "image/webp" else "png")
    path = f"themes/{theme.id}/{uuid.uuid4().hex}.{ext}"
    await storage.upload_to_path(NEBULA_ASSET_BUCKET, path, data, ctype)
    theme.bg_image_bucket = NEBULA_ASSET_BUCKET
    theme.bg_image_path = path
    await db.flush()
    await db.commit()
    return await resolve_theme_out(theme, ctx)


@router.delete("/themes/{theme_id}/background", response_model=NebulaThemeOut)
async def clear_theme_background(
    theme_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    ctx = await resolve_nebula_actor(db, current_user)
    theme = await db.get(NebulaTheme, theme_id)
    if not theme:
        raise HTTPException(status_code=404, detail="Theme not found")
    if not can_manage_brand_resource(ctx, theme.organization_id):
        raise HTTPException(status_code=403, detail="Forbidden")
    if theme.bg_image_bucket and theme.bg_image_path:
        try:
            await storage.delete_file(theme.bg_image_bucket, theme.bg_image_path)
        except Exception:
            pass
    theme.bg_image_bucket = None
    theme.bg_image_path = None
    theme.bg_image_url = None
    await db.flush()
    await db.commit()
    return await resolve_theme_out(theme, ctx)


@router.delete("/themes/{theme_id}", status_code=204)
async def delete_theme(
    theme_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    ctx = await resolve_nebula_actor(db, current_user)
    theme = await db.get(NebulaTheme, theme_id)
    if not theme:
        raise HTTPException(status_code=404, detail="Theme not found")
    if not can_manage_brand_resource(ctx, theme.organization_id):
        raise HTTPException(status_code=403, detail="Forbidden")
    if theme.bg_image_bucket and theme.bg_image_path:
        try:
            await storage.delete_file(theme.bg_image_bucket, theme.bg_image_path)
        except Exception:
            pass
    await db.delete(theme)
    await db.flush()
    await db.commit()


# ── Custom Icons (SpacePoint global + Organization-scoped) ───────────────────

MAX_ICON_BYTES = 5 * 1024 * 1024  # 5 MB


@router.get("/icons", response_model=list[NebulaIconOut])
async def list_icons(
    organization_id: uuid.UUID | None = Query(None),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    ctx = await resolve_nebula_actor(db, current_user)
    stmt = select(NebulaIcon).order_by(NebulaIcon.category.asc(), NebulaIcon.name.asc())
    if ctx.is_ops_admin:
        if organization_id is not None:
            stmt = stmt.where(or_(NebulaIcon.organization_id == organization_id, NebulaIcon.organization_id.is_(None)))
        elif ctx.org is not None:
            stmt = stmt.where(or_(NebulaIcon.organization_id == ctx.org.id, NebulaIcon.organization_id.is_(None)))
        else:
            stmt = stmt.where(NebulaIcon.organization_id.is_(None))
    elif ctx.org is not None:
        stmt = stmt.where(or_(NebulaIcon.organization_id == ctx.org.id, NebulaIcon.organization_id.is_(None)))
    else:
        stmt = stmt.where(NebulaIcon.organization_id.is_(None))
    rows = list((await db.execute(stmt)).scalars().all())
    return [await resolve_icon_out(ic, ctx) for ic in rows]


@router.post("/icons", response_model=NebulaIconOut, status_code=201)
async def upload_icon(
    file: UploadFile = File(...),
    name: str = Form(...),
    category: str = Form("Custom"),
    tags: str = Form(""),
    colorable: bool = Form(True),
    organization_id: uuid.UUID | None = Form(None),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    ctx = await resolve_nebula_actor(db, current_user)
    target_org = _target_org_for_create(ctx, organization_id)
    if ctx.is_ops_admin and target_org is None and ctx.org is not None:
        target_org = ctx.org.id
    if not can_manage_brand_resource(ctx, target_org):
        raise HTTPException(status_code=403, detail="You do not have permission to upload icons here.")

    safe_name = (file.filename or "icon").strip()
    ext = ("." + safe_name.rsplit(".", 1)[-1].lower()) if "." in safe_name else ""
    raw_ctype = (file.content_type or "").split(";", 1)[0].strip().lower()
    is_svg = raw_ctype == "image/svg+xml" or (ext == ".svg" and raw_ctype in ("", "application/octet-stream", "text/xml", "application/xml"))
    is_png = raw_ctype == "image/png" or (ext == ".png" and raw_ctype in ("", "application/octet-stream"))
    if not is_svg and not is_png:
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail="Unsupported icon file type. Only SVG and PNG are allowed.",
        )

    data = await file.read()
    if len(data) > MAX_ICON_BYTES:
        raise HTTPException(status_code=413, detail="Icon file too large (max 5 MB)")

    tag_list = [t.strip()[:32] for t in (tags or "").split(",") if t.strip()][:20]
    clean_name = name.strip()[:120] or safe_name.rsplit(".", 1)[0][:120] or "Icon"
    clean_cat = (category or "Custom").strip()[:48] or "Custom"

    if is_svg:
        try:
            decoded = data.decode("utf-8")
        except UnicodeDecodeError as exc:
            raise HTTPException(status_code=422, detail="SVG file must be valid UTF-8 text.") from exc
        sanitized = sanitize_svg(decoded)
        icon = NebulaIcon(
            organization_id=target_org,
            name=clean_name,
            category=clean_cat,
            tags=tag_list,
            mime_type="image/svg+xml",
            svg_content=sanitized,
            colorable=bool(colorable),
            created_by=current_user.id,
        )
    else:
        prefix = str(target_org) if target_org else "spacepoint"
        path = f"icons/{prefix}/{uuid.uuid4().hex}.png"
        await storage.upload_to_path(NEBULA_ASSET_BUCKET, path, data, "image/png")
        icon = NebulaIcon(
            organization_id=target_org,
            name=clean_name,
            category=clean_cat,
            tags=tag_list,
            mime_type="image/png",
            file_bucket=NEBULA_ASSET_BUCKET,
            file_path=path,
            colorable=False,
            created_by=current_user.id,
        )
    db.add(icon)
    await db.flush()
    await db.commit()
    return await resolve_icon_out(icon, ctx)


@router.patch("/icons/{icon_id}", response_model=NebulaIconOut)
async def update_icon(
    icon_id: uuid.UUID,
    body: NebulaIconUpdateIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    ctx = await resolve_nebula_actor(db, current_user)
    icon = await db.get(NebulaIcon, icon_id)
    if not icon:
        raise HTTPException(status_code=404, detail="Icon not found")
    if not can_manage_brand_resource(ctx, icon.organization_id):
        raise HTTPException(status_code=403, detail="Forbidden")
    if body.name is not None:
        icon.name = body.name.strip()[:120]
    if body.category is not None:
        icon.category = body.category.strip()[:48]
    if body.tags is not None:
        icon.tags = [t.strip()[:32] for t in body.tags if t.strip()][:20]
    if body.colorable is not None and icon.mime_type == "image/svg+xml":
        icon.colorable = bool(body.colorable)
    await db.flush()
    await db.commit()
    return await resolve_icon_out(icon, ctx)


@router.delete("/icons/{icon_id}", status_code=204)
async def delete_icon(
    icon_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    ctx = await resolve_nebula_actor(db, current_user)
    icon = await db.get(NebulaIcon, icon_id)
    if not icon:
        raise HTTPException(status_code=404, detail="Icon not found")
    if not can_manage_brand_resource(ctx, icon.organization_id):
        raise HTTPException(status_code=403, detail="Forbidden")
    if icon.file_bucket and icon.file_path:
        try:
            await storage.delete_file(icon.file_bucket, icon.file_path)
        except Exception:
            pass
    await db.delete(icon)
    await db.flush()
    await db.commit()


# ── Assets ───────────────────────────────────────────────────────────────────

@router.get("/assets", response_model=list[NebulaAssetOut])
async def list_assets(
    deck_id: uuid.UUID | None = Query(None),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    ctx = await resolve_nebula_actor(db, current_user)
    stmt = select(NebulaAsset).order_by(NebulaAsset.created_at.desc()).limit(100)
    if ctx.is_ops_admin:
        if deck_id:
            stmt = stmt.where(NebulaAsset.deck_id == deck_id)
    elif ctx.org is not None:
        stmt = stmt.where(NebulaAsset.organization_id == ctx.org.id)
        if deck_id:
            stmt = stmt.where(NebulaAsset.deck_id == deck_id)
    else:
        stmt = stmt.where(NebulaAsset.organization_id.is_(None))
        if deck_id:
            stmt = stmt.where(NebulaAsset.deck_id == deck_id)
    rows = list((await db.execute(stmt)).scalars().all())
    out = []
    for a in rows:
        out.append({
            "id": a.id,
            "organization_id": a.organization_id,
            "deck_id": a.deck_id,
            "filename": a.filename,
            "mime_type": a.mime_type,
            "size_bytes": a.size_bytes,
            "width": a.width,
            "height": a.height,
            "url": await storage.resolve_url(a.bucket, a.file_path),
            "created_at": a.created_at,
        })
    return out


@router.post("/assets", response_model=NebulaAssetOut, status_code=201)
async def upload_asset(
    file: UploadFile = File(...),
    deck_id: uuid.UUID | None = Form(None),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    ctx = await resolve_nebula_actor(db, current_user)
    org_id = ctx.org.id if (ctx.org and not ctx.is_ops_admin) else None
    if deck_id is not None:
        deck = await _get_deck_or_404(db, deck_id)
        if not await can_edit_deck(db, deck, ctx):
            raise HTTPException(status_code=403, detail="You cannot upload assets to this presentation.")
        org_id = deck.organization_id
    safe_name = (file.filename or "asset").replace("/", "_").replace("\\", "_")[:200]
    ext = ("." + safe_name.rsplit(".", 1)[-1].lower()) if "." in safe_name else ""
    raw_ctype = (file.content_type or "").split(";", 1)[0].strip().lower()
    if raw_ctype in ALLOWED_ASSET_MIME_TYPES:
        ctype = "image/jpeg" if raw_ctype == "image/jpg" else raw_ctype
    elif raw_ctype in ("", "application/octet-stream") and ext in _ASSET_EXT_TO_MIME:
        ctype = _ASSET_EXT_TO_MIME[ext]
    else:
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail="Unsupported file type. Allowed: PNG, JPG, WebP, GIF, MP4, WebM, MOV, or PDF.",
        )

    data = await file.read()
    max_bytes = MAX_VIDEO_ASSET_BYTES if ctype.startswith("video/") else MAX_ASSET_BYTES
    if len(data) > max_bytes:
        limit_mb = max_bytes // (1024 * 1024)
        raise HTTPException(status_code=413, detail=f"File too large (max {limit_mb} MB)")
    prefix = str(org_id) if org_id else "spacepoint"
    path = f"{prefix}/{uuid.uuid4().hex}_{safe_name}"
    await storage.upload_to_path(NEBULA_ASSET_BUCKET, path, data, ctype)
    asset = NebulaAsset(
        organization_id=org_id,
        deck_id=deck_id,
        filename=safe_name,
        bucket=NEBULA_ASSET_BUCKET,
        file_path=path,
        mime_type=ctype,
        size_bytes=len(data),
        uploaded_by=current_user.id,
    )
    db.add(asset)
    await db.flush()
    await db.commit()
    return {
        "id": asset.id,
        "organization_id": asset.organization_id,
        "deck_id": asset.deck_id,
        "filename": asset.filename,
        "mime_type": asset.mime_type,
        "size_bytes": asset.size_bytes,
        "width": asset.width,
        "height": asset.height,
        "url": await storage.resolve_url(asset.bucket, asset.file_path),
        "created_at": asset.created_at,
    }


# ── Decks (paged BEFORE /{deck_id}) ──────────────────────────────────────────

@router.get("/decks/paged", response_model=PaginatedResponse[NebulaDeckSummaryOut])
async def list_decks_paged(
    page: int = Query(1, ge=1),
    page_size: int = Query(DEFAULT_PAGE_SIZE, ge=1, le=100),
    q: str | None = Query(None),
    folder_id: uuid.UUID | None = Query(None),
    deck_status: str | None = Query(None, alias="status"),
    scope: str = Query("all"),  # all | mine | assigned | templates
    organization_id: uuid.UUID | None = Query(None),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    ctx = await resolve_nebula_actor(db, current_user)
    safe_page, safe_size, offset = clamp_pagination(page, page_size)

    filters = []
    if ctx.is_ops_admin:
        if organization_id is not None:
            filters.append(NebulaDeck.organization_id == organization_id)
    elif ctx.org is not None:
        s_ids, c_ids, p_ids = await user_assigned_scopes(db, ctx.user.id)
        att_conds = []
        if s_ids:
            att_conds.append(NebulaDeckAttachment.session_id.in_(s_ids))
        if c_ids:
            att_conds.append(NebulaDeckAttachment.cohort_id.in_(c_ids))
        if p_ids:
            att_conds.append(NebulaDeckAttachment.program_id.in_(p_ids))
        assigned_subq = select(NebulaDeckAttachment.deck_id).where(or_(*att_conds)) if att_conds else None

        org_deck_scope = (getattr(ctx.org, "deck_scope", None) or "own").strip().lower()
        global_allowed = [and_(NebulaDeck.organization_id.is_(None), NebulaDeck.is_template.is_(True))]
        if org_deck_scope == "all":
            global_allowed.append(NebulaDeck.organization_id.is_(None))
        elif org_deck_scope == "selected":
            allowed_uuids = []
            for raw in (getattr(ctx.org, "allowed_deck_ids", None) or []):
                try:
                    allowed_uuids.append(uuid.UUID(str(raw)))
                except (ValueError, TypeError):
                    continue
            if allowed_uuids:
                global_allowed.append(and_(NebulaDeck.organization_id.is_(None), NebulaDeck.id.in_(allowed_uuids)))

        own_org_cond = (
            NebulaDeck.organization_id == ctx.org.id
            if ctx.is_org_owner_or_coordinator
            else and_(
                NebulaDeck.organization_id == ctx.org.id,
                or_(
                    NebulaDeck.created_by == ctx.user.id,
                    NebulaDeck.team_access == "org_members",
                    *([NebulaDeck.id.in_(assigned_subq)] if assigned_subq is not None else []),
                ),
            )
        )
        vis = [own_org_cond, *global_allowed]
        if assigned_subq is not None:
            vis.append(NebulaDeck.id.in_(assigned_subq))
        filters.append(or_(*vis))
    else:
        # SpacePoint internal instructor
        s_ids, c_ids, p_ids = await user_assigned_scopes(db, ctx.user.id)
        att_conds = []
        if s_ids:
            att_conds.append(NebulaDeckAttachment.session_id.in_(s_ids))
        if c_ids:
            att_conds.append(NebulaDeckAttachment.cohort_id.in_(c_ids))
        if p_ids:
            att_conds.append(NebulaDeckAttachment.program_id.in_(p_ids))
        assigned_subq = select(NebulaDeckAttachment.deck_id).where(or_(*att_conds)) if att_conds else None
        vis = [
            NebulaDeck.created_by == ctx.user.id,
            and_(NebulaDeck.organization_id.is_(None), NebulaDeck.is_template.is_(True)),
            and_(NebulaDeck.organization_id.is_(None), NebulaDeck.team_access == "org_members"),
        ]
        if assigned_subq is not None:
            vis.append(NebulaDeck.id.in_(assigned_subq))
        filters.append(NebulaDeck.organization_id.is_(None))
        filters.append(or_(*vis))

    if scope == "templates":
        filters.append(NebulaDeck.is_template.is_(True))
    elif scope == "mine":
        filters.append(NebulaDeck.created_by == ctx.user.id)
        filters.append(NebulaDeck.is_template.is_(False))
    elif scope == "assigned":
        s_ids, c_ids, p_ids = await user_assigned_scopes(db, ctx.user.id)
        conds = []
        if s_ids:
            conds.append(NebulaDeckAttachment.session_id.in_(s_ids))
        if c_ids:
            conds.append(NebulaDeckAttachment.cohort_id.in_(c_ids))
        if p_ids:
            conds.append(NebulaDeckAttachment.program_id.in_(p_ids))
        if not conds:
            return build_page([], total=0, page=safe_page, page_size=safe_size)
        filters.append(NebulaDeck.id.in_(select(NebulaDeckAttachment.deck_id).where(or_(*conds))))
    else:
        filters.append(NebulaDeck.is_template.is_(False))

    if folder_id is not None:
        filters.append(NebulaDeck.folder_id == folder_id)
    if deck_status and deck_status != "all":
        filters.append(NebulaDeck.status == deck_status)
    if q and q.strip():
        pattern = f"%{q.strip()}%"
        filters.append(NebulaDeck.title.ilike(pattern))

    count_stmt = select(func.count(NebulaDeck.id)).where(*filters)
    total = int((await db.execute(count_stmt)).scalar() or 0)

    list_stmt = (
        select(NebulaDeck)
        .options(defer(NebulaDeck.slides_json))
        .where(*filters)
        .order_by(NebulaDeck.updated_at.desc())
        .offset(offset)
        .limit(safe_size)
    )
    rows = list((await db.execute(list_stmt)).scalars().all())
    items = await hydrate_deck_summaries(db, rows, ctx=ctx)
    return build_page(items, total=total, page=safe_page, page_size=safe_size)


@router.post("/decks", response_model=NebulaDeckDetailOut, status_code=201)
async def create_deck(
    body: NebulaDeckCreateIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    ctx = await resolve_nebula_actor(db, current_user)
    target_org = _target_org_for_create(ctx, body.organization_id)
    brand_kit_id = body.brand_kit_id
    if brand_kit_id is None:
        # Auto-apply default org/SpacePoint brand kit when present
        default_kit = (
            await db.execute(
                select(NebulaBrandKit).where(
                    NebulaBrandKit.is_default.is_(True),
                    NebulaBrandKit.organization_id == target_org
                    if target_org
                    else NebulaBrandKit.organization_id.is_(None),
                )
            )
        ).scalars().first()
        if default_kit:
            brand_kit_id = default_kit.id

    slides = [normalize_slide(s) for s in (body.slides_json or [])]
    if not slides:
        slides = [
            normalize_slide({
                "type": "canvas",
                "title": body.title.strip(),
                "notes": "",
                "els": [
                    {
                        "k": "text",
                        "text": body.title.strip(),
                        "x": 96,
                        "y": 180,
                        "w": 1100,
                        "h": 140,
                        "size": 76,
                        "b": True,
                        "color": "#FFFFFF",
                        "al": "l",
                    },
                ],
            })
        ]

    deck = NebulaDeck(
        organization_id=target_org,
        folder_id=body.folder_id,
        brand_kit_id=brand_kit_id,
        title=body.title.strip(),
        description=body.description,
        format=body.format,
        theme_key=body.theme_key,
        show_logo=body.show_logo,
        logo_pos=body.logo_pos,
        is_template=bool(body.is_template and (ctx.is_ops_admin or ctx.is_org_owner_or_coordinator)),
        template_category=body.template_category,
        slides_json=slides,
        slide_count=len(slides),
        created_by=current_user.id,
        updated_by=current_user.id,
    )
    db.add(deck)
    await db.flush()
    await db.commit()
    summary = (await hydrate_deck_summaries(db, [deck], ctx=ctx))[0]
    kit_out = None
    if deck.brand_kit_id:
        kit = await db.get(NebulaBrandKit, deck.brand_kit_id)
        if kit:
            kit_out = await resolve_brand_kit_out(kit)
    return {**summary, "slides_json": deck.slides_json, "brand_kit": kit_out, "comments_count": 0}


@router.post("/decks/import-json", response_model=NebulaDeckDetailOut, status_code=201)
async def import_deck_json(
    body: NebulaJsonImportIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    ctx = await resolve_nebula_actor(db, current_user)
    parsed_title, parsed_fmt, slides = parse_nebula_json_slides(body.payload)

    if body.deck_id is not None:
        deck = await _get_deck_or_404(db, body.deck_id)
        if not await can_edit_deck(db, deck, ctx):
            raise HTTPException(status_code=403, detail="You do not have edit access to this deck.")
        merged = list(deck.slides_json or []) + slides
        deck.slides_json = merged
        deck.slide_count = len(merged)
        deck.version += 1
        deck.updated_by = current_user.id
        await db.flush()
        await db.commit()
    else:
        target_org = _target_org_for_create(ctx, body.organization_id)
        deck = NebulaDeck(
            organization_id=target_org,
            folder_id=body.folder_id,
            brand_kit_id=body.brand_kit_id,
            title=(body.title or parsed_title or "Imported AI Deck").strip()[:255],
            format=parsed_fmt or "16:9",
            slides_json=slides,
            slide_count=len(slides),
            created_by=current_user.id,
            updated_by=current_user.id,
        )
        db.add(deck)
        await db.flush()
        await db.commit()

    summary = (await hydrate_deck_summaries(db, [deck], ctx=ctx))[0]
    kit_out = None
    if deck.brand_kit_id:
        kit = await db.get(NebulaBrandKit, deck.brand_kit_id)
        if kit:
            kit_out = await resolve_brand_kit_out(kit)
    return {**summary, "slides_json": deck.slides_json, "brand_kit": kit_out, "comments_count": 0}


@router.get("/decks/{deck_id}", response_model=NebulaDeckDetailOut)
async def get_deck(
    deck_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    ctx = await resolve_nebula_actor(db, current_user)
    deck = await _get_deck_or_404(db, deck_id)
    if not await can_read_deck(db, deck, ctx):
        raise HTTPException(status_code=403, detail="You do not have access to this presentation.")
    summary = (await hydrate_deck_summaries(db, [deck], ctx=ctx))[0]
    kit_out = None
    if deck.brand_kit_id:
        kit = await db.get(NebulaBrandKit, deck.brand_kit_id)
        if kit:
            kit_out = await resolve_brand_kit_out(kit)
    comments_count = int(
        (await db.execute(select(func.count(NebulaComment.id)).where(NebulaComment.deck_id == deck.id))).scalar() or 0
    )
    return {**summary, "slides_json": deck.slides_json or [], "brand_kit": kit_out, "comments_count": comments_count}


@router.patch("/decks/{deck_id}", response_model=NebulaDeckDetailOut)
async def update_deck(
    deck_id: uuid.UUID,
    body: NebulaDeckUpdateIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    ctx = await resolve_nebula_actor(db, current_user)
    deck = await _get_deck_or_404(db, deck_id)

    # Allow owner / org manager / ops to toggle is_locked directly
    only_lock_change = (
        body.is_locked is not None
        and body.model_dump(exclude_unset=True).keys() <= {"is_locked"}
    )
    if only_lock_change:
        if not can_delete_deck(deck, ctx) and not (ctx.org and deck.organization_id == ctx.org.id and ctx.is_org_owner_or_coordinator):
            raise HTTPException(status_code=403, detail="Only owners or managers can lock/unlock a presentation.")
        deck.is_locked = bool(body.is_locked)
        deck.updated_by = current_user.id
        await db.flush()
        await db.commit()
    else:
        if not await can_edit_deck(db, deck, ctx):
            raise HTTPException(
                status_code=403,
                detail="This presentation is fixed. Duplicate it to make your own editable version.",
            )
        if body.expected_version is not None and body.expected_version != deck.version:
            raise HTTPException(
                status_code=409,
                detail="This presentation was updated by someone else. Reload to get the latest version.",
            )
        if body.title is not None:
            deck.title = body.title.strip()
        if body.description is not None:
            deck.description = body.description
        if body.format is not None:
            deck.format = body.format
        if body.theme_key is not None:
            deck.theme_key = body.theme_key
        if body.folder_id is not None:
            deck.folder_id = body.folder_id
        if body.brand_kit_id is not None:
            deck.brand_kit_id = body.brand_kit_id
        if body.show_logo is not None:
            deck.show_logo = body.show_logo
        if body.logo_pos is not None:
            deck.logo_pos = body.logo_pos
        if body.status is not None:
            deck.status = body.status
        if body.reviewer_id is not None:
            deck.reviewer_id = body.reviewer_id
        if body.is_locked is not None:
            deck.is_locked = body.is_locked
        if body.is_template is not None and (ctx.is_ops_admin or ctx.is_org_owner_or_coordinator):
            deck.is_template = body.is_template
        if body.template_category is not None:
            deck.template_category = body.template_category
        if body.slides_json is not None:
            norm = [normalize_slide(s) for s in body.slides_json]
            deck.slides_json = norm
            deck.slide_count = len(norm)
        deck.version += 1
        deck.updated_by = current_user.id
        await db.flush()
        await db.commit()

    summary = (await hydrate_deck_summaries(db, [deck], ctx=ctx))[0]
    kit_out = None
    if deck.brand_kit_id:
        kit = await db.get(NebulaBrandKit, deck.brand_kit_id)
        if kit:
            kit_out = await resolve_brand_kit_out(kit)
    comments_count = int(
        (await db.execute(select(func.count(NebulaComment.id)).where(NebulaComment.deck_id == deck.id))).scalar() or 0
    )
    return {**summary, "slides_json": deck.slides_json or [], "brand_kit": kit_out, "comments_count": comments_count}


@router.delete("/decks/{deck_id}", status_code=204)
async def delete_deck(
    deck_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    ctx = await resolve_nebula_actor(db, current_user)
    deck = await _get_deck_or_404(db, deck_id)
    if not can_delete_deck(deck, ctx):
        raise HTTPException(status_code=403, detail="You do not have permission to delete this presentation.")
    await db.delete(deck)
    await db.flush()
    await db.commit()


@router.post("/decks/{deck_id}/duplicate", response_model=NebulaDeckDetailOut, status_code=201)
async def duplicate_deck(
    deck_id: uuid.UUID,
    body: NebulaDeckDuplicateIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    ctx = await resolve_nebula_actor(db, current_user)
    source = await _get_deck_or_404(db, deck_id)
    if not await can_read_deck(db, source, ctx):
        raise HTTPException(status_code=403, detail="You do not have access to this presentation.")

    target_org = _target_org_for_create(ctx, body.organization_id) if (ctx.is_ops_admin or ctx.org is not None) else None
    brand_kit_id = body.apply_brand_kit_id or source.brand_kit_id
    if body.apply_brand_kit_id:
        kit = await db.get(NebulaBrandKit, body.apply_brand_kit_id)
        if not kit:
            raise HTTPException(status_code=404, detail="Brand kit not found")
        if not ctx.is_ops_admin and kit.organization_id is not None and (not ctx.org or kit.organization_id != ctx.org.id):
            raise HTTPException(status_code=403, detail="Brand kit belongs to another organization")

    cloned_slides = [normalize_slide(dict(s)) for s in (source.slides_json or [])]
    copy = NebulaDeck(
        organization_id=target_org,
        source_deck_id=source.id,
        folder_id=body.folder_id,
        brand_kit_id=brand_kit_id,
        title=(body.title or f"{source.title} (Copy)").strip()[:255],
        description=source.description,
        format=source.format,
        theme_key=source.theme_key,
        show_logo=source.show_logo,
        logo_pos=source.logo_pos,
        status="draft",
        is_locked=False,
        is_template=False,
        slides_json=cloned_slides,
        slide_count=len(cloned_slides),
        created_by=current_user.id,
        updated_by=current_user.id,
    )
    db.add(copy)
    await db.flush()

    if body.attach_session_id is not None:
        allowed, _ = await can_manage_attachment_target(
            db, ctx, scope_type="session", program_id=None, cohort_id=None, session_id=body.attach_session_id,
        )
        if allowed:
            db.add(
                NebulaDeckAttachment(
                    deck_id=copy.id,
                    scope_type="session",
                    session_id=body.attach_session_id,
                    instructor_access="editable",
                    attached_by=current_user.id,
                )
            )
            await db.flush()

    await db.commit()
    summary = (await hydrate_deck_summaries(db, [copy], ctx=ctx))[0]
    kit_out = None
    if copy.brand_kit_id:
        kit = await db.get(NebulaBrandKit, copy.brand_kit_id)
        if kit:
            kit_out = await resolve_brand_kit_out(kit)
    return {**summary, "slides_json": copy.slides_json or [], "brand_kit": kit_out, "comments_count": 0}


@router.post("/decks/{deck_id}/share", response_model=NebulaDeckSummaryOut)
async def update_deck_share(
    deck_id: uuid.UUID,
    body: NebulaDeckShareIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    ctx = await resolve_nebula_actor(db, current_user)
    deck = await _get_deck_or_404(db, deck_id)
    if not await can_edit_deck(db, deck, ctx) and not can_delete_deck(deck, ctx):
        raise HTTPException(status_code=403, detail="You cannot change sharing settings for this presentation.")
    if body.team_access is not None:
        deck.team_access = body.team_access
    if body.student_access_enabled is not None:
        deck.student_access_enabled = body.student_access_enabled
    if body.public_share_enabled is not None:
        deck.public_share_enabled = body.public_share_enabled
        if body.public_share_enabled and not deck.public_share_token:
            deck.public_share_token = secrets.token_urlsafe(24)
    if body.rotate_public_token:
        deck.public_share_token = secrets.token_urlsafe(24)
    deck.updated_by = current_user.id
    await db.flush()
    await db.commit()
    return (await hydrate_deck_summaries(db, [deck], ctx=ctx))[0]


# ── Comments ─────────────────────────────────────────────────────────────────

@router.get("/decks/{deck_id}/comments", response_model=list[NebulaCommentOut])
async def list_comments(
    deck_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    ctx = await resolve_nebula_actor(db, current_user)
    deck = await _get_deck_or_404(db, deck_id)
    if not await can_read_deck(db, deck, ctx):
        raise HTTPException(status_code=403, detail="Forbidden")
    rows = list(
        (
            await db.execute(
                select(NebulaComment)
                .where(NebulaComment.deck_id == deck_id)
                .order_by(NebulaComment.created_at.asc())
            )
        ).scalars().all()
    )
    author_ids = {r.author_id for r in rows if r.author_id}
    names = {}
    if author_ids:
        names = {
            u.id: (u.full_name or u.email)
            for u in (await db.execute(select(User).where(User.id.in_(author_ids)))).scalars().all()
        }
    return [
        {
            "id": r.id,
            "deck_id": r.deck_id,
            "slide_id": r.slide_id,
            "author_id": r.author_id,
            "author_name": names.get(r.author_id) if r.author_id else None,
            "body": r.body,
            "is_resolved": bool(r.is_resolved),
            "created_at": r.created_at,
        }
        for r in rows
    ]


@router.post("/decks/{deck_id}/comments", response_model=NebulaCommentOut, status_code=201)
async def create_comment(
    deck_id: uuid.UUID,
    body: NebulaCommentIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    ctx = await resolve_nebula_actor(db, current_user)
    deck = await _get_deck_or_404(db, deck_id)
    if not await can_read_deck(db, deck, ctx):
        raise HTTPException(status_code=403, detail="Forbidden")
    comment = NebulaComment(
        deck_id=deck_id,
        slide_id=body.slide_id.strip(),
        author_id=current_user.id,
        body=body.body.strip(),
    )
    db.add(comment)
    await db.flush()
    await db.commit()
    return {
        "id": comment.id,
        "deck_id": comment.deck_id,
        "slide_id": comment.slide_id,
        "author_id": comment.author_id,
        "author_name": current_user.full_name or current_user.email,
        "body": comment.body,
        "is_resolved": bool(comment.is_resolved),
        "created_at": comment.created_at,
    }


@router.patch("/comments/{comment_id}", response_model=NebulaCommentOut)
async def update_comment(
    comment_id: uuid.UUID,
    body: NebulaCommentUpdateIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    ctx = await resolve_nebula_actor(db, current_user)
    comment = await db.get(NebulaComment, comment_id)
    if not comment:
        raise HTTPException(status_code=404, detail="Comment not found")
    deck = await _get_deck_or_404(db, comment.deck_id)
    if not await can_read_deck(db, deck, ctx):
        raise HTTPException(status_code=403, detail="Forbidden")
    comment.is_resolved = body.is_resolved
    comment.resolved_by = current_user.id if body.is_resolved else None
    await db.flush()
    await db.commit()
    author = await db.get(User, comment.author_id) if comment.author_id else None
    return {
        "id": comment.id,
        "deck_id": comment.deck_id,
        "slide_id": comment.slide_id,
        "author_id": comment.author_id,
        "author_name": (author.full_name or author.email) if author else None,
        "body": comment.body,
        "is_resolved": bool(comment.is_resolved),
        "created_at": comment.created_at,
    }


# ── Cohort & Session Attachments ─────────────────────────────────────────────

@router.get("/cohorts/{cohort_id}/presentations", response_model=list[NebulaAttachmentDetailOut])
async def list_cohort_presentations(
    cohort_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    ctx = await resolve_nebula_actor(db, current_user)
    cohort = await db.get(Cohort, cohort_id)
    if not cohort:
        raise HTTPException(status_code=404, detail="Cohort not found")
    allowed, _ = await can_manage_attachment_target(
        db, ctx, scope_type="cohort", program_id=None, cohort_id=cohort_id, session_id=None,
    )
    if not allowed:
        raise HTTPException(status_code=403, detail="Forbidden")

    sessions = list(
        (await db.execute(select(Session).where(Session.cohort_id == cohort_id))).scalars().all()
    )
    sess_ids = [s.id for s in sessions]
    sess_map = {s.id: s for s in sessions}

    conds = [NebulaDeckAttachment.cohort_id == cohort_id]
    if sess_ids:
        conds.append(NebulaDeckAttachment.session_id.in_(sess_ids))
    att_rows = list(
        (
            await db.execute(
                select(NebulaDeckAttachment)
                .where(or_(*conds))
                .order_by(NebulaDeckAttachment.scope_type.asc(), NebulaDeckAttachment.sort_order.asc())
            )
        ).scalars().all()
    )
    if not att_rows:
        return []
    decks = list(
        (
            await db.execute(
                select(NebulaDeck)
                .options(defer(NebulaDeck.slides_json))
                .where(NebulaDeck.id.in_({a.deck_id for a in att_rows}))
            )
        ).scalars().all()
    )
    summary_by_id = {x["id"]: x for x in await hydrate_deck_summaries(db, decks, ctx=ctx)}
    out = []
    for a in att_rows:
        dsum = summary_by_id.get(a.deck_id)
        if not dsum:
            continue
        if a.scope_type == "session" and a.session_id in sess_map:
            s = sess_map[a.session_id]
            dstr = s.meeting_date.isoformat() if s.meeting_date else ""
            label = f"{s.title or 'Session'} ({dstr})" if dstr else (s.title or "Session")
        else:
            label = f"{cohort.name} (All sessions)"
        out.append({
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
            "deck": dsum,
            "can_edit_deck": bool(dsum["can_edit"]),
            "can_manage_attachment": True,
        })
    return out


@router.get("/sessions/{session_id}/presentations", response_model=list[NebulaAttachmentDetailOut])
async def list_session_presentations(
    session_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    ctx = await resolve_nebula_actor(db, current_user)
    sess = await db.get(Session, session_id)
    if not sess:
        raise HTTPException(status_code=404, detail="Session not found")
    cohort = await db.get(Cohort, sess.cohort_id)
    if not cohort:
        raise HTTPException(status_code=404, detail="Cohort not found")

    can_manage_sess, _ = await can_manage_attachment_target(
        db, ctx, scope_type="session", program_id=None, cohort_id=None, session_id=session_id,
    )
    if not can_manage_sess:
        raise HTTPException(status_code=403, detail="Forbidden")

    att_rows = list(
        (
            await db.execute(
                select(NebulaDeckAttachment)
                .where(
                    or_(
                        NebulaDeckAttachment.session_id == session_id,
                        NebulaDeckAttachment.cohort_id == cohort.id,
                        NebulaDeckAttachment.program_id == cohort.program_id,
                    )
                )
                .order_by(NebulaDeckAttachment.sort_order.asc(), NebulaDeckAttachment.attached_at.asc())
            )
        ).scalars().all()
    )
    if not att_rows:
        return []
    decks = list(
        (
            await db.execute(
                select(NebulaDeck)
                .options(defer(NebulaDeck.slides_json))
                .where(NebulaDeck.id.in_({a.deck_id for a in att_rows}))
            )
        ).scalars().all()
    )
    summary_by_id = {x["id"]: x for x in await hydrate_deck_summaries(db, decks, ctx=ctx)}
    out = []
    for a in att_rows:
        dsum = summary_by_id.get(a.deck_id)
        if not dsum:
            continue
        if a.scope_type == "session":
            label = "This session"
            can_manage_att = True
        elif a.scope_type == "cohort":
            label = f"{cohort.name} (All sessions)"
            can_manage_att = ctx.is_ops_admin or ctx.is_org_owner_or_coordinator
        else:
            label = "Program default"
            can_manage_att = ctx.is_ops_admin or ctx.is_org_owner_or_coordinator
        out.append({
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
            "deck": dsum,
            "can_edit_deck": bool(dsum["can_edit"]),
            "can_manage_attachment": can_manage_att,
        })
    return out


@router.post("/attachments", response_model=NebulaAttachmentDetailOut, status_code=201)
async def create_attachment(
    body: NebulaDeckAttachmentIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    ctx = await resolve_nebula_actor(db, current_user)
    deck = await _get_deck_or_404(db, body.deck_id)
    if not await can_read_deck(db, deck, ctx):
        raise HTTPException(status_code=403, detail="You cannot access this presentation.")

    allowed, _ = await can_manage_attachment_target(
        db,
        ctx,
        scope_type=body.scope_type,
        program_id=body.program_id,
        cohort_id=body.cohort_id,
        session_id=body.session_id,
    )
    if not allowed:
        raise HTTPException(status_code=403, detail="You do not have permission to attach presentations here.")

    # Ensure clean single target matching scope_type
    p_id = body.program_id if body.scope_type == "program" else None
    c_id = body.cohort_id if body.scope_type == "cohort" else None
    s_id = body.session_id if body.scope_type == "session" else None
    if sum(1 for x in (p_id, c_id, s_id) if x is not None) != 1:
        raise HTTPException(status_code=422, detail="Provide the ID matching scope_type.")

    existing = (
        await db.execute(
            select(NebulaDeckAttachment).where(
                NebulaDeckAttachment.deck_id == body.deck_id,
                NebulaDeckAttachment.program_id == p_id if p_id else NebulaDeckAttachment.program_id.is_(None),
                NebulaDeckAttachment.cohort_id == c_id if c_id else NebulaDeckAttachment.cohort_id.is_(None),
                NebulaDeckAttachment.session_id == s_id if s_id else NebulaDeckAttachment.session_id.is_(None),
            )
        )
    ).scalars().first()
    if existing:
        existing.instructor_access = body.instructor_access
        existing.sort_order = body.sort_order
        att = existing
    else:
        att = NebulaDeckAttachment(
            deck_id=body.deck_id,
            scope_type=body.scope_type,
            program_id=p_id,
            cohort_id=c_id,
            session_id=s_id,
            instructor_access=body.instructor_access,
            sort_order=body.sort_order,
            attached_by=current_user.id,
        )
        db.add(att)
    await db.flush()
    await db.commit()
    dsum = (await hydrate_deck_summaries(db, [deck], ctx=ctx))[0]
    label = "This session" if att.scope_type == "session" else ("All sessions" if att.scope_type == "cohort" else "Program default")
    return {
        "id": att.id,
        "deck_id": att.deck_id,
        "scope_type": att.scope_type,
        "scope_label": label,
        "program_id": att.program_id,
        "cohort_id": att.cohort_id,
        "session_id": att.session_id,
        "instructor_access": att.instructor_access,
        "sort_order": att.sort_order,
        "attached_at": att.attached_at,
        "deck": dsum,
        "can_edit_deck": bool(dsum["can_edit"]),
        "can_manage_attachment": True,
    }


@router.patch("/attachments/{attachment_id}", response_model=NebulaAttachmentDetailOut)
async def update_attachment(
    attachment_id: uuid.UUID,
    body: NebulaDeckAttachmentUpdateIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    ctx = await resolve_nebula_actor(db, current_user)
    att = await db.get(NebulaDeckAttachment, attachment_id)
    if not att:
        raise HTTPException(status_code=404, detail="Attachment not found")
    allowed, _ = await can_manage_attachment_target(
        db, ctx, scope_type=att.scope_type, program_id=att.program_id, cohort_id=att.cohort_id, session_id=att.session_id,
    )
    if not allowed:
        raise HTTPException(status_code=403, detail="Forbidden")
    if body.instructor_access is not None:
        att.instructor_access = body.instructor_access
    if body.sort_order is not None:
        att.sort_order = body.sort_order
    await db.flush()
    await db.commit()
    deck = await _get_deck_or_404(db, att.deck_id)
    dsum = (await hydrate_deck_summaries(db, [deck], ctx=ctx))[0]
    label = "This session" if att.scope_type == "session" else ("All sessions" if att.scope_type == "cohort" else "Program default")
    return {
        "id": att.id,
        "deck_id": att.deck_id,
        "scope_type": att.scope_type,
        "scope_label": label,
        "program_id": att.program_id,
        "cohort_id": att.cohort_id,
        "session_id": att.session_id,
        "instructor_access": att.instructor_access,
        "sort_order": att.sort_order,
        "attached_at": att.attached_at,
        "deck": dsum,
        "can_edit_deck": bool(dsum["can_edit"]),
        "can_manage_attachment": True,
    }


@router.delete("/attachments/{attachment_id}", status_code=204)
async def delete_attachment(
    attachment_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    ctx = await resolve_nebula_actor(db, current_user)
    att = await db.get(NebulaDeckAttachment, attachment_id)
    if not att:
        raise HTTPException(status_code=404, detail="Attachment not found")
    allowed, _ = await can_manage_attachment_target(
        db, ctx, scope_type=att.scope_type, program_id=att.program_id, cohort_id=att.cohort_id, session_id=att.session_id,
    )
    if not allowed:
        raise HTTPException(status_code=403, detail="Forbidden")
    await db.delete(att)
    await db.flush()
    await db.commit()
