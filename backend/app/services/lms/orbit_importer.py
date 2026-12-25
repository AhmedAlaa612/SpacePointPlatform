"""Excel (.xlsx) template generator and bulk question importer for Orbit."""

from __future__ import annotations

import io
import uuid
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.lms.orbit import OrbitLesson, OrbitQuestion, OrbitTrack
from app.services.lms.orbit_catalog_seed import ensure_orbit_catalog_seeded

TEMPLATE_HEADERS = [
    "Track ID",
    "Lesson ID",
    "Kind",
    "Prompt",
    "Option A",
    "Option B",
    "Option C",
    "Option D",
    "Correct Answer",
    "Tolerance",
    "Unit",
    "Min",
    "Max",
    "Step",
    "Hint",
    "Explanation",
    "In Daily Pool",
]

SUPPORTED_KINDS = {"mcq", "tf", "numeric", "slider", "order", "match"}


def generate_orbit_question_template_xlsx() -> bytes:
    """Build a styled two-sheet Excel workbook with examples and instructions."""
    import openpyxl
    from openpyxl.styles import Alignment, Font, PatternFill
    from openpyxl.utils import get_column_letter

    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Questions"

    header_fill = PatternFill("solid", fgColor="653f84")
    header_font = Font(bold=True, color="FFFFFF")

    for col_idx, header in enumerate(TEMPLATE_HEADERS, 1):
        cell = ws.cell(row=1, column=col_idx, value=header)
        cell.font = header_font
        cell.fill = header_fill
        cell.alignment = Alignment(horizontal="center", wrap_text=True)
        ws.column_dimensions[get_column_letter(col_idx)].width = 22 if col_idx in (4, 16) else 18

    examples = [
        [
            "uae-space", "uae-1", "mcq",
            "When did the UAE Hope Probe enter Mars orbit?",
            "February 2021", "July 2019", "December 2023", "March 2020",
            "A", "", "", "", "", "",
            "Think back to the 50th UAE anniversary year.",
            "Hope Probe arrived at Mars on 9 February 2021 after launching in July 2020.",
            "yes",
        ],
        [
            "uae-space", "uae-1", "tf",
            "True or False: KhalifaSat was built cleanly in the UAE by Emirati engineers.",
            "True", "False", "", "",
            "True", "", "", "", "", "",
            "",
            "KhalifaSat was developed cleanly by the MBRSC engineering team in Dubai.",
            "yes",
        ],
        [
            "orbital", "orb-1", "numeric",
            "Approximately what orbital speed (km/s) keeps a satellite in Low Earth Orbit around 400 km?",
            "", "", "", "",
            7.67, 0.3, "km/s", "", "", "",
            "Around 7.5 to 7.8 km/s.",
            "At 400 km altitude, circular speed v = sqrt(mu / r) is about 7.67 km/s.",
            "yes",
        ],
        [
            "orbital", "orb-1", "slider",
            "Set the ISS orbital altitude (km).",
            "", "", "", "",
            420, 40, "km", 200, 900, 10,
            "Between 380 and 450 km.",
            "The International Space Station flies around 400-420 km altitude.",
            "yes",
        ],
        [
            "assembly", "asm-1", "order",
            "Put these CubeSat assembly steps in the safe order (first to last).",
            "Put on ESD wrist strap", "Mount flight computer boards", "Connect solar harness", "Plug in live battery",
            "", "", "", "", "", "",
            "ESD first, battery last.",
            "Always protect boards with an ESD strap first and power the battery last.",
            "yes",
        ],
        [
            "orbital", "orb-1", "match",
            "Match each subsystem to its job (format Left -> Right in Option A..D).",
            "EPS -> Electrical power", "ADCS -> Pointing control", "OBC -> Flight computer", "TTC -> Radio link",
            "", "", "", "", "", "",
            "",
            "Each satellite bus subsystem owns power, attitude, compute, or communications.",
            "yes",
        ],
    ]
    for r_idx, row in enumerate(examples, start=2):
        for c_idx, val in enumerate(row, start=1):
            ws.cell(row=r_idx, column=c_idx, value=val)

    info = wb.create_sheet("Instructions")
    instructions = [
        ("Column", "Notes"),
        ("Track ID", "Optional sanity check matching the lesson's track ID (e.g. uae-space, orbital)."),
        ("Lesson ID", "Required. Exact Orbit Lesson ID (see the Question Bank lesson picker, e.g. uae-1)."),
        ("Kind", "Required. One of: mcq, tf, numeric, slider, order, match."),
        ("Prompt", "Required. Question text shown to the student."),
        ("Option A .. Option D", "Choices for mcq; first-to-last steps for order; 'Left -> Right' pairs for match."),
        ("Correct Answer", "For mcq: A/B/C/D (or 1..4). For tf: True/False. For numeric/slider: target number."),
        ("Tolerance", "Numeric/slider allowed +- tolerance (default 0.05)."),
        ("Unit / Min / Max / Step", "Numeric/slider display unit and range controls."),
        ("Hint / Explanation", "Shown cleanly as hint and post-check explanation."),
        ("In Daily Pool", "yes or no (defaults to yes). Controls whether Daily Mission can draw this question."),
    ]
    for r_idx, (k, v) in enumerate(instructions, start=1):
        c1 = info.cell(row=r_idx, column=1, value=k)
        c2 = info.cell(row=r_idx, column=2, value=v)
        if r_idx == 1:
            c1.font = header_font
            c2.font = header_font
            c1.fill = header_fill
            c2.fill = header_fill
    info.column_dimensions["A"].width = 24
    info.column_dimensions["B"].width = 88

    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def _parse_float(val: Any) -> float | None:
    if val is None or str(val).strip() == "":
        return None
    return float(str(val).strip().replace(",", "."))


