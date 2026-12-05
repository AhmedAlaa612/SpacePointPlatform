"""Seed or update the SpacePoint Website Program Estimator from a filled Excel workbook.

Usage:
    python scripts/seed_website_estimator.py --excel scripts/data/spacepoint_estimator_offerings_template.xlsx --dry-run
    python scripts/seed_website_estimator.py --excel path/to/filled_offerings.xlsx --deactivate-missing

Reads the green TO FILL sheets:
  - FILL_Audiences
  - FILL_Programs
  - FILL_Goals
  - FILL_Case_Studies

By default, rows present in the workbook are created or updated idempotently by slug.
Pass --deactivate-missing to set is_active=False on existing placeholder/legacy slugs
that are not listed in FILL_Programs / FILL_Audiences.
"""

from __future__ import annotations

import argparse
import asyncio
import sys
from pathlib import Path
from typing import Any

from openpyxl import load_workbook
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.core.config import settings  # noqa: E402
from app.models.website_case_study import WebsiteCaseStudy  # noqa: E402
from app.models.website_estimator import (  # noqa: E402
    WebsiteAudienceGroup,
    WebsiteEstimatorProgram,
)
from app.services.website_estimator import (  # noqa: E402
    DEFAULT_AUDIENCES,
    DEFAULT_CASE_STUDY_MAPPINGS,
    DEFAULT_PROGRAMS,
)

DEFAULT_EXCEL = Path(__file__).resolve().parent / "data" / "spacepoint_estimator_offerings_template.xlsx"

VALID_PRICING_MODES = {
    "ladder",
    "ladder_min_charge",
    "per_head",
    "fixed_cohort",
    "custom_quote",
    "party_graduated",
    "journey_terms",
}
VALID_KIT_RULES = {"standard", "journey_10_per_300", "none"}
VALID_INSTRUCTOR_RULES = {"standard", "tot", "none"}


def _clean_str(val: Any) -> str:
    if val is None:
        return ""
    return str(val).strip()


def _parse_bool(val: Any, default: bool = True) -> bool:
    if val is None or _clean_str(val) == "":
        return default
    if isinstance(val, bool):
        return val
    s = _clean_str(val).lower()
    if s in {"true", "1", "yes", "y"}:
        return True
    if s in {"false", "0", "no", "n"}:
        return False
    raise ValueError(f"Invalid boolean value: {val!r}")


def _parse_int(val: Any, field: str, default: int | None = None, required: bool = False) -> int | None:
    if val is None or _clean_str(val) == "":
        if required and default is None:
            raise ValueError(f"Missing required integer field '{field}'")
        return default
    if isinstance(val, bool):
        raise ValueError(f"Invalid integer for '{field}': {val!r}")
    if isinstance(val, (int, float)):
        return int(round(val))
    cleaned = _clean_str(val).replace(",", "").replace("AED", "").strip()
    return int(round(float(cleaned)))


def _parse_csv_slugs(val: Any) -> list[str]:
    raw = _clean_str(val)
    if not raw:
        return []
    return [part.strip().lower() for part in raw.split(",") if part.strip()]


def _read_sheet_rows(wb, sheet_name: str) -> list[tuple[int, dict[str, Any]]]:
    """Read rows from a table sheet where row 2 holds machine header keys and row 4+ holds data."""
    if sheet_name not in wb.sheetnames:
        raise ValueError(f"Workbook is missing required sheet '{sheet_name}'")
    ws = wb[sheet_name]
    headers = [_clean_str(ws.cell(row=2, column=c).value) for c in range(1, ws.max_column + 1)]
    rows: list[tuple[int, dict[str, Any]]] = []
    for r in range(4, ws.max_row + 1):
        vals = [ws.cell(row=r, column=c).value for c in range(1, len(headers) + 1)]
        if all(v is None or _clean_str(v) == "" for v in vals):
            continue
        row_dict = {headers[i]: vals[i] for i in range(len(headers)) if headers[i]}
        rows.append((r, row_dict))
    return rows


