"""Idempotent database seed and reader for the Orbit curriculum (`orbit_tracks`,
`orbit_lessons`, `orbit_questions`). Reads from `backend/app/data/orbit_catalog.json`
(with fallback to the frontend catalog JSON during local development).
"""

from __future__ import annotations

import functools
import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.lms.orbit import OrbitLesson, OrbitQuestion, OrbitTrack

_CORE_RESERVED_KEYS = {"id", "kind", "prompt", "explain", "hint"}


def _txt(val: Any) -> str:
    if isinstance(val, dict):
        return str(val.get("en") or "").strip()
    return str(val or "").strip()


def _catalog_json_path() -> Path:
    here = Path(__file__).resolve()
    backend_copy = here.parents[2] / "data" / "orbit_catalog.json"
    if backend_copy.exists():
        return backend_copy
    frontend_copy = here.parents[4] / "frontend" / "src" / "pages" / "learn" / "orbit" / "orbitCatalog.json"
    if frontend_copy.exists():
        return frontend_copy
    raise FileNotFoundError("Orbit catalog seed JSON not found in backend/app/data or frontend.")


@functools.lru_cache(maxsize=1)
def load_seed_catalog() -> dict[str, Any]:
    with _catalog_json_path().open("r", encoding="utf-8") as f:
        return json.load(f)


async def seed_orbit_catalog(db: AsyncSession, *, force: bool = False) -> dict[str, int]:
    """Populate `orbit_tracks`, `orbit_lessons`, and `orbit_questions` when empty (or when force=True)."""
    existing_tracks = int((await db.scalar(select(func.count(OrbitTrack.id)))) or 0)
    existing_questions = int((await db.scalar(select(func.count(OrbitQuestion.id)))) or 0)
    if not force and existing_tracks > 0 and existing_questions > 0:
        return {"tracks": 0, "lessons": 0, "questions": 0}

    data = load_seed_catalog()
    now_utc = datetime.now(timezone.utc)

    # Map lesson_id -> unit metadata from catalog["units"]
    unit_by_lesson: dict[str, tuple[str, str, str, int]] = {}
    for u_idx, unit in enumerate(data.get("units", [])):
        u_id = str(unit.get("id") or f"unit-{u_idx + 1}")
        u_title = _txt(unit.get("title"))
        u_sub = _txt(unit.get("subtitle"))
        for lid in unit.get("lessonIds", []):
            unit_by_lesson[str(lid)] = (u_id, u_title, u_sub, u_idx)

    track_rows: list[dict[str, Any]] = []
    lesson_rows: list[dict[str, Any]] = []
    question_rows: list[dict[str, Any]] = []

    for t_idx, tr in enumerate(data.get("tracks", [])):
        track_id = str(tr["id"])
        track_rows.append({
            "id": track_id,
            "title": _txt(tr.get("title")),
            "description": _txt(tr.get("description")),
            "audience": str(tr.get("audience") or "all"),
            "fields": list(tr.get("fields") or []),
            "color": str(tr.get("color") or "#653f84"),
            "sort_order": t_idx,
            "is_active": True,
            "created_at": now_utc,
            "updated_at": now_utc,
        })
        for l_idx, lesson in enumerate(tr.get("lessons", [])):
            lesson_id = str(lesson["id"])
            u_info = unit_by_lesson.get(lesson_id)
            lesson_rows.append({
                "id": lesson_id,
                "track_id": track_id,
                "unit_id": u_info[0] if u_info else None,
                "unit_title": u_info[1] if u_info else None,
                "unit_subtitle": u_info[2] if u_info else None,
                "unit_sort_order": u_info[3] if u_info else 999,
                "title": _txt(lesson.get("title")),
                "level": str(lesson.get("level") or "explorer"),
                "minutes": int(lesson.get("minutes") or 3),
                "draw_count": int(lesson["drawCount"]) if lesson.get("drawCount") is not None else None,
                "cards": list(lesson.get("cards") or []),
                "sort_order": l_idx,
                "is_active": True,
                "created_at": now_utc,
                "updated_at": now_utc,
            })
            for q_idx, q in enumerate(lesson.get("questions", [])):
                kind = str(q.get("kind") or "mcq")
                payload = {k: v for k, v in q.items() if k not in _CORE_RESERVED_KEYS}
                question_rows.append({
                    "id": str(q["id"]),
                    "lesson_id": lesson_id,
                    "kind": kind,
                    "prompt": _txt(q.get("prompt")),
                    "explain": _txt(q.get("explain")),
                    "hint": _txt(q.get("hint")) or None,
                    "payload": payload,
                    "in_daily_pool": kind != "sim",
                    "sort_order": q_idx,
                    "is_active": True,
                    "created_at": now_utc,
                    "updated_at": now_utc,
                })

    for row in track_rows:
        stmt = pg_insert(OrbitTrack).values(**row).on_conflict_do_nothing(index_elements=["id"])
        await db.execute(stmt)
    for row in lesson_rows:
        stmt = pg_insert(OrbitLesson).values(**row).on_conflict_do_nothing(index_elements=["id"])
        await db.execute(stmt)
    for row in question_rows:
        stmt = pg_insert(OrbitQuestion).values(**row).on_conflict_do_nothing(index_elements=["id"])
        await db.execute(stmt)

    await db.flush()
    return {
        "tracks": len(track_rows),
        "lessons": len(lesson_rows),
        "questions": len(question_rows),
    }


