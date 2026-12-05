"""Generate the Excel workbook template for filling real SpacePoint Program Estimator
offerings, pricing ladders, audiences, onboarding goals, and case study mappings.

Usage:
    python scripts/generate_estimator_template.py
    python scripts/generate_estimator_template.py --output path/to/output.xlsx
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.datavalidation import DataValidation

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.services.website_estimator import (  # noqa: E402
    AGE_GROUPS,
    DEFAULT_AUDIENCES,
    DEFAULT_PROGRAMS,
    LOCATIONS,
)

DEFAULT_OUTPUT = Path(__file__).resolve().parent / "data" / "spacepoint_estimator_offerings_template.xlsx"

# Sample DB case studies for reference
EXAMPLE_CASE_STUDIES = [
    ("planetx", "Planet X - Lander Design Challenge", "school, uni, org, family", "quick-dive", 30),
    ("agf", "Satellite Development Course under the Takween Al Ghurair Program", "school, uni, org, family", "quick-dive", 30),
    ("hct", "Graduation Projects HCT Satellite Program", "school, uni, org, family", "quick-dive", 30),
    ("space42", "Roadshow SpaceTech Educational Campaign", "school, uni, org", "deep-dive", 60),
]

# Palette (clean, high-contrast for Excel & Google Sheets)
FILL_TITLE = PatternFill("solid", fgColor="231134")
FILL_GUIDE_HDR = PatternFill("solid", fgColor="3B1D5E")
FILL_EX_HDR = PatternFill("solid", fgColor="2B3A67")
FILL_FILL_HDR = PatternFill("solid", fgColor="14532D")
FILL_SUBHEADER = PatternFill("solid", fgColor="F3F4F6")
FILL_ZEBRA = PatternFill("solid", fgColor="F9FAFB")
FILL_REQUIRED = PatternFill("solid", fgColor="FEF9C3")

FONT_TITLE = Font(name="Calibri", size=14, bold=True, color="FFFFFF")
FONT_HDR = Font(name="Calibri", size=11, bold=True, color="FFFFFF")
FONT_SUB = Font(name="Calibri", size=9, italic=True, color="374151")
FONT_BODY = Font(name="Calibri", size=10, color="111827")
FONT_BOLD = Font(name="Calibri", size=10, bold=True, color="111827")

THIN_BORDER = Border(
    left=Side(style="thin", color="D1D5DB"),
    right=Side(style="thin", color="D1D5DB"),
    top=Side(style="thin", color="D1D5DB"),
    bottom=Side(style="thin", color="D1D5DB"),
)

PROGRAM_COLUMNS = [
    ("slug", "Unique ID (lowercase, hyphens, e.g. quick-dive)", 18, True),
    ("name", "Public Program Name", 28, True),
    ("tagline", "Short 1-line description shown on card", 44, True),
    ("duration", "Display duration (e.g. 2-3 hours, 4 weeks)", 26, True),
    ("pricing_mode", "Select from dropdown", 20, True),
    ("basis", "Unit label (e.g. Per participant / Fixed per cohort)", 22, True),
    ("base_price_aed", "Base list price in AED (Cohort 1 or flat rate)", 16, True),
    ("cohort_1_aed", "Ladder price for 1 cohort (AED/head)", 14, False),
    ("cohort_2_aed", "Ladder price for 2 cohorts (AED/head)", 14, False),
    ("cohort_3_aed", "Ladder price for 3 cohorts (AED/head)", 14, False),
    ("cohort_4_aed", "Ladder price for 4 cohorts (AED/head)", 14, False),
    ("cohort_5_aed", "Ladder price for 5 cohorts (AED/head)", 14, False),
    ("cohort_6_aed", "Ladder price for 6 cohorts (AED/head)", 14, False),
    ("cohort_7_aed", "Ladder price for 7 cohorts (AED/head)", 14, False),
    ("cohort_8_aed", "Ladder price for 8+ cohorts (AED/head)", 14, False),
    ("min_charge_aed", "Optional minimum total charge (ladder_min_charge only)", 18, False),
    ("min_cohorts_for_ladder", "Min cohorts before ladder discounts kick in (optional)", 18, False),
    ("min_participants", "Min participants allowed", 15, True),
    ("max_participants", "Max participants allowed", 15, True),
    ("audience_slugs", "Comma-separated audience slugs (school, uni, org, family)", 30, True),
    ("default_location", "Select from dropdown", 28, True),
    ("kit_rule", "standard | journey_10_per_300 | none", 20, True),
    ("kit_ratio", "Participants per kit (e.g. 5 -> 1 kit per 5)", 14, True),
    ("instructor_rule", "standard | tot | none", 18, True),
    ("instructor_ratio", "Participants per instructor (e.g. 10)", 15, True),
    ("min_instructors", "Minimum instructors per session (e.g. 2)", 15, True),
    ("display_order", "Sort order (1, 2, 3...)", 13, True),
    ("is_active", "TRUE or FALSE", 12, True),
    ("notes_for_team", "Optional internal notes (not imported to website)", 32, False),
]

AUDIENCE_COLUMNS = [
    ("slug", "Unique ID (e.g. school, uni, org, family)", 18, True),
    ("title", "Audience card title shown in Step 1", 32, True),
    ("subtitle", "Short 1-line subtitle under the title", 52, True),
    ("default_participants", "Suggested starting group size", 18, True),
    ("default_age_group", "Select from dropdown", 22, True),
    ("display_order", "Sort order (1, 2, 3, 4)", 14, True),
    ("is_active", "TRUE or FALSE", 12, True),
]

GOAL_COLUMNS = [
    ("audience_slug", "Must match a slug in Audiences sheet", 18, True),
    ("goal_id", "Unique goal slug (e.g. school-camp)", 22, True),
    ("title", "Goal option title shown in Step 2", 38, True),
    ("description", "Short helper description under the goal", 48, True),
    ("default_program_slug", "Must match a slug in Programs sheet", 24, True),
    ("default_participants", "Suggested participants for this goal", 18, True),
]

CASE_STUDY_COLUMNS = [
    ("slug", "Existing Case Study slug (keep unchanged)", 20, True),
    ("title", "Case Study title (reference)", 54, False),
    ("audience_groups", "Comma-separated audience slugs (e.g. school, uni)", 30, True),
    ("mapped_program_slug", "Default program slug when visitor clicks Plan Similar", 24, True),
    ("default_participants", "Suggested participants when pre-filling from this case study", 18, True),
]


def _style_table_sheet(
    ws,
    title: str,
    banner_fill: PatternFill,
    columns: list[tuple[str, str, int, bool]],
    rows: list[list[object]],
    blank_rows: int = 0,
) -> int:
    """Apply consistent banner, column headers, helper notes, and row styling."""
    ncols = len(columns)
    ws.merge_cells(start_row=1, start_column=1, end_row=1, end_column=ncols)
    banner = ws.cell(row=1, column=1, value=title)
    banner.fill = FILL_TITLE
    banner.font = FONT_TITLE
    banner.alignment = Alignment(horizontal="left", vertical="center", indent=1)
    ws.row_dimensions[1].height = 30

    # Row 2: Column keys (machine-readable headers used by seed script)
    # Row 3: Human description + whether required
    ws.row_dimensions[2].height = 24
    ws.row_dimensions[3].height = 32

    for idx, (key, hint, width, required) in enumerate(columns, start=1):
        c2 = ws.cell(row=2, column=idx, value=key)
        c2.fill = banner_fill
        c2.font = FONT_HDR
        c2.alignment = Alignment(horizontal="center", vertical="center")
        c2.border = THIN_BORDER

        label = f"{hint} *" if required else hint
        c3 = ws.cell(row=3, column=idx, value=label)
        c3.fill = FILL_REQUIRED if required else FILL_SUBHEADER
        c3.font = FONT_SUB
        c3.alignment = Alignment(horizontal="left", vertical="center", wrap_text=True)
        c3.border = THIN_BORDER

        ws.column_dimensions[get_column_letter(idx)].width = width

    start_data_row = 4
    total_rows = len(rows) + blank_rows
    for offset in range(total_rows):
        r_idx = start_data_row + offset
        ws.row_dimensions[r_idx].height = 22
        row_vals = rows[offset] if offset < len(rows) else [None] * ncols
        for c_idx in range(1, ncols + 1):
            val = row_vals[c_idx - 1] if c_idx - 1 < len(row_vals) else None
            cell = ws.cell(row=r_idx, column=c_idx, value=val)
            cell.font = FONT_BODY
            cell.border = THIN_BORDER
            cell.alignment = Alignment(
                horizontal="left" if isinstance(val, str) or val is None else "right",
                vertical="center",
                wrap_text=True,
            )
            if offset % 2 == 1:
                cell.fill = FILL_ZEBRA

    ws.freeze_panes = "B4"
    ws.views.sheetView[0].showGridLines = True
    return start_data_row + total_rows - 1


def _add_list_validation(ws, col_idx: int, start_row: int, end_row: int, options: list[str]) -> None:
    col_letter = get_column_letter(col_idx)
    formula = '"' + ",".join(options) + '"'
    dv = DataValidation(type="list", formula1=formula, allow_blank=True)
    dv.error = f"Choose one of: {', '.join(options)}"
    dv.errorTitle = "Invalid Option"
    ws.add_data_validation(dv)
    dv.add(f"{col_letter}{start_row}:{col_letter}{end_row}")


def _program_row_from_dict(p: dict) -> list[object]:
    prices = list(p.get("cohort_prices") or [])
    padded = [prices[i] if i < len(prices) else None for i in range(8)]
    return [
        p["slug"],
        p["name"],
        p["tagline"],
        p["duration"],
        p["pricing_mode"],
        p["basis"],
        p["base_price"],
        *padded,
        p.get("min_charge"),
        p.get("min_cohorts_for_ladder"),
        p["min_participants"],
        p["max_participants"],
        ", ".join(p.get("audience_slugs") or []),
        p["default_location"],
        p["kit_rule"],
        p["kit_ratio"],
        p["instructor_rule"],
        p["instructor_ratio"],
        p["min_instructors"],
        p["display_order"],
        True,
        "",
    ]


def _build_guide_sheet(ws) -> None:
    ws.views.sheetView[0].showGridLines = True
    ws.column_dimensions["A"].width = 28
    ws.column_dimensions["B"].width = 48
    ws.column_dimensions["C"].width = 58

    ws.merge_cells("A1:C1")
    t = ws["A1"]
    t.value = "SpacePoint Program Estimator - Offerings & Pricing Workbook Guide"
    t.fill = FILL_TITLE
    t.font = FONT_TITLE
    t.alignment = Alignment(horizontal="left", vertical="center", indent=1)
    ws.row_dimensions[1].height = 34

    rows = [
        ("How to use this file", "Blue sheets = EXAMPLE (current placeholder data). Green sheets = FILL THESE IN with the real offerings & prices.", "Do NOT rename the row-2 machine header keys (slug, pricing_mode, etc.)."),
        ("1. FILL_Audiences", "Define who uses the estimator on Step 1 (e.g., Schools & Teachers, Universities, Corporates, Families).", "Keep the 4 slugs (school, uni, org, family) if you like the current setup, or update titles/subtitles/defaults."),
        ("2. FILL_Programs", "Add every program/package and its real AED pricing, min/max participants, and kit/instructor rules.", "Look at EXAMPLE_Programs first to see how ladders, per-head, fixed-cohort, and custom-quote rows work."),
        ("3. FILL_Goals", "List the Step 2 quick-goal cards under each audience and link each goal to its recommended default program.", "audience_slug must match FILL_Audiences; default_program_slug must match FILL_Programs."),
        ("4. FILL_Case_Studies", "Pre-listed with existing website case studies. Fill which audience groups & program each case study maps to.", "Leave blank or mark notes if a test case study like comp-test-2 should not be mapped."),
        ("", "", ""),
        ("Pricing Modes Reference", "How the website calculates Total AED from your inputs", "Required columns for each mode"),
        ("ladder", "Per-participant price drops by number of cohorts (1..8+).", "Fill base_price_aed (= cohort_1_aed) and cohort_1_aed .. cohort_8_aed."),
        ("ladder_min_charge", "Same cohort ladder as above, PLUS a minimum total spend floor (e.g., 112,500 AED).", "Fill cohort_1_aed..cohort_8_aed, min_charge_aed, and optionally min_cohorts_for_ladder."),
        ("per_head", "Flat price per participant regardless of cohorts (Total = base_price_aed * participants * cohorts).", "Fill base_price_aed only (leave cohort_1..8 blank)."),
        ("fixed_cohort", "Flat fee per cohort regardless of headcount (Total = base_price_aed * cohorts).", "Fill base_price_aed only (e.g., 320,000 AED per school cohort)."),
        ("custom_quote", "Displays 'Custom Quote' instead of a calculated AED figure on the estimator.", "Set base_price_aed = 0 and basis = 'Custom quote'."),
        ("", "", ""),
        ("Kit & Instructor Rules", "How kits and instructors are estimated on the quote", "Allowed values"),
        ("kit_rule", "Controls kit count shown in estimator breakdown.", "standard (ceil(total/kit_ratio)) | journey_10_per_300 (min 10, ceil(total/30)) | none"),
        ("instructor_rule", "Controls instructor staffing label.", "standard (max(min_instructors, ceil(n/instructor_ratio))) | tot (Co-taught -> teacher-led) | none"),
        ("default_age_group", "Default age band pre-selected for each audience group.", " | ".join(AGE_GROUPS)),
        ("default_location", "Default delivery location pre-selected for each program.", " | ".join(LOCATIONS)),
    ]

    for idx, (col_a, col_b, col_c) in enumerate(rows, start=3):
        ws.row_dimensions[idx].height = 24 if col_a else 10
        is_section = col_a in ("How to use this file", "Pricing Modes Reference", "Kit & Instructor Rules")
        for c_i, val in enumerate((col_a, col_b, col_c), start=1):
            cell = ws.cell(row=idx, column=c_i, value=val)
            cell.border = THIN_BORDER if col_a else Border()
            cell.alignment = Alignment(horizontal="left", vertical="center", wrap_text=True)
            if is_section:
                cell.fill = FILL_GUIDE_HDR
                cell.font = FONT_HDR
            elif col_a:
                cell.font = FONT_BOLD if c_i == 1 else FONT_BODY
                if idx % 2 == 0:
                    cell.fill = FILL_ZEBRA


def generate_workbook(output_path: Path) -> Path:
    wb = Workbook()

    # 1. Guide
    ws_guide = wb.active
    ws_guide.title = "START HERE - Guide"
    ws_guide.sheet_properties.tabColor = "231134"
    _build_guide_sheet(ws_guide)

    # 2. TO FILL sheets (placed right after Guide so boss sees them first)
    ws_fill_prog = wb.create_sheet("FILL_Programs")
    ws_fill_prog.sheet_properties.tabColor = "16A34A"
    end_p = _style_table_sheet(
        ws_fill_prog,
        "TO FILL: Real Programs & Pricing (see EXAMPLE_Programs for reference)",
        FILL_FILL_HDR,
        PROGRAM_COLUMNS,
        rows=[],
        blank_rows=20,
    )
    _add_list_validation(ws_fill_prog, 5, 4, end_p, ["ladder", "ladder_min_charge", "per_head", "fixed_cohort", "custom_quote"])
    _add_list_validation(ws_fill_prog, 21, 4, end_p, LOCATIONS)
    _add_list_validation(ws_fill_prog, 22, 4, end_p, ["standard", "journey_10_per_300", "none"])
    _add_list_validation(ws_fill_prog, 24, 4, end_p, ["standard", "tot", "none"])
    _add_list_validation(ws_fill_prog, 28, 4, end_p, ["TRUE", "FALSE"])

    ws_fill_aud = wb.create_sheet("FILL_Audiences")
    ws_fill_aud.sheet_properties.tabColor = "16A34A"
    end_a = _style_table_sheet(
        ws_fill_aud,
        "TO FILL: Audience Groups (Step 1 cards — see EXAMPLE_Audiences for reference)",
        FILL_FILL_HDR,
        AUDIENCE_COLUMNS,
        rows=[],
        blank_rows=10,
    )
    _add_list_validation(ws_fill_aud, 5, 4, end_a, AGE_GROUPS)
    _add_list_validation(ws_fill_aud, 7, 4, end_a, ["TRUE", "FALSE"])

    ws_fill_goals = wb.create_sheet("FILL_Goals")
    ws_fill_goals.sheet_properties.tabColor = "16A34A"
    _style_table_sheet(
        ws_fill_goals,
        "TO FILL: Step-2 Onboarding Goals per Audience (see EXAMPLE_Goals for reference)",
        FILL_FILL_HDR,
        GOAL_COLUMNS,
        rows=[],
        blank_rows=25,
    )

    ws_fill_cs = wb.create_sheet("FILL_Case_Studies")
    ws_fill_cs.sheet_properties.tabColor = "16A34A"
    cs_fill_rows = [[slug, title, "", "", None] for slug, title, *_ in EXAMPLE_CASE_STUDIES]
    _style_table_sheet(
        ws_fill_cs,
        "TO FILL: Map Existing Case Studies to Audiences & Default Program (optional)",
        FILL_FILL_HDR,
        CASE_STUDY_COLUMNS,
        rows=cs_fill_rows,
        blank_rows=5,
    )

    # 3. EXAMPLE sheets (populated with current default values)
    ws_ex_prog = wb.create_sheet("EXAMPLE_Programs")
    ws_ex_prog.sheet_properties.tabColor = "2563EB"
    _style_table_sheet(
        ws_ex_prog,
        "EXAMPLE (Read-Only Reference): Current Placeholder Programs & Pricing",
        FILL_EX_HDR,
        PROGRAM_COLUMNS,
        rows=[_program_row_from_dict(p) for p in DEFAULT_PROGRAMS],
    )

    ws_ex_aud = wb.create_sheet("EXAMPLE_Audiences")
    ws_ex_aud.sheet_properties.tabColor = "2563EB"
    ex_aud_rows = [
        [
            a["slug"],
            a["title"],
            a["subtitle"],
            a["default_participants"],
            a["default_age_group"],
            a["display_order"],
            True,
        ]
        for a in DEFAULT_AUDIENCES
    ]
    _style_table_sheet(
        ws_ex_aud,
        "EXAMPLE (Read-Only Reference): Current Audience Groups",
        FILL_EX_HDR,
        AUDIENCE_COLUMNS,
        rows=ex_aud_rows,
    )

    ws_ex_goals = wb.create_sheet("EXAMPLE_Goals")
    ws_ex_goals.sheet_properties.tabColor = "2563EB"
    ex_goal_rows = []
    for a in DEFAULT_AUDIENCES:
        for g in a.get("goals", []):
            ex_goal_rows.append([
                a["slug"],
                g["id"],
                g["title"],
                g["description"],
                g["default_program_slug"],
                g["default_participants"],
            ])
    _style_table_sheet(
        ws_ex_goals,
        "EXAMPLE (Read-Only Reference): Current Onboarding Goals",
        FILL_EX_HDR,
        GOAL_COLUMNS,
        rows=ex_goal_rows,
    )

    ws_ex_cs = wb.create_sheet("EXAMPLE_Case_Studies")
    ws_ex_cs.sheet_properties.tabColor = "2563EB"
    _style_table_sheet(
        ws_ex_cs,
        "EXAMPLE (Read-Only Reference): Current Case Study Mappings",
        FILL_EX_HDR,
        CASE_STUDY_COLUMNS,
        rows=[list(r) for r in EXAMPLE_CASE_STUDIES],
    )

    output_path.parent.mkdir(parents=True, exist_ok=True)
    wb.save(output_path)
    return output_path


def main() -> None:
    parser = argparse.ArgumentParser(description="Generate the Program Estimator Excel template.")
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT, help="Output .xlsx path")
    args = parser.parse_args()
    out = generate_workbook(args.output)
    print(f"Generated workbook: {out}")


if __name__ == "__main__":
    main()