def load_estimator_workbook(
    excel_path: Path,
    *,
    program_sheet: str = "FILL_Programs",
    audience_sheet: str = "FILL_Audiences",
    goal_sheet: str = "FILL_Goals",
    case_study_sheet: str = "FILL_Case_Studies",
) -> dict[str, list[dict[str, Any]]]:
    """Parse and validate audiences, goals, programs, and case-study mappings from an .xlsx file."""
    wb = load_workbook(excel_path, data_only=True)

    # 1. Goals grouped by audience_slug
    goals_by_audience: dict[str, list[dict[str, Any]]] = {}
    seen_goal_ids: set[str] = set()
    for row_num, row in _read_sheet_rows(wb, goal_sheet):
        aud_slug = _clean_str(row.get("audience_slug")).lower()
        goal_id = _clean_str(row.get("goal_id")).lower()
        title = _clean_str(row.get("title"))
        desc = _clean_str(row.get("description"))
        prog_slug = _clean_str(row.get("default_program_slug")).lower()
        def_parts = _parse_int(row.get("default_participants"), "default_participants", default=30)

        if not aud_slug or not goal_id or not title or not prog_slug:
            raise ValueError(f"{goal_sheet} row {row_num}: audience_slug, goal_id, title, and default_program_slug are required")
        if goal_id in seen_goal_ids:
            raise ValueError(f"{goal_sheet} row {row_num}: duplicate goal_id '{goal_id}'")
        seen_goal_ids.add(goal_id)

        goals_by_audience.setdefault(aud_slug, []).append({
            "id": goal_id,
            "title": title,
            "description": desc,
            "default_program_slug": prog_slug,
            "default_participants": def_parts,
        })

    # 2. Audiences
    audiences: list[dict[str, Any]] = []
    seen_aud_slugs: set[str] = set()
    for row_num, row in _read_sheet_rows(wb, audience_sheet):
        slug = _clean_str(row.get("slug")).lower()
        title = _clean_str(row.get("title"))
        if not slug or not title:
            raise ValueError(f"{audience_sheet} row {row_num}: slug and title are required")
        if slug in seen_aud_slugs:
            raise ValueError(f"{audience_sheet} row {row_num}: duplicate audience slug '{slug}'")
        seen_aud_slugs.add(slug)

        audiences.append({
            "slug": slug,
            "title": title,
            "subtitle": _clean_str(row.get("subtitle")),
            "default_participants": _parse_int(row.get("default_participants"), "default_participants", default=30),
            "default_age_group": _clean_str(row.get("default_age_group")) or "Mixed",
            "goals": goals_by_audience.get(slug, []),
            "display_order": _parse_int(row.get("display_order"), "display_order", default=len(audiences) + 1),
            "is_active": _parse_bool(row.get("is_active"), default=True),
        })

    # 3. Programs
    programs: list[dict[str, Any]] = []
    seen_prog_slugs: set[str] = set()
    for row_num, row in _read_sheet_rows(wb, program_sheet):
        slug = _clean_str(row.get("slug")).lower()
        name = _clean_str(row.get("name"))
        if not slug or not name:
            raise ValueError(f"{program_sheet} row {row_num}: slug and name are required")
        if slug in seen_prog_slugs:
            raise ValueError(f"{program_sheet} row {row_num}: duplicate program slug '{slug}'")
        seen_prog_slugs.add(slug)

        pricing_mode = _clean_str(row.get("pricing_mode")).lower()
        if pricing_mode not in VALID_PRICING_MODES:
            raise ValueError(f"{program_sheet} row {row_num}: invalid pricing_mode '{pricing_mode}' (expected {sorted(VALID_PRICING_MODES)})")

        kit_rule = _clean_str(row.get("kit_rule")).lower() or "standard"
        if kit_rule not in VALID_KIT_RULES:
            raise ValueError(f"{program_sheet} row {row_num}: invalid kit_rule '{kit_rule}'")

        instructor_rule = _clean_str(row.get("instructor_rule")).lower() or "standard"
        if instructor_rule not in VALID_INSTRUCTOR_RULES:
            raise ValueError(f"{program_sheet} row {row_num}: invalid instructor_rule '{instructor_rule}'")

        cohort_prices = [
            _parse_int(row.get(f"cohort_{i}_aed"), f"cohort_{i}_aed")
            for i in range(1, 9)
        ]
        cohort_prices = [p for p in cohort_prices if p is not None]

        base_price = _parse_int(row.get("base_price_aed"), "base_price_aed", default=0)
        if pricing_mode in {"ladder", "ladder_min_charge"}:
            if not cohort_prices:
                if not base_price:
                    raise ValueError(f"{program_sheet} row {row_num}: ladder program '{slug}' needs cohort_1_aed..cohort_8_aed")
                cohort_prices = [base_price] * 8
            elif not base_price:
                base_price = cohort_prices[0]

        audience_slugs = _parse_csv_slugs(row.get("audience_slugs"))
        if seen_aud_slugs:
            unknown_auds = [a for a in audience_slugs if a not in seen_aud_slugs]
            if unknown_auds:
                raise ValueError(f"{program_sheet} row {row_num}: unknown audience_slugs {unknown_auds} (not in {audience_sheet})")

        programs.append({
            "slug": slug,
            "name": name,
            "tagline": _clean_str(row.get("tagline")),
            "duration": _clean_str(row.get("duration")),
            "basis": _clean_str(row.get("basis")) or ("Custom quote" if pricing_mode == "custom_quote" else "Per participant"),
            "pricing_mode": pricing_mode,
            "ladder_key": slug if pricing_mode in {"ladder", "ladder_min_charge"} else None,
            "cohort_prices": cohort_prices if pricing_mode in {"ladder", "ladder_min_charge"} else [],
            "base_price": base_price or 0,
            "min_charge": _parse_int(row.get("min_charge_aed"), "min_charge_aed"),
            "min_cohorts_for_ladder": _parse_int(row.get("min_cohorts_for_ladder"), "min_cohorts_for_ladder"),
            "min_participants": _parse_int(row.get("min_participants"), "min_participants", default=15),
            "max_participants": _parse_int(row.get("max_participants"), "max_participants", default=300),
            "audience_slugs": audience_slugs,
            "default_location": _clean_str(row.get("default_location")) or "On-site at venue",
            "kit_rule": kit_rule,
            "kit_ratio": _parse_int(row.get("kit_ratio"), "kit_ratio", default=5),
            "instructor_rule": instructor_rule,
            "instructor_ratio": _parse_int(row.get("instructor_ratio"), "instructor_ratio", default=10),
            "min_instructors": _parse_int(row.get("min_instructors"), "min_instructors", default=2),
            "display_order": _parse_int(row.get("display_order"), "display_order", default=len(programs) + 1),
            "is_active": _parse_bool(row.get("is_active"), default=True),
        })

    # Validate goal program & audience references
    if seen_aud_slugs:
        missing_goal_auds = [a for a in goals_by_audience if a not in seen_aud_slugs]
        if missing_goal_auds:
            raise ValueError(f"{goal_sheet}: unknown audience_slug(s) {missing_goal_auds}")
    if seen_prog_slugs:
        for aud_slug, gl in goals_by_audience.items():
            for g in gl:
                if g["default_program_slug"] not in seen_prog_slugs:
                    raise ValueError(
                        f"{goal_sheet}: goal '{g['id']}' under '{aud_slug}' references unknown program '{g['default_program_slug']}'"
                    )

    # 4. Case Studies (optional mapping updates — only rows with mapping data filled)
    case_studies: list[dict[str, Any]] = []
    if case_study_sheet in wb.sheetnames:
        for row_num, row in _read_sheet_rows(wb, case_study_sheet):
            slug = _clean_str(row.get("slug")).lower()
            auds = _parse_csv_slugs(row.get("audience_groups"))
            mapped_prog = _clean_str(row.get("mapped_program_slug")).lower() or None
            def_parts = _parse_int(row.get("default_participants"), "default_participants")
            if not slug or (not auds and not mapped_prog and def_parts is None):
                continue
            if seen_prog_slugs and mapped_prog and mapped_prog not in seen_prog_slugs:
                raise ValueError(f"{case_study_sheet} row {row_num}: unknown mapped_program_slug '{mapped_prog}'")
            case_studies.append({
                "slug": slug,
                "audience_groups": auds,
                "mapped_program_slug": mapped_prog,
                "default_participants": def_parts,
            })

    return {
        "audiences": audiences,
        "programs": programs,
        "case_studies": case_studies,
    }