async def ensure_orbit_catalog_seeded(db: AsyncSession) -> None:
    count = int((await db.scalar(select(func.count(OrbitTrack.id)))) or 0)
    if count == 0:
        await seed_orbit_catalog(db)


async def get_active_catalog_payload(db: AsyncSession) -> dict[str, Any]:
    """Return active tracks, units, lessons, and questions formatted identically for the Orbit client."""
    await ensure_orbit_catalog_seeded(db)

    tracks = (
        await db.execute(
            select(OrbitTrack)
            .where(OrbitTrack.is_active.is_(True))
            .order_by(OrbitTrack.sort_order.asc(), OrbitTrack.id.asc())
        )
    ).scalars().all()
    lessons = (
        await db.execute(
            select(OrbitLesson)
            .where(OrbitLesson.is_active.is_(True))
            .order_by(OrbitLesson.sort_order.asc(), OrbitLesson.id.asc())
        )
    ).scalars().all()
    questions = (
        await db.execute(
            select(OrbitQuestion)
            .where(OrbitQuestion.is_active.is_(True))
            .order_by(OrbitQuestion.sort_order.asc(), OrbitQuestion.id.asc())
        )
    ).scalars().all()

    q_by_lesson: dict[str, list[dict[str, Any]]] = {}
    for q in questions:
        raw_q: dict[str, Any] = {
            "id": q.id,
            "kind": q.kind,
            "prompt": {"en": q.prompt},
            "explain": {"en": q.explain or ""},
            "inDailyPool": bool(q.in_daily_pool),
        }
        if q.hint:
            raw_q["hint"] = {"en": q.hint}
        if isinstance(q.payload, dict):
            raw_q.update(q.payload)
        q_by_lesson.setdefault(q.lesson_id, []).append(raw_q)

    lessons_by_track: dict[str, list[dict[str, Any]]] = {}
    units_map: dict[str, dict[str, Any]] = {}
    for ls in lessons:
        lesson_dict: dict[str, Any] = {
            "id": ls.id,
            "trackId": ls.track_id,
            "title": {"en": ls.title},
            "level": ls.level,
            "minutes": int(ls.minutes or 3),
            "cards": list(ls.cards or []),
            "questions": q_by_lesson.get(ls.id, []),
        }
        if ls.draw_count is not None:
            lesson_dict["drawCount"] = int(ls.draw_count)
        lessons_by_track.setdefault(ls.track_id, []).append(lesson_dict)

        if ls.unit_id:
            u = units_map.setdefault(
                ls.unit_id,
                {
                    "id": ls.unit_id,
                    "title": {"en": ls.unit_title or ls.unit_id},
                    "subtitle": {"en": ls.unit_subtitle or ""},
                    "_sort": int(ls.unit_sort_order or 0),
                    "lessonIds": [],
                },
            )
            u["lessonIds"].append(ls.id)

    units_out = sorted(units_map.values(), key=lambda u: (u["_sort"], u["id"]))
    for u in units_out:
        u.pop("_sort", None)

    tracks_out = [
        {
            "id": tr.id,
            "audience": tr.audience,
            "fields": list(tr.fields or []),
            "title": {"en": tr.title},
            "description": {"en": tr.description or ""},
            "color": tr.color,
            "lessons": lessons_by_track.get(tr.id, []),
        }
        for tr in tracks
    ]

    # hotspotDiagrams metadata still loaded once from seed JSON (UI SVG component labels)
    seed_meta = load_seed_catalog()
    return {
        "units": units_out,
        "tracks": tracks_out,
        "hotspotDiagrams": seed_meta.get("hotspotDiagrams", {}),
    }