def build_question_payload_from_kind(
    *,
    kind: str,
    options: list[str],
    correct_raw: str | None,
    tolerance: float | None,
    unit: str | None,
    min_val: float | None,
    max_val: float | None,
    step_val: float | None,
) -> tuple[dict[str, Any], str | None]:
    if kind == "mcq":
        # Preserve original column letter -> option text before dropping blanks
        letter_map = {"A": 0, "B": 1, "C": 2, "D": 3}
        indexed_opts = [(i, o) for i, o in enumerate(options) if o]
        if len(indexed_opts) < 2:
            return {}, "MCQ requires at least Option A and Option B"
        ans = (correct_raw or "").strip()
        orig_idx = letter_map.get(ans.upper())
        if orig_idx is None:
            if ans.isdigit() and 1 <= int(ans) <= 4:
                orig_idx = int(ans) - 1
        if orig_idx is None:
            return {}, "MCQ Correct Answer must be A, B, C, or D matching populated options"
        mapped_idx = next((new_i for new_i, (old_i, _txt) in enumerate(indexed_opts) if old_i == orig_idx), None)
        if mapped_idx is None:
            return {}, "MCQ Correct Answer points to a blank option"
        return {
            "options": [{"en": o} for _, o in indexed_opts],
            "correctIndex": mapped_idx,
        }, None

    if kind == "tf":
        ans = (correct_raw or "").strip().lower()
        if ans in ("true", "t", "yes", "1", "a"):
            c_idx = 0
        elif ans in ("false", "f", "no", "0", "b"):
            c_idx = 1
        else:
            return {}, "True/False Correct Answer must be True or False"
        return {
            "options": [{"en": "True"}, {"en": "False"}],
            "correctIndex": c_idx,
        }, None

    if kind == "numeric":
        try:
            ans_num = _parse_float(correct_raw)
        except ValueError:
            ans_num = None
        if ans_num is None:
            return {}, "Numeric Correct Answer must be a number"
        if tolerance is not None and tolerance < 0:
            return {}, "Tolerance must be >= 0"
        payload: dict[str, Any] = {
            "answer": ans_num,
            "absTol": tolerance if tolerance is not None else max(0.05, abs(ans_num) * 0.03),
        }
        if unit:
            payload["unit"] = {"en": unit}
        return payload, None

    if kind == "slider":
        try:
            ans_num = _parse_float(correct_raw)
        except ValueError:
            ans_num = None
        if ans_num is None or min_val is None or max_val is None or max_val <= min_val:
            return {}, "Slider requires numeric Correct Answer, Min, and Max (Max > Min)"
        if ans_num < min_val or ans_num > max_val:
            return {}, "Slider Correct Answer must be between Min and Max"
        if tolerance is not None and tolerance < 0:
            return {}, "Tolerance must be >= 0"
        payload = {
            "answer": ans_num,
            "absTol": tolerance if tolerance is not None else max(1.0, (max_val - min_val) * 0.05),
            "min": min_val,
            "max": max_val,
            "step": step_val if step_val and step_val > 0 else 1,
        }
        if unit:
            payload["unit"] = {"en": unit}
        return payload, None

    if kind == "order":
        items = [o for o in options if o]
        if len(items) < 2:
            return {}, "Order requires at least 2 items in Option A..D (listed first to last)"
        return {"items": [{"en": it} for it in items]}, None

    if kind == "match":
        pairs: list[list[dict[str, str]]] = []
        for raw_item in options:
            if not raw_item:
                continue
            if "->" in raw_item:
                left, right = raw_item.split("->", 1)
            elif "=" in raw_item:
                left, right = raw_item.split("=", 1)
            else:
                return {}, "Match rows must use 'Left -> Right' format in Option A..D"
            if not left.strip() or not right.strip():
                return {}, "Match pairs cannot have empty left or right text"
            pairs.append([{"en": left.strip()}, {"en": right.strip()}])
        if len(pairs) < 2:
            return {}, "Match requires at least 2 pairs in Option A..D"
        return {"pairs": pairs}, None

    return {}, f"Unsupported kind '{kind}'"