async def apply_seed(
    db: AsyncSession,
    data: dict[str, list[dict[str, Any]]],
    *,
    dry_run: bool = False,
    deactivate_missing: bool = False,
) -> dict[str, int]:
    """Idempotently upsert WebsiteAudienceGroup, WebsiteEstimatorProgram, and CaseStudy mappings."""
    stats = {
        "audiences_created": 0,
        "audiences_updated": 0,
        "audiences_deactivated": 0,
        "programs_created": 0,
        "programs_updated": 0,
        "programs_deactivated": 0,
        "case_studies_updated": 0,
        "case_studies_not_found": 0,
    }

    # Audiences
    existing_aud = {
        a.slug: a
        for a in (await db.execute(select(WebsiteAudienceGroup))).scalars().all()
    }
    imported_aud_slugs = set()
    for aud in data["audiences"]:
        slug = aud["slug"]
        imported_aud_slugs.add(slug)
        if slug in existing_aud:
            row = existing_aud[slug]
            for k, v in aud.items():
                setattr(row, k, v)
            stats["audiences_updated"] += 1
            print(f"  [AUDIENCE UPDATE] {slug} -> {aud['title']} ({len(aud['goals'])} goals)")
        else:
            db.add(WebsiteAudienceGroup(**aud))
            stats["audiences_created"] += 1
            print(f"  [AUDIENCE CREATE] {slug} -> {aud['title']} ({len(aud['goals'])} goals)")

    if deactivate_missing and imported_aud_slugs:
        for slug, row in existing_aud.items():
            if slug not in imported_aud_slugs and row.is_active:
                row.is_active = False
                stats["audiences_deactivated"] += 1
                print(f"  [AUDIENCE DEACTIVATE] {slug}")

    # Programs
    existing_prog = {
        p.slug: p
        for p in (await db.execute(select(WebsiteEstimatorProgram))).scalars().all()
    }
    imported_prog_slugs = set()
    for prog in data["programs"]:
        slug = prog["slug"]
        imported_prog_slugs.add(slug)
        if slug in existing_prog:
            row = existing_prog[slug]
            for k, v in prog.items():
                setattr(row, k, v)
            stats["programs_updated"] += 1
            print(f"  [PROGRAM UPDATE]  {slug} -> {prog['name']} ({prog['pricing_mode']}, base={prog['base_price']} AED)")
        else:
            db.add(WebsiteEstimatorProgram(**prog))
            stats["programs_created"] += 1
            print(f"  [PROGRAM CREATE]  {slug} -> {prog['name']} ({prog['pricing_mode']}, base={prog['base_price']} AED)")

    if deactivate_missing and imported_prog_slugs:
        for slug, row in existing_prog.items():
            if slug not in imported_prog_slugs and row.is_active:
                row.is_active = False
                stats["programs_deactivated"] += 1
                print(f"  [PROGRAM DEACTIVATE] {slug}")

    # Case studies
    if data["case_studies"]:
        existing_cs = {
            c.slug: c
            for c in (await db.execute(select(WebsiteCaseStudy))).scalars().all()
        }
        for cs_upd in data["case_studies"]:
            row = existing_cs.get(cs_upd["slug"])
            if not row:
                stats["case_studies_not_found"] += 1
                print(f"  [CASE STUDY SKIP]  {cs_upd['slug']} (not found in website_case_studies)")
                continue
            if cs_upd["audience_groups"]:
                row.audience_groups = cs_upd["audience_groups"]
            if cs_upd.get("age_groups"):
                row.age_groups = cs_upd["age_groups"]
            if cs_upd["mapped_program_slug"] is not None:
                row.mapped_program_slug = cs_upd["mapped_program_slug"]
            if cs_upd["default_participants"] is not None:
                row.default_participants = cs_upd["default_participants"]
            stats["case_studies_updated"] += 1
            print(f"  [CASE STUDY MAP]   {row.slug} -> audiences={row.audience_groups}, ages={row.age_groups}, program={row.mapped_program_slug}")

    if dry_run:
        await db.rollback()
        print("\nDry run complete — rolled back, no database changes saved.")
    else:
        await db.commit()
        print("\nSeed committed successfully.")

    return stats


