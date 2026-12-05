"""Services for the public & admin Program Estimator:
1. Idempotent seeding of default Audience Groups, Programs/Ladders, and initial
   Case Study audience mappings.
2. Funnel analytics aggregation across WebsiteEstimatorEvent and WebsiteLead.
3. Official SpacePoint Portal Letterhead PDF rendering for submitted/previewed requests.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
import html
import io
import secrets
from typing import Any

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.website_case_study import WebsiteCaseStudy
from app.models.website_estimator import (
    WebsiteAudienceGroup,
    WebsiteEstimatorEvent,
    WebsiteEstimatorProgram,
)
from app.models.website_newsletter import WebsiteLead
from app.services.documents.letterhead import BOTTOM_MARGIN, LetterheadCanvas, TOP_MARGIN


AGE_GROUPS = [
    "6–11",
    "12–14",
    "15–18",
    "University",
    "Graduates",
    "Adults / Employees",
]

LANGUAGES = ["Bilingual", "English", "Arabic"]

LOCATIONS = [
    "On-site at venue",
    "SpacePoint Facility (Sharjah)",
    "Live Online",
    "Hybrid",
]

SCHEDULES = [
    "Flexible / To Be Confirmed",
    "Weekdays (School / Work hours)",
    "After-school / Evening",
    "Weekend Intensive",
    "School Break / Holiday Camp",
]

DEFAULT_AUDIENCES: list[dict[str, Any]] = [
    {
        "slug": "school",
        "title": "Schools & Teachers",
        "subtitle": "STEM workshops, advanced pathways and teacher-led programmes",
        "default_participants": 30,
        "default_age_group": "12–14",
        "allowed_age_groups": ["6–11", "12–14", "15–18"],
        "display_order": 1,
        "goals": [
            {
                "id": "school-awareness",
                "title": "First STEM exposure",
                "description": "Introductory CubeSat workshop",
                "default_program_slug": "quick",
                "default_participants": 25,
            },
            {
                "id": "school-camp",
                "title": "Multi-session STEM camp",
                "description": "Subsystem learning across sessions",
                "default_program_slug": "shallow",
                "default_participants": 25,
            },
            {
                "id": "school-mission",
                "title": "Advanced mission",
                "description": "End-to-end mission and Demo Day",
                "default_program_slug": "mission",
                "default_participants": 25,
            },
            {
                "id": "school-journey",
                "title": "Teacher-led annual programme",
                "description": "Train teachers to reach the whole school",
                "default_program_slug": "journey",
                "default_participants": 300,
            },
            {
                "id": "school-challenge",
                "title": "Competition or roadshow",
                "description": "Tailored multi-team or public event",
                "default_program_slug": "competition-event",
                "default_participants": 100,
            },
        ],
    },
    {
        "slug": "uni",
        "title": "Universities & Colleges",
        "subtitle": "Practical engineering courses, capstones and labs",
        "default_participants": 30,
        "default_age_group": "University",
        "allowed_age_groups": ["University", "Graduates"],
        "display_order": 2,
        "goals": [
            {
                "id": "uni-course",
                "title": "Practical short course",
                "description": "Hands-on subsystem integration",
                "default_program_slug": "shallow",
                "default_participants": 25,
            },
            {
                "id": "uni-capstone",
                "title": "Full engineering course",
                "description": "Mission project and final presentation",
                "default_program_slug": "mission",
                "default_participants": 25,
            },
            {
                "id": "uni-lab",
                "title": "Establish a SatKit lab",
                "description": "Hardware and academic delivery support",
                "default_program_slug": "lab",
                "default_participants": 30,
            },
            {
                "id": "uni-event",
                "title": "University competition",
                "description": "Tailored technical challenge",
                "default_program_slug": "competition-event",
                "default_participants": 100,
            },
        ],
    },
    {
        "slug": "org",
        "title": "Companies & Government",
        "subtitle": "Family Days, staff learning, CSR and national youth programmes",
        "default_participants": 30,
        "default_age_group": "Adults / Employees",
        "allowed_age_groups": [
            "6–11",
            "12–14",
            "15–18",
            "University",
            "Graduates",
            "Adults / Employees",
        ],
        "display_order": 3,
        "goals": [
            {
                "id": "org-family",
                "title": "Family Day",
                "description": "Workshop for employees' children",
                "default_program_slug": "family-day",
                "default_participants": 30,
            },
            {
                "id": "org-team",
                "title": "Team building",
                "description": "Satellite build and test challenge",
                "default_program_slug": "team",
                "default_participants": 30,
            },
            {
                "id": "org-upskill",
                "title": "Staff upskilling",
                "description": "Space and advanced technology fundamentals",
                "default_program_slug": "upskill",
                "default_participants": 25,
            },
            {
                "id": "org-reward",
                "title": "Recognition experience",
                "description": "Mission programme for selected staff",
                "default_program_slug": "reward",
                "default_participants": 25,
            },
            {
                "id": "org-csr",
                "title": "Sponsored youth programme",
                "description": "Custom multi-school or event scope",
                "default_program_slug": "competition-event",
                "default_participants": 100,
            },
        ],
    },
    {
        "slug": "family",
        "title": "Families & Community",
        "subtitle": "Birthdays, home-school groups and community cohorts",
        "default_participants": 20,
        "default_age_group": "6–11",
        "allowed_age_groups": ["6–11", "12–14", "15–18"],
        "display_order": 4,
        "goals": [
            {
                "id": "family-birthday",
                "title": "Satellite birthday",
                "description": "Build and present a mini mission",
                "default_program_slug": "satparty",
                "default_participants": 20,
            },
            {
                "id": "family-rocket",
                "title": "Rocket birthday",
                "description": "Build and launch water rockets",
                "default_program_slug": "rocket",
                "default_participants": 20,
            },
            {
                "id": "family-club",
                "title": "Community or home-school group",
                "description": "Introductory satellite workshop",
                "default_program_slug": "quick",
                "default_participants": 25,
            },
            {
                "id": "family-cohort",
                "title": "Start a shared cohort",
                "description": "Gather a group for a satellite course",
                "default_program_slug": "shallow",
                "default_participants": 20,
            },
        ],
    },
]

DEFAULT_PROGRAMS: list[dict[str, Any]] = [
    {
        "slug": "quick",
        "name": "Quick Flight",
        "tagline": "Build and test an introductory CubeSat model",
        "duration": "2-3 hours",
        "basis": "Per participant",
        "pricing_mode": "ladder",
        "ladder_key": "quick",
        "cohort_prices": [500, 450, 425, 400, 375, 350, 325, 300],
        "base_price": 500,
        "min_participants": 20,
        "max_participants": 500,
        "min_charge": None,
        "min_cohorts_for_ladder": None,
        "kit_ratio": 5,
        "kit_rule": "standard",
        "instructor_ratio": 10,
        "min_instructors": 2,
        "instructor_rule": "standard",
        "audience_slugs": ["school", "uni", "org", "family"],
        "default_location": "On-site at venue",
        "display_order": 1,
    },
    {
        "slug": "shallow",
        "name": "Shallow Flight",
        "tagline": "Explore satellite subsystems and integration",
        "duration": "8-12 hours (expanded)",
        "basis": "Per participant",
        "pricing_mode": "ladder",
        "ladder_key": "shallow",
        "cohort_prices": [2500, 2400, 2100, 1800, 1725, 1650, 1575, 1500],
        "base_price": 2500,
        "min_participants": 20,
        "max_participants": 500,
        "min_charge": None,
        "min_cohorts_for_ladder": None,
        "kit_ratio": 5,
        "kit_rule": "standard",
        "instructor_ratio": 10,
        "min_instructors": 2,
        "instructor_rule": "standard",
        "audience_slugs": ["school", "uni", "org", "family"],
        "default_location": "On-site at venue",
        "display_order": 2,
    },
    {
        "slug": "mission",
        "name": "The Mission",
        "tagline": "Develop and present an end-to-end satellite mission",
        "duration": "18-24 hours",
        "basis": "Per participant",
        "pricing_mode": "ladder",
        "ladder_key": "mission",
        "cohort_prices": [7500, 7000, 6650, 6300, 6000, 6000, 6000, 6000],
        "base_price": 7500,
        "min_participants": 20,
        "max_participants": 500,
        "min_charge": None,
        "min_cohorts_for_ladder": None,
        "kit_ratio": 5,
        "kit_rule": "standard",
        "instructor_ratio": 10,
        "min_instructors": 2,
        "instructor_rule": "standard",
        "audience_slugs": ["school", "uni", "org"],
        "default_location": "On-site at venue",
        "display_order": 3,
    },
    {
        "slug": "journey",
        "name": "The Journey",
        "tagline": "Train teachers and deploy satellite learning over a school year",
        "duration": "30 hours over about six months",
        "basis": "Per student per year",
        "pricing_mode": "journey_terms",
        "ladder_key": None,
        "cohort_prices": [],
        "base_price": 1000,
        "min_participants": 300,
        "max_participants": 10000,
        "min_charge": None,
        "min_cohorts_for_ladder": None,
        "kit_ratio": 30,
        "kit_rule": "journey_10_per_300",
        "instructor_ratio": 10,
        "min_instructors": 2,
        "instructor_rule": "tot",
        "audience_slugs": ["school"],
        "default_location": "On-site at venue",
        "display_order": 4,
    },
    {
        "slug": "lab",
        "name": "SatKit Lab",
        "tagline": "Equip a university lab and support practical delivery",
        "duration": "12-month collaboration",
        "basis": "Custom quote",
        "pricing_mode": "custom_quote",
        "ladder_key": None,
        "cohort_prices": [],
        "base_price": 0,
        "min_participants": 0,
        "max_participants": 10000,
        "min_charge": None,
        "min_cohorts_for_ladder": None,
        "kit_ratio": 5,
        "kit_rule": "standard",
        "instructor_ratio": 10,
        "min_instructors": 2,
        "instructor_rule": "tot",
        "audience_slugs": ["uni"],
        "default_location": "On-site at venue",
        "display_order": 5,
    },
    {
        "slug": "family-day",
        "name": "Family Day workshop",
        "tagline": "CubeSat workshop for employees' children",
        "duration": "2-3 hours",
        "basis": "Per child",
        "pricing_mode": "ladder",
        "ladder_key": "quick",
        "cohort_prices": [500, 450, 425, 400, 375, 350, 325, 300],
        "base_price": 500,
        "min_participants": 20,
        "max_participants": 500,
        "min_charge": None,
        "min_cohorts_for_ladder": None,
        "kit_ratio": 5,
        "kit_rule": "standard",
        "instructor_ratio": 10,
        "min_instructors": 2,
        "instructor_rule": "standard",
        "audience_slugs": ["org"],
        "default_location": "On-site at venue",
        "display_order": 6,
    },
    {
        "slug": "team",
        "name": "Build a Satellite in an Afternoon",
        "tagline": "Competitive satellite team activity",
        "duration": "3 hours",
        "basis": "Per participant",
        "pricing_mode": "ladder",
        "ladder_key": "quick",
        "cohort_prices": [500, 450, 425, 400, 375, 350, 325, 300],
        "base_price": 500,
        "min_participants": 20,
        "max_participants": 500,
        "min_charge": None,
        "min_cohorts_for_ladder": None,
        "kit_ratio": 5,
        "kit_rule": "standard",
        "instructor_ratio": 10,
        "min_instructors": 2,
        "instructor_rule": "standard",
        "audience_slugs": ["org"],
        "default_location": "On-site at venue",
        "display_order": 7,
    },
    {
        "slug": "upskill",
        "name": "Space & Advanced Tech Upskilling",
        "tagline": "Applied space and technology course for staff",
        "duration": "6-10 hours",
        "basis": "Per participant",
        "pricing_mode": "ladder",
        "ladder_key": "shallow",
        "cohort_prices": [2500, 2400, 2100, 1800, 1725, 1650, 1575, 1500],
        "base_price": 2500,
        "min_participants": 20,
        "max_participants": 500,
        "min_charge": None,
        "min_cohorts_for_ladder": None,
        "kit_ratio": 5,
        "kit_rule": "standard",
        "instructor_ratio": 10,
        "min_instructors": 2,
        "instructor_rule": "standard",
        "audience_slugs": ["org"],
        "default_location": "On-site at venue",
        "display_order": 8,
    },
    {
        "slug": "reward",
        "name": "Top-Performer Mission",
        "tagline": "Mission experience ending with leadership presentation",
        "duration": "18-24 hours",
        "basis": "Per participant",
        "pricing_mode": "ladder",
        "ladder_key": "mission",
        "cohort_prices": [7500, 7000, 6650, 6300, 6000, 6000, 6000, 6000],
        "base_price": 7500,
        "min_participants": 20,
        "max_participants": 500,
        "min_charge": None,
        "min_cohorts_for_ladder": None,
        "kit_ratio": 5,
        "kit_rule": "standard",
        "instructor_ratio": 10,
        "min_instructors": 2,
        "instructor_rule": "standard",
        "audience_slugs": ["org"],
        "default_location": "On-site at venue",
        "display_order": 9,
    },
    {
        "slug": "satparty",
        "name": "Satellite Party",
        "tagline": "Satellite build and celebration for children",
        "duration": "2 hours",
        "basis": "Per child",
        "pricing_mode": "party_graduated",
        "ladder_key": "quick",
        "cohort_prices": [500, 450, 425, 400, 375, 350, 325, 300],
        "base_price": 500,
        "min_participants": 10,
        "max_participants": 500,
        "min_charge": None,
        "min_cohorts_for_ladder": None,
        "kit_ratio": 5,
        "kit_rule": "standard",
        "instructor_ratio": 10,
        "min_instructors": 2,
        "instructor_rule": "standard",
        "audience_slugs": ["family"],
        "default_location": "On-site at venue",
        "display_order": 10,
    },
    {
        "slug": "rocket",
        "name": "Rocket Party",
        "tagline": "Build and launch water rockets outdoors",
        "duration": "2 hours",
        "basis": "Per child",
        "pricing_mode": "party_graduated",
        "ladder_key": "quick",
        "cohort_prices": [500, 450, 425, 400, 375, 350, 325, 300],
        "base_price": 500,
        "min_participants": 10,
        "max_participants": 500,
        "min_charge": None,
        "min_cohorts_for_ladder": None,
        "kit_ratio": 0,
        "kit_rule": "none",
        "instructor_ratio": 10,
        "min_instructors": 2,
        "instructor_rule": "standard",
        "audience_slugs": ["family"],
        "default_location": "On-site at venue",
        "display_order": 11,
    },
    {
        "slug": "competition-event",
        "name": "Competition / Event / Custom",
        "tagline": "Tailored challenge, roadshow or sponsored event",
        "duration": "Custom",
        "basis": "Custom quote",
        "pricing_mode": "custom_quote",
        "ladder_key": None,
        "cohort_prices": [],
        "base_price": 0,
        "min_participants": 0,
        "max_participants": 10000,
        "min_charge": None,
        "min_cohorts_for_ladder": None,
        "kit_ratio": 0,
        "kit_rule": "none",
        "instructor_ratio": 0,
        "min_instructors": 0,
        "instructor_rule": "none",
        "audience_slugs": ["school", "uni", "org", "family"],
        "default_location": "On-site at venue",
        "display_order": 12,
    },
    {
        "slug": "help",
        "name": "Help me choose",
        "tagline": "Tell us your goal and receive a programme recommendation",
        "duration": "Flexible",
        "basis": "Custom quote",
        "pricing_mode": "custom_quote",
        "ladder_key": None,
        "cohort_prices": [],
        "base_price": 0,
        "min_participants": 0,
        "max_participants": 10000,
        "min_charge": None,
        "min_cohorts_for_ladder": None,
        "kit_ratio": 0,
        "kit_rule": "none",
        "instructor_ratio": 0,
        "min_instructors": 0,
        "instructor_rule": "none",
        "audience_slugs": ["school", "uni", "org", "family"],
        "default_location": "On-site at venue",
        "display_order": 13,
    },
]

DEFAULT_CASE_STUDY_MAPPINGS: dict[str, dict[str, Any]] = {
    "planetx": {
        "audience_groups": ["school", "uni", "org"],
        "age_groups": ["12–14", "15–18", "University"],
        "mapped_program_slug": "competition-event",
        "default_participants": 100,
    },
    "agf": {
        "audience_groups": ["school", "org"],
        "age_groups": ["12–14", "15–18"],
        "mapped_program_slug": "shallow",
        "default_participants": 30,
    },
    "hct": {
        "audience_groups": ["uni"],
        "age_groups": ["University", "Graduates"],
        "mapped_program_slug": "mission",
        "default_participants": 25,
    },
    "space42": {
        "audience_groups": ["school", "org"],
        "age_groups": ["12–14", "15–18"],
        "mapped_program_slug": "quick",
        "default_participants": 30,
    },
    "aqualift": {
        "audience_groups": ["school", "uni", "org"],
        "age_groups": ["12–14", "15–18", "University"],
        "mapped_program_slug": "competition-event",
        "default_participants": 100,
    },
    "ru-ya-space-race": {
        "audience_groups": ["school", "org"],
        "age_groups": ["12–14", "15–18"],
        "mapped_program_slug": "competition-event",
        "default_participants": 100,
    },
    "satforge-uae-2026": {
        "audience_groups": ["uni", "org"],
        "age_groups": ["University", "Graduates"],
        "mapped_program_slug": "competition-event",
        "default_participants": 100,
    },
}


def _infer_case_study_mapping(cs: WebsiteCaseStudy) -> tuple[list[str], list[str], str, int]:
    preset = DEFAULT_CASE_STUDY_MAPPINGS.get((cs.slug or "").lower())
    if preset:
        return (
            list(preset["audience_groups"]),
            list(preset["age_groups"]),
            preset["mapped_program_slug"],
            preset["default_participants"],
        )
    text = f"{cs.slug} {cs.title} {cs.category} {cs.partner_name or ''}".lower()
    if "university" in text or "khalifa" in text or "uaeu" in text or "hct" in text:
        return ["uni", "org"], ["University", "Graduates"], "mission", 25
    if "camp" in text or "winter" in text or "summer" in text or "saaed" in text:
        return ["org", "school", "family"], ["6–11", "12–14", "15–18"], "shallow", 30
    if "challenge" in text or "competition" in text or "hackathon" in text:
        return ["school", "uni", "org"], ["12–14", "15–18", "University"], "competition-event", 100
    if "school" in text or "teacher" in text:
        return ["school"], ["6–11", "12–14", "15–18"], "shallow", 30
    return ["school", "uni", "org", "family"], ["12–14", "15–18"], "quick", 30


async def ensure_estimator_seeded(db: AsyncSession) -> None:
    """Populate default audiences, estimator programs, and empty case-study mappings."""
    existing_aud_rows = {
        row.slug: row
        for row in (await db.execute(select(WebsiteAudienceGroup))).scalars().all()
    }
    changed = False
    for aud in DEFAULT_AUDIENCES:
        if aud["slug"] not in existing_aud_rows:
            db.add(WebsiteAudienceGroup(**aud))
            changed = True
        else:
            row = existing_aud_rows[aud["slug"]]
            if not row.allowed_age_groups:
                row.allowed_age_groups = list(aud["allowed_age_groups"])
                changed = True

    existing_progs = {
        row[0]
        for row in (await db.execute(select(WebsiteEstimatorProgram.slug))).all()
    }
    if not existing_progs:
        for prog in DEFAULT_PROGRAMS:
            db.add(WebsiteEstimatorProgram(**prog))
            changed = True

    case_studies = (await db.execute(select(WebsiteCaseStudy))).scalars().all()
    if not existing_aud_rows or not existing_progs:
        for cs in case_studies:
            if not cs.audience_groups:
                groups, ages, mapped_prog, default_n = _infer_case_study_mapping(cs)
                cs.audience_groups = groups
                if not cs.age_groups:
                    cs.age_groups = ages
                if not cs.mapped_program_slug:
                    cs.mapped_program_slug = mapped_prog
                if not cs.default_participants:
                    cs.default_participants = default_n
                changed = True

    if changed:
        await db.commit()


async def generate_reference_code(db: AsyncSession) -> str:
    prefix = datetime.now(timezone.utc).strftime("SP-REQ-%y%m")
    for _ in range(10):
        candidate = f"{prefix}-{secrets.token_hex(2).upper()}"
        exists = await db.scalar(
            select(WebsiteLead.id).where(WebsiteLead.reference_code == candidate)
        )
        if not exists:
            return candidate
    return f"{prefix}-{secrets.token_hex(3).upper()}"


async def build_estimator_analytics(
    db: AsyncSession,
    days: int = 30,
    audience_slugs: list[str] | None = None,
) -> dict[str, Any]:
    since = datetime.now(timezone.utc) - timedelta(days=days)
    events = (
        await db.execute(
            select(WebsiteEstimatorEvent)
            .where(WebsiteEstimatorEvent.created_at >= since)
            .order_by(WebsiteEstimatorEvent.created_at.asc())
        )
    ).scalars().all()

    submitted_leads = (
        await db.execute(
            select(WebsiteLead).where(
                WebsiteLead.lead_type == "estimator",
                WebsiteLead.created_at >= since,
            )
        )
    ).scalars().all()

    stage_order = [
        ("flow_started", "Started Flow"),
        ("onboarding_completed", "Completed Onboarding"),
        ("estimate_viewed", "Viewed Estimate"),
        ("form_opened", "Opened Proposal / Call Form"),
        ("submitted", "Submitted Request"),
    ]
    stage_idx_map = {k: i for i, (k, _) in enumerate(stage_order)}
    by_session: dict[str, dict[str, Any]] = {}

    for ev in events:
        ev_idx = stage_idx_map.get(ev.event_type)
        rec = by_session.setdefault(
            ev.session_id,
            {
                "session_id": ev.session_id,
                "audience_slug": ev.audience_slug,
                "program_slug": ev.program_slug,
                "participants": ev.participants,
                "age_group": ev.age_group,
                "cohorts": ev.cohorts,
                "request_mode": ev.request_mode,
                "max_stage_idx": 2 if ev.event_type == "program_configured" else 0,
                "last_stage": ev.event_type,
                "last_seen": ev.created_at,
                "submitted": False,
            },
        )
        if ev.audience_slug:
            rec["audience_slug"] = ev.audience_slug
        if ev.program_slug:
            rec["program_slug"] = ev.program_slug
        if ev.participants:
            rec["participants"] = ev.participants
        if ev.age_group:
            rec["age_group"] = ev.age_group
        if ev.cohorts:
            rec["cohorts"] = ev.cohorts
        if ev.request_mode:
            rec["request_mode"] = ev.request_mode
        meta = ev.metadata_json if isinstance(ev.metadata_json, dict) else {}
        if meta.get("case_study_slug"):
            rec["case_study_slug"] = str(meta["case_study_slug"])
        if meta.get("case_study_title"):
            rec["case_study_title"] = str(meta["case_study_title"])
        if ev_idx is not None and ev_idx > rec["max_stage_idx"]:
            rec["max_stage_idx"] = ev_idx
        if ev.created_at >= rec["last_seen"]:
            rec["last_seen"] = ev.created_at
            if ev.event_type != "program_configured":
                rec["last_stage"] = ev.event_type
        if ev.event_type == "submitted":
            rec["submitted"] = True
            rec["max_stage_idx"] = 4

    proposal_count = 0
    call_count = 0
    pipeline_value_aed = 0
    for lead in submitted_leads:
        if lead.request_mode == "call":
            call_count += 1
        else:
            proposal_count += 1
        if lead.estimated_total_aed:
            pipeline_value_aed += int(lead.estimated_total_aed)

        sid = lead.session_id or f"lead-{lead.id}"
        if sid in by_session:
            rec = by_session[sid]
            rec["submitted"] = True
            rec["max_stage_idx"] = 4
            rec["reference_code"] = lead.reference_code
            rec["goal_label"] = lead.goal_text or rec.get("goal_label")
            if lead.audience_slug:
                rec["audience_slug"] = lead.audience_slug
            if lead.program_slug:
                rec["program_slug"] = lead.program_slug
            if lead.participants:
                rec["participants"] = lead.participants
            if lead.age_group:
                rec["age_group"] = lead.age_group
            if lead.cohorts:
                rec["cohorts"] = lead.cohorts
            if lead.request_mode:
                rec["request_mode"] = lead.request_mode
            snap = lead.snapshot if isinstance(lead.snapshot, dict) else {}
            if snap.get("case_study_slug"):
                rec["case_study_slug"] = str(snap["case_study_slug"])
            if snap.get("case_study_title"):
                rec["case_study_title"] = str(snap["case_study_title"])
        else:
            snap = lead.snapshot if isinstance(lead.snapshot, dict) else {}
            by_session[sid] = {
                "session_id": sid,
                "audience_slug": lead.audience_slug,
                "goal_id": None,
                "goal_label": lead.goal_text,
                "program_slug": lead.program_slug,
                "case_study_slug": snap.get("case_study_slug"),
                "case_study_title": snap.get("case_study_title"),
                "participants": lead.participants,
                "age_group": lead.age_group,
                "cohorts": lead.cohorts or 1,
                "request_mode": lead.request_mode,
                "max_stage_idx": 4,
                "last_stage": "submitted",
                "last_seen": lead.created_at,
                "submitted": True,
                "reference_code": lead.reference_code,
            }

    for ev in events:
        if ev.goal_id and ev.session_id in by_session and not by_session[ev.session_id].get("goal_id"):
            by_session[ev.session_id]["goal_id"] = ev.goal_id

    if audience_slugs:
        allowed = set(audience_slugs)
        by_session = {
            sid: rec for sid, rec in by_session.items() if rec.get("audience_slug") in allowed
        }
        submitted_leads = [l for l in submitted_leads if l.audience_slug in allowed]
        proposal_count = sum(1 for l in submitted_leads if l.request_mode != "call")
        call_count = sum(1 for l in submitted_leads if l.request_mode == "call")
        pipeline_value_aed = sum(int(l.estimated_total_aed or 0) for l in submitted_leads)

    total_sessions = len(by_session)
    top_count = max(total_sessions, 1)
    stages = []
    for idx, (key, label) in enumerate(stage_order):
        cnt = sum(1 for rec in by_session.values() if rec["max_stage_idx"] >= idx)
        pct = min(100.0, round((cnt / top_count) * 100.0, 1)) if total_sessions > 0 else 0.0
        stages.append(
            {
                "stage": key,
                "label": label,
                "sessions": cnt,
                "conversion_pct": pct if idx > 0 else (100.0 if cnt > 0 else 0.0),
            }
        )

    audiences = (
        await db.execute(
            select(WebsiteAudienceGroup).order_by(WebsiteAudienceGroup.display_order.asc())
        )
    ).scalars().all()
    aud_titles = {a.slug: a.title for a in audiences}
    goal_titles: dict[str, str] = {}
    for a in audiences:
        for g in (a.goals or []):
            if isinstance(g, dict) and g.get("id") and g.get("title"):
                goal_titles[str(g["id"])] = str(g["title"])
    for rec in by_session.values():
        if rec.get("audience_slug"):
            aud_titles.setdefault(rec["audience_slug"], rec["audience_slug"].title())

    audience_breakdown = []
    for slug, title in aud_titles.items():
        if audience_slugs and slug not in audience_slugs:
            continue
        aud_recs = [r for r in by_session.values() if r.get("audience_slug") == slug]
        started = sum(1 for r in aud_recs if r["max_stage_idx"] >= 0)
        onboarded = sum(1 for r in aud_recs if r["max_stage_idx"] >= 1)
        viewed = sum(1 for r in aud_recs if r["max_stage_idx"] >= 2)
        opened = sum(1 for r in aud_recs if r["max_stage_idx"] >= 3)
        sub = sum(1 for r in aud_recs if r["max_stage_idx"] >= 4)
        drop_pct = round(((started - sub) / started) * 100.0, 1) if started > 0 else 0.0
        audience_breakdown.append(
            {
                "audience_slug": slug,
                "title": title,
                "started_sessions": started,
                "onboarding_completed_sessions": onboarded,
                "estimate_viewed_sessions": viewed,
                "form_opened_sessions": opened,
                "submitted_count": sub,
                "drop_off_pct": max(0.0, drop_pct),
            }
        )

    programs = (
        await db.execute(
            select(WebsiteEstimatorProgram).order_by(WebsiteEstimatorProgram.display_order.asc())
        )
    ).scalars().all()
    prog_names = {p.slug: p.name for p in programs}
    for rec in by_session.values():
        if rec.get("program_slug"):
            prog_names.setdefault(rec["program_slug"], rec["program_slug"])

    program_breakdown = []
    for p_slug, p_name in prog_names.items():
        p_recs = [r for r in by_session.values() if r.get("program_slug") == p_slug]
        if not p_recs:
            continue
        p_sub = sum(1 for r in p_recs if r["submitted"])
        parts = [r["participants"] for r in p_recs if r.get("participants")]
        cohs = [r["cohorts"] for r in p_recs if r.get("cohorts")]
        program_breakdown.append(
            {
                "program_slug": p_slug,
                "program_name": p_name,
                "sessions": len(p_recs),
                "submitted_count": p_sub,
                "avg_participants": round(sum(parts) / len(parts)) if parts else 0,
                "avg_cohorts": round(sum(cohs) / len(cohs), 1) if cohs else 1.0,
                "conversion_pct": round((p_sub / len(p_recs)) * 100.0, 1),
            }
        )
    program_breakdown.sort(key=lambda x: x["sessions"], reverse=True)

    age_counts: dict[str, dict[str, int]] = {}
    for rec in by_session.values():
        ag = rec.get("age_group")
        if not ag:
            continue
        parts = [p.strip() for p in str(ag).split(",") if p.strip()]
        for part in parts:
            entry = age_counts.setdefault(part, {"sessions": 0, "submitted_count": 0})
            entry["sessions"] += 1
            if rec["submitted"]:
                entry["submitted_count"] += 1
    age_group_breakdown = [
        {"label": k, "sessions": v["sessions"], "submitted_count": v["submitted_count"]}
        for k, v in sorted(age_counts.items(), key=lambda kv: kv[1]["sessions"], reverse=True)
    ]

    buckets_def = [
        ("Under 25", lambda n: n < 25),
        ("25–59", lambda n: 25 <= n <= 59),
        ("60–149", lambda n: 60 <= n <= 149),
        ("150+", lambda n: n >= 150),
    ]
    size_buckets = []
    all_parts: list[int] = []
    for b_label, pred in buckets_def:
        matched = [r for r in by_session.values() if r.get("participants") and pred(int(r["participants"]))]
        size_buckets.append(
            {
                "label": b_label,
                "sessions": len(matched),
                "submitted_count": sum(1 for r in matched if r["submitted"]),
            }
        )
    for rec in by_session.values():
        if rec.get("participants"):
            all_parts.append(int(rec["participants"]))

    browsing_cnt = sum(1 for r in by_session.values() if not r["submitted"])
    proposal_sess_cnt = sum(
        1 for r in by_session.values() if r["submitted"] and r.get("request_mode") != "call"
    )
    call_sess_cnt = sum(
        1 for r in by_session.values() if r["submitted"] and r.get("request_mode") == "call"
    )
    outcome_breakdown = [
        {"label": "Explored Only", "sessions": browsing_cnt, "submitted_count": 0},
        {"label": "Proposal Requested", "sessions": proposal_sess_cnt, "submitted_count": proposal_sess_cnt},
        {"label": "15-Min Call", "sessions": call_sess_cnt, "submitted_count": call_sess_cnt},
    ]

    sorted_sessions = sorted(by_session.values(), key=lambda r: r["last_seen"], reverse=True)
    selection_log = [
        {
            "session_id": rec["session_id"],
            "audience_slug": rec.get("audience_slug"),
            "audience_title": aud_titles.get(rec["audience_slug"], rec.get("audience_slug"))
            if rec.get("audience_slug")
            else None,
            "goal_label": rec.get("goal_label") or goal_titles.get(str(rec.get("goal_id") or "")),
            "program_slug": rec.get("program_slug"),
            "program_name": prog_names.get(rec["program_slug"], rec.get("program_slug"))
            if rec.get("program_slug")
            else None,
            "case_study_slug": rec.get("case_study_slug"),
            "case_study_title": rec.get("case_study_title"),
            "participants": rec.get("participants"),
            "cohorts": rec.get("cohorts"),
            "age_group": rec.get("age_group"),
            "request_mode": rec.get("request_mode"),
            "submitted": bool(rec.get("submitted")),
            "reference_code": rec.get("reference_code"),
            "last_seen": rec["last_seen"].isoformat(),
        }
        for rec in sorted_sessions[:100]
    ]

    unconverted = [
        {
            "session_id": rec["session_id"],
            "audience_slug": rec["audience_slug"],
            "program_slug": rec["program_slug"],
            "participants": rec["participants"],
            "last_stage": rec["last_stage"],
            "last_seen": rec["last_seen"].isoformat(),
        }
        for rec in sorted_sessions
        if not rec["submitted"]
    ][:15]

    return {
        "days": days,
        "stages": stages,
        "audience_breakdown": audience_breakdown,
        "program_breakdown": program_breakdown,
        "age_group_breakdown": age_group_breakdown,
        "size_buckets": size_buckets,
        "outcome_breakdown": outcome_breakdown,
        "selection_log": selection_log,
        "summary": {
            "total_sessions": total_sessions,
            "total_submitted": len(submitted_leads),
            "proposal_count": proposal_count,
            "call_count": call_count,
            "pipeline_value_aed": pipeline_value_aed,
            "avg_participants": round(sum(all_parts) / len(all_parts)) if all_parts else 0,
        },
        "recent_unconverted": unconverted,
    }


def _fmt_aed(val: int | None) -> str:
    if val is None or val == 0:
        return "Custom quote"
    return f"AED {val:,}"


def render_estimate_request_pdf(payload: dict[str, Any]) -> bytes:
    """Render an official A4 SpacePoint estimate request sheet on Portal Letterhead."""
    buffer = io.BytesIO()
    doc = SimpleDocTemplate(
        buffer,
        pagesize=A4,
        leftMargin=18 * mm,
        rightMargin=18 * mm,
        topMargin=TOP_MARGIN,
        bottomMargin=BOTTOM_MARGIN,
        title=f"SpacePoint Estimate {payload.get('reference_code') or ''}".strip(),
    )

    styles = getSampleStyleSheet()
    title_style = ParagraphStyle(
        "EstTitle",
        parent=styles["Heading1"],
        fontName="Helvetica-Bold",
        fontSize=16,
        leading=20,
        textColor=colors.HexColor("#231134"),
        spaceAfter=4,
    )
    subtitle_style = ParagraphStyle(
        "EstSubtitle",
        parent=styles["Normal"],
        fontName="Helvetica",
        fontSize=9.5,
        leading=13,
        textColor=colors.HexColor("#52525B"),
        spaceAfter=12,
    )
    section_style = ParagraphStyle(
        "EstSection",
        parent=styles["Heading3"],
        fontName="Helvetica-Bold",
        fontSize=10.5,
        leading=14,
        textColor=colors.HexColor("#231134"),
        spaceBefore=10,
        spaceAfter=6,
    )
    cell_label = ParagraphStyle(
        "EstCellLabel",
        parent=styles["Normal"],
        fontName="Helvetica-Bold",
        fontSize=9,
        leading=12,
        textColor=colors.HexColor("#333338"),
    )
    cell_val = ParagraphStyle(
        "EstCellVal",
        parent=styles["Normal"],
        fontName="Helvetica",
        fontSize=9.5,
        leading=13,
        textColor=colors.HexColor("#222222"),
    )
    note_style = ParagraphStyle(
        "EstNote",
        parent=styles["Normal"],
        fontName="Helvetica",
        fontSize=8.5,
        leading=12,
        textColor=colors.HexColor("#52525B"),
    )

    ref_code = payload.get("reference_code") or "DRAFT-ESTIMATE"
    mode_label = (
        "15-Minute Scoping Call Request"
        if payload.get("request_mode") == "call"
        else "Official Program Quotation Request"
    )
    date_str = str(payload.get("created_at") or datetime.now(timezone.utc).strftime("%Y-%m-%d"))[:10]

    story = [
        Paragraph("SpacePoint Program Estimate &amp; Request Brief", title_style),
        Paragraph(
            f"Reference: <b>{ref_code}</b> &nbsp;&nbsp;|&nbsp;&nbsp; Type: <b>{mode_label}</b> &nbsp;&nbsp;|&nbsp;&nbsp; Date: <b>{date_str}</b>",
            subtitle_style,
        ),
    ]

    def _kv_table(rows: list[tuple[str, str]]) -> Table:
        data = [
            [Paragraph(html.escape(k), cell_label), Paragraph(html.escape(v or "—"), cell_val)]
            for k, v in rows
        ]
        tbl = Table(data, colWidths=[52 * mm, 122 * mm])
        tbl.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (0, -1), colors.HexColor("#F5F5F7")),
                    ("TEXTCOLOR", (0, 0), (-1, -1), colors.HexColor("#222222")),
                    ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#D0D0D5")),
                    ("VALIGN", (0, 0), (-1, -1), "TOP"),
                    ("LEFTPADDING", (0, 0), (-1, -1), 8),
                    ("RIGHTPADDING", (0, 0), (-1, -1), 8),
                    ("TOPPADDING", (0, 0), (-1, -1), 5),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
                ]
            )
        )
        return tbl

    if payload.get("contact_name") or payload.get("organization_name") or payload.get("email"):
        story.append(Paragraph("Contact &amp; Organization", section_style))
        story.append(
            _kv_table(
                [
                    ("Organization / Event Name", str(payload.get("organization_name") or "—")),
                    ("Primary Contact", str(payload.get("contact_name") or "—")),
                    ("Email", str(payload.get("email") or "—")),
                    ("Phone / WhatsApp", str(payload.get("phone") or "—")),
                ]
            )
        )

    story.append(Paragraph("Program Configuration &amp; Scope", section_style))
    story.append(
        _kv_table(
            [
                ("Audience Group", str(payload.get("audience_label") or "—")),
                ("Goal / Occasion", str(payload.get("goal_text") or "—")),
                ("Selected Program", str(payload.get("program_name") or "—")),
                ("Duration", str(payload.get("duration") or "—")),
                ("Participants", f"{payload.get('participants') or 0} participants"),
                ("Cohorts", f"{payload.get('cohorts') or 1} cohort(s)"),
                ("Age Group", str(payload.get("age_group") or "—")),
                ("Delivery Language", str(payload.get("language") or "—")),
                ("Location / Delivery", str(payload.get("location_pref") or "—")),
                ("Preferred Start / Schedule", f"{payload.get('preferred_start') or 'Flexible'} ({payload.get('schedule_pref') or 'TBD'})"),
            ]
        )
    )

    story.append(Paragraph("Commercial &amp; Resource Estimate", section_style))
    est_total = payload.get("estimated_total_aed")
    list_total = payload.get("estimated_list_total_aed")
    per_head = payload.get("per_participant_aed")
    kits = payload.get("kits_needed")
    instructors = payload.get("instructors_label") or "—"
    savings_line = "None (1 cohort standard list rate)"
    if list_total and est_total and list_total > est_total:
        savings_line = f"AED {list_total - est_total:,} off standard single-cohort list rate"

    story.append(
        _kv_table(
            [
                ("Estimated Program Fee", f"{_fmt_aed(est_total)} (excl. 5% UAE VAT)"),
                ("List Price Reference", _fmt_aed(list_total) if list_total else "—"),
                ("Multi-Cohort Savings", savings_line),
                ("Per Participant", _fmt_aed(per_head) if per_head else str(payload.get("basis") or "—")),
                ("CubeSat Kits Included", f"{kits} kits" if kits else "Included per program scope"),
                ("Instruction & Staffing", str(instructors)),
            ]
        )
    )

    story.append(Spacer(1, 10))
    story.append(
        Paragraph(
            "<b>Indicative Estimate Notice:</b> This document summarizes the options configured via the SpacePoint Program Estimator "
            "and is subject to venue confirmation, final cohort scheduling, and formal commercial proposal issuance. All prices exclude 5% UAE VAT.",
            note_style,
        )
    )

    doc.build(story, canvasmaker=LetterheadCanvas)
    return buffer.getvalue()