async def import_orbit_questions_xlsx(
    db: AsyncSession,
    file_bytes: bytes,
    *,
    dry_run: bool = False,
) -> dict[str, Any]:
    """Parse an uploaded `.xlsx` file, validate against DB lessons, and optionally insert."""
    import openpyxl

    await ensure_orbit_catalog_seeded(db)

    errors: list[str] = []
    preview_rows: list[dict[str, Any]] = []

    try:
        wb = openpyxl.load_workbook(io.BytesIO(file_bytes), read_only=True, data_only=True)
    except Exception as exc:
        return {"dry_run": dry_run, "created": 0, "skipped_duplicates": 0, "errors": [f"Cannot open Excel file: {exc}"], "preview_rows": []}

    try:
        ws = wb["Questions"] if "Questions" in wb.sheetnames else wb.active
        rows = list(ws.iter_rows(values_only=True))
    finally:
        wb.close()
    if not rows:
        return {"dry_run": dry_run, "created": 0, "skipped_duplicates": 0, "errors": ["The worksheet is empty."], "preview_rows": []}

    headers = [str(h).strip().lower() if h is not None else "" for h in rows[0]]

    def col_idx(name: str) -> int | None:
        try:
            return headers.index(name.lower())
        except ValueError:
            return None

    c_track = col_idx("Track ID")
    c_lesson = col_idx("Lesson ID")
    c_kind = col_idx("Kind")
    c_prompt = col_idx("Prompt")
    c_opt_a = col_idx("Option A")
    c_opt_b = col_idx("Option B")
    c_opt_c = col_idx("Option C")
    c_opt_d = col_idx("Option D")
    c_corr = col_idx("Correct Answer")
    c_tol = col_idx("Tolerance")
    c_unit = col_idx("Unit")
    c_min = col_idx("Min")
    c_max = col_idx("Max")
    c_step = col_idx("Step")
    c_hint = col_idx("Hint")
    c_exp = col_idx("Explanation")
    c_daily = col_idx("In Daily Pool")

    if c_lesson is None or c_kind is None or c_prompt is None:
        return {
            "dry_run": dry_run,
            "created": 0,
            "skipped_duplicates": 0,
            "errors": ["Missing required columns: Lesson ID, Kind, Prompt."],
            "preview_rows": [],
        }

    lessons = (await db.execute(select(OrbitLesson))).scalars().all()
    lesson_map = {ls.id: ls for ls in lessons}

    def get_str(row: tuple, idx: int | None) -> str | None:
        if idx is None or idx >= len(row) or row[idx] is None:
            return None
        s = str(row[idx]).strip()
        return s or None

    parsed: list[tuple[int, dict[str, Any]]] = []
    for row_num, row in enumerate(rows[1:], start=2):
        prompt = get_str(row, c_prompt)
        lesson_id = get_str(row, c_lesson)
        if not prompt and not lesson_id:
            continue
        if not lesson_id or lesson_id not in lesson_map:
            errors.append(f"Row {row_num}: Unknown Lesson ID '{lesson_id or ''}'")
            continue
        track_id = get_str(row, c_track)
        if track_id and lesson_map[lesson_id].track_id != track_id:
            errors.append(f"Row {row_num}: Track ID '{track_id}' does not match lesson '{lesson_id}' ({lesson_map[lesson_id].track_id})")
            continue
        kind = (get_str(row, c_kind) or "").lower()
        if kind not in SUPPORTED_KINDS:
            errors.append(f"Row {row_num}: Kind '{kind}' must be one of {', '.join(sorted(SUPPORTED_KINDS))}")
            continue
        if not prompt:
            errors.append(f"Row {row_num}: Prompt is required")
            continue

        opts = [
            get_str(row, c_opt_a) or "",
            get_str(row, c_opt_b) or "",
            get_str(row, c_opt_c) or "",
            get_str(row, c_opt_d) or "",
        ]
        try:
            tol = _parse_float(row[c_tol] if c_tol is not None and c_tol < len(row) else None)
            min_v = _parse_float(row[c_min] if c_min is not None and c_min < len(row) else None)
            max_v = _parse_float(row[c_max] if c_max is not None and c_max < len(row) else None)
            step_v = _parse_float(row[c_step] if c_step is not None and c_step < len(row) else None)
        except ValueError:
            errors.append(f"Row {row_num}: Tolerance, Min, Max, and Step must be numbers")
            continue

        payload, p_err = build_question_payload_from_kind(
            kind=kind,
            options=opts,
            correct_raw=get_str(row, c_corr),
            tolerance=tol,
            unit=get_str(row, c_unit),
            min_val=min_v,
            max_val=max_v,
            step_val=step_v,
        )
        if p_err:
            errors.append(f"Row {row_num}: {p_err}")
            continue

        daily_raw = (get_str(row, c_daily) or "yes").lower()
        in_daily_pool = daily_raw not in ("no", "false", "0", "n")

        parsed.append((
            row_num,
            {
                "lesson_id": lesson_id,
                "kind": kind,
                "prompt": prompt,
                "explain": get_str(row, c_exp) or "",
                "hint": get_str(row, c_hint),
                "payload": payload,
                "in_daily_pool": in_daily_pool,
            },
        ))

    lesson_ids = list({item["lesson_id"] for _, item in parsed})
    existing_prompts: set[tuple[str, str]] = set()
    max_sort_by_lesson: dict[str, int] = {}
    if lesson_ids:
        ex_rows = (
            await db.execute(
                select(OrbitQuestion.lesson_id, OrbitQuestion.prompt, OrbitQuestion.sort_order)
                .where(OrbitQuestion.lesson_id.in_(lesson_ids))
            )
        ).all()
        for r in ex_rows:
            existing_prompts.add((str(r.lesson_id), str(r.prompt).strip().lower()))
            max_sort_by_lesson[str(r.lesson_id)] = max(max_sort_by_lesson.get(str(r.lesson_id), 0), int(r.sort_order or 0))

    created = 0
    skipped = 0
    now_utc = datetime.now(timezone.utc)
    seen_in_file: set[tuple[str, str]] = set()

    for row_num, item in parsed:
        key = (item["lesson_id"], item["prompt"].strip().lower())
        is_dup = key in existing_prompts or key in seen_in_file
        preview_rows.append({
            "row_num": row_num,
            "lesson_id": item["lesson_id"],
            "kind": item["kind"],
            "prompt": item["prompt"],
            "in_daily_pool": item["in_daily_pool"],
            "status": "duplicate" if is_dup else "new",
        })
        if is_dup:
            skipped += 1
            continue
        seen_in_file.add(key)
        created += 1
        if not dry_run:
            next_sort = max_sort_by_lesson.get(item["lesson_id"], 0) + 1
            max_sort_by_lesson[item["lesson_id"]] = next_sort
            db.add(
                OrbitQuestion(
                    id=f"q-{uuid.uuid4().hex[:10]}",
                    lesson_id=item["lesson_id"],
                    kind=item["kind"],
                    prompt=item["prompt"],
                    explain=item["explain"],
                    hint=item["hint"],
                    payload=item["payload"],
                    in_daily_pool=item["in_daily_pool"],
                    sort_order=next_sort,
                    is_active=True,
                    created_at=now_utc,
                    updated_at=now_utc,
                )
            )

    if not dry_run and created > 0:
        await db.flush()

    return {
        "dry_run": dry_run,
        "created": created,
        "skipped_duplicates": skipped,
        "errors": errors,
        "preview_rows": preview_rows,
    }