async def _run_cli(args: argparse.Namespace) -> None:
    if args.from_defaults:
        data = {
            "audiences": [{**a, "is_active": True} for a in DEFAULT_AUDIENCES],
            "programs": [{**p, "is_active": True} for p in DEFAULT_PROGRAMS],
            "case_studies": [
                {"slug": slug, **cfg}
                for slug, cfg in DEFAULT_CASE_STUDY_MAPPINGS.items()
            ],
        }
        source_label = "app.services.website_estimator defaults"
    else:
        program_sheet = "EXAMPLE_Programs" if args.use_example_sheets else "FILL_Programs"
        audience_sheet = "EXAMPLE_Audiences" if args.use_example_sheets else "FILL_Audiences"
        goal_sheet = "EXAMPLE_Goals" if args.use_example_sheets else "FILL_Goals"
        case_study_sheet = "EXAMPLE_Case_Studies" if args.use_example_sheets else "FILL_Case_Studies"

        data = load_estimator_workbook(
            args.excel,
            program_sheet=program_sheet,
            audience_sheet=audience_sheet,
            goal_sheet=goal_sheet,
            case_study_sheet=case_study_sheet,
        )
        source_label = str(args.excel)
    print(
        f"Loaded from {source_label}: {len(data['audiences'])} audiences, "
        f"{len(data['programs'])} programs, {len(data['case_studies'])} case-study mappings."
    )
    if not data["audiences"] and not data["programs"] and not data["case_studies"]:
        print("No rows found in TO FILL sheets — nothing to apply.")
        return

    engine = create_async_engine(settings.DATABASE_URL, echo=False)
    SessionLocal = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)
    try:
        async with SessionLocal() as db:
            stats = await apply_seed(
                db,
                data,
                dry_run=args.dry_run,
                deactivate_missing=args.deactivate_missing,
            )
            print("Summary:", stats)
    finally:
        await engine.dispose()


def main() -> None:
    parser = argparse.ArgumentParser(description="Seed Website Program Estimator offerings from Excel.")
    parser.add_argument("--excel", type=Path, default=DEFAULT_EXCEL, help="Path to filled .xlsx workbook")
    parser.add_argument("--dry-run", action="store_true", help="Validate and preview changes without committing")
    parser.add_argument(
        "--deactivate-missing",
        action="store_true",
        help="Deactivate existing DB programs/audiences not listed in the workbook",
    )
    parser.add_argument(
        "--from-defaults",
        action="store_true",
        help="Seed directly from approved production offerings in app.services.website_estimator",
    )
    parser.add_argument(
        "--use-example-sheets",
        action="store_true",
        help="Read EXAMPLE_* sheets instead of FILL_* sheets (useful for verification)",
    )
    args = parser.parse_args()
    asyncio.run(_run_cli(args))


if __name__ == "__main__":
    main()
