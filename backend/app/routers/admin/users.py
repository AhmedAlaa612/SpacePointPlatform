"""Generic user management (PLAN §9.4) — not domain-specific, since the `users`
table is shared across all 8 roles.
"""

import base64
import csv
import io
import re
from datetime import date, datetime, timezone
from typing import List
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from fastapi.responses import StreamingResponse
from sqlalchemy import Date, String, and_, cast, exists, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.dependencies import require_admin
from app.db.session import get_db
from app.models.affiliation import Affiliation
from app.models.application import Application
from app.models.certificate import Certificate
from app.models.document import Document
from app.models.enums import CertificateType, UserRole
from app.models.id_card import IdCard
from app.models.internship import InternProfile, RoleRequest
from app.models.lms.author_profile import LmsAuthorProfile
from app.models.inventory.city import City
from app.models.instructors.applicant_profile import ApplicantProfile
from app.models.instructors.checklist import ChecklistModule
from app.models.instructors.instructor_document import InstructorDocument
from app.models.instructors.instructor_profile import InstructorProfile
from app.models.instructors.module_submission import ModuleSubmission
from app.models.instructors.payment import PaymentLetter
from app.models.instructors.presentation_submission import PresentationSubmission
from app.models.spine.contact import Contact
from app.models.spine.organization import Organization
from app.models.user import User
from app.schemas.documents import DossierItem, UserDossierOut
from app.schemas.instructors.instructor import IdCardOut
from app.schemas.pagination import DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE, PaginatedResponse, build_page, clamp_pagination
from app.schemas.user import UserCreate, UserOut, UserUpdate
from app.services.affiliations import affiliation_search_filter, load_affiliations_map
from app.services.documents.card_id import format_card_id
from app.services import storage, user as user_service
from app.services.countries import COUNTRY_NAMES
from app.services.documents.id_card import ensure_card_id, render_card_back_png, render_card_png
from app.services.documents.user_zip import (
    _normalize_category,
    build_multi_users_documents_zip,
    build_user_documents_zip,
)

router = APIRouter(prefix="/users", tags=["admin"])

_CERT_LABEL = {
    CertificateType.workshop_delivery: "Workshop Delivery Certificate",
    CertificateType.internship_completion: "Internship Completion Certificate",
    CertificateType.instructor_completion: "Instructor Completion Certificate",
}


def _intern_letter_status(ip: InternProfile | None) -> str | None:
    if ip is None:
        return None
    if ip.letter_signed_at is not None:
        return "signed"
    if ip.letter_path:
        return "unsigned"
    return "no_letter"


async def _attach_org_and_author(db: AsyncSession, user: User, row: UserOut) -> UserOut:
    row.card_id = format_card_id(user.card_number, user.roles) if user.card_number is not None else None
    if user.affiliation_id:
        aff = await db.get(Affiliation, user.affiliation_id)
        if aff:
            row.affiliation_id = aff.id
            row.affiliation_name = aff.name
    if "intern" in user.role_values or "leader" in user.role_values:
        ip = await db.get(InternProfile, user.id)
        if ip:
            row.intern_onboarded_at = ip.letter_date or (ip.created_at.date() if ip.created_at else None)
            row.intern_ref_number = ip.ref_number
            row.intern_duration_weeks = ip.duration_weeks
            row.intern_letter_status = _intern_letter_status(ip)
            if ip.work_city_id:
                city = await db.get(City, ip.work_city_id)
                if city:
                    row.intern_city_name = city.name
    if "lms_author" in user.role_values:
        ap = await db.get(LmsAuthorProfile, user.id)
        if ap:
            row.author_can_publish = ap.can_publish
            row.author_scope_all = ap.scope_all
    is_partner_member = "organization" in user.role_values or bool(getattr(user, "org_roles", None))
    org = (
        await db.execute(select(Organization).where(Organization.owner_user_id == user.id))
    ).scalars().first()
    if org is None and is_partner_member:
        if user.organization_id:
            org = await db.get(Organization, user.organization_id)
        if org is None and user.contact_id:
            contact = await db.get(Contact, user.contact_id)
            if contact and contact.organization_id:
                org = await db.get(Organization, contact.organization_id)
    if org is not None:
        row.organization_id = org.id
        row.organization_name = org.name_latin
        row.organization_name_arabic = org.name_arabic
        row.organization_type = org.org_type
        row.organization_country = org.country
        row.organization_city = org.city
        row.org_is_approved = org.is_approved
        row.org_can_publish_events = org.can_publish_events
        row.org_can_author_courses = org.can_author_courses
        row.org_can_publish_courses = org.can_publish_courses
        row.org_course_scope_all = org.course_scope_all
        row.org_allowed_course_ids = [str(cid) for cid in (org.allowed_course_ids or [])]
        row.org_quiz_scope = org.quiz_scope
        row.org_allowed_quiz_template_ids = [str(tid) for tid in (org.allowed_quiz_template_ids or [])]
        row.org_max_events = org.max_events
        row.org_max_programs = org.max_programs
        row.org_max_cohorts = org.max_cohorts
        row.org_max_students_per_cohort = org.max_students_per_cohort
        row.org_max_observers_per_cohort = org.max_observers_per_cohort
    return row


@router.post("", response_model=UserOut)
async def create_user(user_in: UserCreate, db: AsyncSession = Depends(get_db), current_user: User = Depends(require_admin)):
    user = await user_service.create_user(db, user_in)
    row = UserOut.model_validate(user)
    return await _attach_org_and_author(db, user, row)


async def _hydrate_users(db: AsyncSession, users: list[User]) -> list[UserOut]:
    if not users:
        return []

    user_ids = [u.id for u in users]
    contact_ids = [u.contact_id for u in users if u.contact_id]
    contacts = {
        c.id: c
        for c in (
            (await db.execute(select(Contact).where(Contact.id.in_(contact_ids)))).scalars().all()
            if contact_ids
            else []
        )
    }

    org_ids = {u.organization_id for u in users if u.organization_id}
    for c in contacts.values():
        if c.organization_id:
            org_ids.add(c.organization_id)

    org_filters = [Organization.owner_user_id.in_(user_ids)]
    if org_ids:
        org_filters.append(Organization.id.in_(org_ids))
    matched_orgs = (await db.execute(select(Organization).where(or_(*org_filters)))).scalars().all()
    orgs = {o.id: o for o in matched_orgs}
    orgs_by_owner = {o.owner_user_id: o for o in matched_orgs if o.owner_user_id}

    author_profiles = {
        p.user_id: p
        for p in (
            await db.execute(
                select(LmsAuthorProfile).where(LmsAuthorProfile.user_id.in_(user_ids))
            )
        ).scalars().all()
    }
    affiliation_ids = {u.affiliation_id for u in users if u.affiliation_id}
    affiliations = await load_affiliations_map(db, affiliation_ids)
    intern_profiles = {
        ip.user_id: ip
        for ip in (
            await db.execute(
                select(InternProfile).where(InternProfile.user_id.in_(user_ids))
            )
        ).scalars().all()
    }
    work_city_ids = {ip.work_city_id for ip in intern_profiles.values() if ip.work_city_id}
    work_cities = (
        {
            c.id: c
            for c in (await db.execute(select(City).where(City.id.in_(work_city_ids)))).scalars().all()
        }
        if work_city_ids
        else {}
    )

    out: list[UserOut] = []
    for user in users:
        contact = contacts.get(user.contact_id) if user.contact_id else None
        is_partner_member = "organization" in user.role_values or bool(getattr(user, "org_roles", None))
        org = orgs_by_owner.get(user.id)
        if org is None and is_partner_member:
            org = (
                (orgs.get(user.organization_id) if user.organization_id else None)
                or (orgs.get(contact.organization_id) if contact and contact.organization_id else None)
            )
        aff = affiliations.get(user.affiliation_id) if user.affiliation_id else None
        ip = intern_profiles.get(user.id)
        ap = author_profiles.get(user.id)
        row = UserOut.model_validate(user)
        row.grade = contact.grade if contact else None
        row.school_name = aff.name if aff else (org.name_latin if org else None)
        row.affiliation_id = aff.id if aff else None
        row.affiliation_name = aff.name if aff else None
        if ip is not None:
            row.intern_onboarded_at = ip.letter_date or (ip.created_at.date() if ip.created_at else None)
            row.intern_ref_number = ip.ref_number
            row.intern_duration_weeks = ip.duration_weeks
            row.intern_letter_status = _intern_letter_status(ip)
            city = work_cities.get(ip.work_city_id) if ip.work_city_id else None
            row.intern_city_name = city.name if city else None
        row.card_id = format_card_id(user.card_number, user.roles) if user.card_number is not None else None
        row.author_can_publish = ap.can_publish if ap else None
        row.author_scope_all = ap.scope_all if ap else None
        if org is not None:
            row.organization_id = org.id
            row.organization_name = org.name_latin
            row.organization_name_arabic = org.name_arabic
            row.organization_type = org.org_type
            row.organization_country = org.country
            row.organization_city = org.city
            row.org_is_approved = org.is_approved
            row.org_can_publish_events = org.can_publish_events
            row.org_can_author_courses = org.can_author_courses
            row.org_can_publish_courses = org.can_publish_courses
            row.org_course_scope_all = org.course_scope_all
            row.org_allowed_course_ids = [str(cid) for cid in (org.allowed_course_ids or [])]
            row.org_quiz_scope = org.quiz_scope
            row.org_allowed_quiz_template_ids = [str(tid) for tid in (org.allowed_quiz_template_ids or [])]
            row.org_max_events = org.max_events
            row.org_max_programs = org.max_programs
            row.org_max_cohorts = org.max_cohorts
            row.org_max_students_per_cohort = org.max_students_per_cohort
            row.org_max_observers_per_cohort = org.max_observers_per_cohort
        out.append(row)
    return out


_NO_INVITE_CODE_SENTINEL = "__none__"


def _build_view_role_filters(view: str, role: str | None) -> tuple[list, bool]:
    filters = []
    if view == "students":
        filters.append(User.roles.any(UserRole.student))
    elif view == "organizations":
        filters.append(User.roles.any(UserRole.organization))
    elif view == "staff":
        filters.append(~User.roles.any(UserRole.student))
        if role == "organization":
            filters.append(User.roles.any(UserRole.organization))
        else:
            filters.append(
                ~and_(func.cardinality(User.roles) == 1, User.roles.any(UserRole.organization))
            )

    if role and role != "all" and view != "students":
        try:
            role_enum = UserRole(role)
            filters.append(User.roles.any(role_enum))
        except ValueError:
            return [], True

    return filters, False


def _build_filtered_user_queries(
    *,
    view: str,
    role: str | None,
    q: str | None,
    affiliation_id: UUID | None = None,
    affiliation_ids: list[UUID] | None = None,
    affiliation: str | None = None,
    statuses: list[str] | None = None,
    countries: list[str] | None = None,
    invite_codes: list[str] | None = None,
    onboarded_from: date | None = None,
    onboarded_to: date | None = None,
    work_city_ids: list[UUID] | None = None,
    start_from: date | None = None,
    start_to: date | None = None,
    letter_statuses: list[str] | None = None,
    duration_weeks: list[int] | None = None,
):
    """Build SQL count + list statements shared by /paged and /export.csv.
    Returns `(count_stmt, list_stmt, empty_due_to_bad_role)`."""
    filters, bad_role = _build_view_role_filters(view, role)
    if bad_role:
        return None, None, True

    join_intern = bool(
        role == "intern"
        or onboarded_from is not None
        or onboarded_to is not None
        or work_city_ids
        or start_from is not None
        or start_to is not None
        or letter_statuses
        or duration_weeks
    )

    clean_aff_ids = list(dict.fromkeys([*(affiliation_ids or []), *([affiliation_id] if affiliation_id is not None else [])]))
    if clean_aff_ids:
        filters.append(User.affiliation_id.in_(clean_aff_ids))
    elif affiliation and affiliation.strip():
        aff_filt = affiliation_search_filter(affiliation)
        if aff_filt is not None:
            filters.append(
                exists(
                    select(1).where(
                        Affiliation.id == User.affiliation_id,
                        aff_filt,
                    )
                )
            )

    if statuses:
        clean_statuses = [s.strip().lower() for s in statuses if s and s.strip()]
        if clean_statuses:
            filters.append(func.lower(func.coalesce(User.status, "")).in_(clean_statuses))

    if countries:
        clean_countries = [c.strip().lower() for c in countries if c and c.strip()]
        if clean_countries:
            filters.append(func.lower(func.coalesce(User.country, "")).in_(clean_countries))

    if invite_codes:
        include_none = _NO_INVITE_CODE_SENTINEL in invite_codes
        real_codes = [c.strip().lower() for c in invite_codes if c and c.strip() and c != _NO_INVITE_CODE_SENTINEL]
        ic_clauses = []
        if include_none:
            ic_clauses.append(or_(User.invitation_code_used.is_(None), func.trim(User.invitation_code_used) == ""))
        if real_codes:
            ic_clauses.append(func.lower(func.coalesce(User.invitation_code_used, "")).in_(real_codes))
        if ic_clauses:
            filters.append(or_(*ic_clauses))

    onboarded_filter_expr = func.coalesce(
        InternProfile.letter_date,
        cast(InternProfile.created_at, Date),
    )
    onboarded_sort_expr = func.coalesce(
        InternProfile.letter_date,
        cast(InternProfile.created_at, Date),
        cast(User.created_at, Date),
    )
    if onboarded_from is not None:
        filters.append(onboarded_filter_expr >= onboarded_from)
    if onboarded_to is not None:
        filters.append(onboarded_filter_expr <= onboarded_to)

    if work_city_ids:
        filters.append(InternProfile.work_city_id.in_(work_city_ids))

    if start_from is not None:
        filters.append(InternProfile.start_date >= start_from)
    if start_to is not None:
        filters.append(InternProfile.start_date <= start_to)

    if letter_statuses:
        ls_clauses = []
        ls_set = {s.strip().lower() for s in letter_statuses if s}
        if "signed" in ls_set:
            ls_clauses.append(InternProfile.letter_signed_at.isnot(None))
        if "unsigned" in ls_set:
            ls_clauses.append(and_(InternProfile.letter_path.isnot(None), InternProfile.letter_signed_at.is_(None)))
        if "no_letter" in ls_set:
            ls_clauses.append(and_(InternProfile.letter_path.is_(None), InternProfile.letter_signed_at.is_(None)))
        if ls_clauses:
            filters.append(or_(*ls_clauses))

    if duration_weeks:
        filters.append(InternProfile.duration_weeks.in_(duration_weeks))

    if q and q.strip():
        needle = f"%{q.strip()}%"
        q_clauses = [
            User.full_name.ilike(needle),
            User.email.ilike(needle),
            exists(
                select(1).where(
                    Affiliation.id == User.affiliation_id,
                    or_(
                        Affiliation.name.ilike(needle),
                        Affiliation.normalized_name.ilike(needle),
                        cast(Affiliation.aliases, String).ilike(needle),
                    ),
                )
            ),
            exists(
                select(1).where(
                    or_(
                        Organization.id == User.organization_id,
                        Organization.owner_user_id == User.id,
                    ),
                    Organization.name_latin.ilike(needle),
                )
            ),
            exists(
                select(1)
                .select_from(Contact)
                .join(Organization, Organization.id == Contact.organization_id)
                .where(
                    Contact.id == User.contact_id,
                    Organization.name_latin.ilike(needle),
                )
            ),
        ]
        digits_match = re.findall(r"\d+", q.strip())
        if digits_match:
            raw_digits = digits_match[0]
            try:
                q_clauses.append(User.card_number == int(raw_digits))
            except ValueError:
                pass
            q_clauses.append(cast(User.card_number, String).ilike(f"%{raw_digits.lstrip('0') or '0'}%"))
        filters.append(or_(*q_clauses))

    if join_intern:
        count_stmt = select(func.count(User.id)).outerjoin(InternProfile, InternProfile.user_id == User.id)
        list_stmt = (
            select(User)
            .outerjoin(InternProfile, InternProfile.user_id == User.id)
            .order_by(onboarded_sort_expr.desc(), User.full_name.asc())
        )
    else:
        count_stmt = select(func.count(User.id))
        list_stmt = select(User).order_by(User.created_at.desc(), User.full_name.asc())

    if filters:
        count_stmt = count_stmt.where(*filters)
        list_stmt = list_stmt.where(*filters)

    return count_stmt, list_stmt, False


@router.get("/filter-options")
async def read_user_filter_options(
    view: str = Query(default="staff", pattern="^(staff|students|organizations|all)$"),
    role: str | None = Query(default=None),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_admin),
):
    """Return available filter values and counts scoped to the current Users view/role."""
    scope_filters, bad_role = _build_view_role_filters(view, role)
    if bad_role:
        return {
            "cities": [],
            "durations": [],
            "countries": [],
            "invite_codes": [],
            "no_invite_code_count": 0,
            "statuses": {"active": 0, "inactive": 0},
            "letter_statuses": {"signed": 0, "unsigned": 0, "no_letter": 0},
        }

    # Status counts (group by raw column to avoid asyncpg duplicate-bind GroupingError)
    status_stmt = select(User.status, func.count(User.id)).group_by(User.status)
    if scope_filters:
        status_stmt = status_stmt.where(*scope_filters)
    status_counts = {"active": 0, "inactive": 0}
    for st, cnt in (await db.execute(status_stmt)).all():
        key = (st or "active").strip().lower() or "active"
        status_counts[key] = status_counts.get(key, 0) + int(cnt)

    # Country counts
    country_expr = func.trim(User.country)
    country_stmt = (
        select(country_expr, func.count(User.id))
        .where(User.country.isnot(None), country_expr != "")
        .group_by(country_expr)
        .order_by(func.count(User.id).desc(), country_expr.asc())
    )
    if scope_filters:
        country_stmt = country_stmt.where(*scope_filters)
    countries = []
    for raw, cnt in (await db.execute(country_stmt)).all():
        val = (raw or "").strip()
        if not val:
            continue
        countries.append({
            "value": val,
            "label": COUNTRY_NAMES.get(val.upper(), val),
            "count": int(cnt),
        })

    # Invite code counts
    ic_expr = func.trim(User.invitation_code_used)
    ic_stmt = (
        select(ic_expr, func.count(User.id))
        .where(User.invitation_code_used.isnot(None), ic_expr != "")
        .group_by(ic_expr)
        .order_by(func.count(User.id).desc(), ic_expr.asc())
    )
    if scope_filters:
        ic_stmt = ic_stmt.where(*scope_filters)
    invite_codes = [
        {"code": (code or "").strip(), "count": int(cnt)}
        for code, cnt in (await db.execute(ic_stmt)).all()
        if code and code.strip()
    ]

    no_ic_stmt = select(func.count(User.id)).where(
        or_(User.invitation_code_used.is_(None), func.trim(User.invitation_code_used) == "")
    )
    if scope_filters:
        no_ic_stmt = no_ic_stmt.where(*scope_filters)
    no_invite_code_count = int((await db.execute(no_ic_stmt)).scalar() or 0)

    # Intern-specific facets (only computed when viewing interns)
    cities = []
    durations = []
    letter_statuses = {"signed": 0, "unsigned": 0, "no_letter": 0}
    if role == "intern" and view != "students":
        city_counts_stmt = (
            select(InternProfile.work_city_id, func.count(User.id))
            .select_from(User)
            .join(InternProfile, InternProfile.user_id == User.id)
            .where(InternProfile.work_city_id.isnot(None))
            .group_by(InternProfile.work_city_id)
        )
        if scope_filters:
            city_counts_stmt = city_counts_stmt.where(*scope_filters)
        city_counts = {cid: int(cnt) for cid, cnt in (await db.execute(city_counts_stmt)).all()}

        all_cities_stmt = select(City).order_by(City.country.asc(), City.name.asc())
        if city_counts:
            all_cities_stmt = all_cities_stmt.where(
                or_(City.is_active.is_(True), City.id.in_(list(city_counts.keys())))
            )
        else:
            all_cities_stmt = all_cities_stmt.where(City.is_active.is_(True))
        for c in (await db.execute(all_cities_stmt)).scalars().all():
            cities.append({
                "id": str(c.id),
                "name": c.name,
                "country": c.country,
                "count": city_counts.get(c.id, 0),
            })

        dur_stmt = (
            select(InternProfile.duration_weeks, func.count(User.id))
            .select_from(User)
            .join(InternProfile, InternProfile.user_id == User.id)
            .where(InternProfile.duration_weeks.isnot(None))
            .group_by(InternProfile.duration_weeks)
            .order_by(InternProfile.duration_weeks.asc())
        )
        if scope_filters:
            dur_stmt = dur_stmt.where(*scope_filters)
        durations = [{"weeks": int(w), "count": int(cnt)} for w, cnt in (await db.execute(dur_stmt)).all()]

        ls_stmt = (
            select(InternProfile.letter_path, InternProfile.letter_signed_at)
            .select_from(User)
            .outerjoin(InternProfile, InternProfile.user_id == User.id)
        )
        if scope_filters:
            ls_stmt = ls_stmt.where(*scope_filters)
        for path, signed_at in (await db.execute(ls_stmt)).all():
            if signed_at is not None:
                letter_statuses["signed"] += 1
            elif path:
                letter_statuses["unsigned"] += 1
            else:
                letter_statuses["no_letter"] += 1

    return {
        "cities": cities,
        "durations": durations,
        "countries": countries,
        "invite_codes": invite_codes,
        "no_invite_code_count": no_invite_code_count,
        "statuses": status_counts,
        "letter_statuses": letter_statuses,
    }


@router.get("/paged", response_model=PaginatedResponse[UserOut])
async def read_users_paged(
    view: str = Query(default="staff", pattern="^(staff|students|organizations|all)$"),
    role: str | None = Query(default=None),
    q: str | None = Query(default=None),
    affiliation_id: UUID | None = Query(default=None),
    affiliation_ids: list[UUID] | None = Query(default=None),
    affiliation: str | None = Query(default=None),
    statuses: list[str] | None = Query(default=None),
    countries: list[str] | None = Query(default=None),
    invite_codes: list[str] | None = Query(default=None),
    onboarded_from: date | None = Query(default=None),
    onboarded_to: date | None = Query(default=None),
    work_city_ids: list[UUID] | None = Query(default=None),
    start_from: date | None = Query(default=None),
    start_to: date | None = Query(default=None),
    letter_statuses: list[str] | None = Query(default=None),
    duration_weeks: list[int] | None = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=DEFAULT_PAGE_SIZE, ge=1, le=MAX_PAGE_SIZE),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_admin),
):
    """Server-paginated user directory — filters in SQL and only hydrates the visible page."""
    safe_page, safe_size, offset = clamp_pagination(page, page_size)
    count_stmt, list_stmt, bad_role = _build_filtered_user_queries(
        view=view,
        role=role,
        q=q,
        affiliation_id=affiliation_id,
        affiliation_ids=affiliation_ids,
        affiliation=affiliation,
        statuses=statuses,
        countries=countries,
        invite_codes=invite_codes,
        onboarded_from=onboarded_from,
        onboarded_to=onboarded_to,
        work_city_ids=work_city_ids,
        start_from=start_from,
        start_to=start_to,
        letter_statuses=letter_statuses,
        duration_weeks=duration_weeks,
    )
    if bad_role:
        return build_page([], total=0, page=safe_page, page_size=safe_size)

    total = int((await db.execute(count_stmt)).scalar() or 0)
    rows = (await db.execute(list_stmt.offset(offset).limit(safe_size))).scalars().all()
    hydrated = await _hydrate_users(db, list(rows))
    return build_page(hydrated, total=total, page=safe_page, page_size=safe_size)


def _csv_cell(val: object) -> str:
    """Neutralize spreadsheet formula injection (leading =, +, -, @, tab, CR)."""
    s = "" if val is None else str(val)
    if s and s[0] in ("=", "+", "-", "@", "\t", "\r"):
        return "'" + s
    return s


_EXPORT_DOC_URL_EXPIRES_IN = 60 * 60 * 24 * 7  # 7 days (max S3/R2/Supabase presign window)

_EXPORT_DOC_SPECS: list[tuple[str, str]] = [
    ("cv", "CV / Resume"),
    ("internship_letter", "Internship Letter"),
    ("contract", "Instructor Contract"),
    ("emirates_id", "Emirates ID"),
    ("passport", "Passport"),
    ("visa", "Visa"),
    ("clearance", "Police Clearance"),
    ("photo", "Photo"),
    ("certificates", "Certificates"),
]
_EXPORT_DOC_LABELS = dict(_EXPORT_DOC_SPECS)


async def _resolve_user_doc_links(
    db: AsyncSession,
    users: list[User],
    include_docs: list[str],
    expires_in: int = _EXPORT_DOC_URL_EXPIRES_IN,
) -> dict[UUID, dict[str, str]]:
    """Batch-resolve direct signed document URLs for a list of users."""
    if not users or not include_docs:
        return {}

    wanted = [k for k, _ in _EXPORT_DOC_SPECS if k in include_docs]
    if not wanted:
        return {}
    wanted_set = set(wanted)
    user_ids = [u.id for u in users]
    links: dict[UUID, dict[str, str]] = {uid: {} for uid in user_ids}

    vault_keys = wanted_set & {"cv", "emirates_id", "passport", "visa", "clearance", "photo"}
    vault_by_user: dict[UUID, dict[str, InstructorDocument]] = {}
    if vault_keys:
        v_rows = (
            await db.execute(
                select(InstructorDocument)
                .where(InstructorDocument.user_id.in_(user_ids))
                .order_by(InstructorDocument.uploaded_at.desc())
            )
        ).scalars().all()
        for doc in v_rows:
            cat = _normalize_category(doc.document_type or "other")
            if cat in ("clearance_1", "clearance_2"):
                cat = "clearance"
            if cat in vault_keys:
                bucket_map = vault_by_user.setdefault(doc.user_id, {})
                if cat not in bucket_map:
                    bucket_map[cat] = doc

    if "cv" in wanted_set:
        ap_map = {
            ap.user_id: ap
            for ap in (
                await db.execute(select(ApplicantProfile).where(ApplicantProfile.user_id.in_(user_ids)))
            ).scalars().all()
        }
        rr_rows = (
            await db.execute(
                select(RoleRequest)
                .where(RoleRequest.requester_user_id.in_(user_ids))
                .order_by(RoleRequest.created_at.desc())
            )
        ).scalars().all()
        rr_cv_by_user: dict[UUID, tuple[str | None, str | None]] = {}
        for rr in rr_rows:
            if rr.requester_user_id in rr_cv_by_user:
                continue
            details = rr.details or {}
            if details.get("cv_path") or details.get("cv_url"):
                rr_cv_by_user[rr.requester_user_id] = (details.get("cv_path"), details.get("cv_url"))

        emails = {(u.email or "").strip().lower() for u in users if u.email}
        app_cv_by_email: dict[str, tuple[str | None, str | None]] = {}
        if emails:
            app_rows = (
                await db.execute(
                    select(Application)
                    .where(func.lower(Application.email).in_(emails))
                    .order_by(Application.created_at.desc())
                )
            ).scalars().all()
            for app_row in app_rows:
                em = (app_row.email or "").strip().lower()
                if em and em not in app_cv_by_email and (app_row.cv_path or app_row.cv_url):
                    app_cv_by_email[em] = (app_row.cv_path, app_row.cv_url)

        for u in users:
            url = None
            rr_cv = rr_cv_by_user.get(u.id)
            if rr_cv:
                url = await storage.resolve_url("cvs", rr_cv[0], rr_cv[1], expires_in=expires_in)
            if not url:
                ap = ap_map.get(u.id)
                if ap and ap.cv_path:
                    url = await storage.resolve_url("cvs", ap.cv_path, None, expires_in=expires_in)
            if not url and u.email:
                app_cv = app_cv_by_email.get(u.email.strip().lower())
                if app_cv:
                    url = await storage.resolve_url("cvs", app_cv[0], app_cv[1], expires_in=expires_in)
            if not url:
                v_cv = vault_by_user.get(u.id, {}).get("cv")
                if v_cv:
                    url = await storage.resolve_url(v_cv.bucket, v_cv.file_path, v_cv.file_url, expires_in=expires_in)
            if url:
                links[u.id]["cv"] = url

    if "internship_letter" in wanted_set:
        ip_rows = (
            await db.execute(select(InternProfile).where(InternProfile.user_id.in_(user_ids)))
        ).scalars().all()
        for ip in ip_rows:
            path = ip.signed_letter_path or ip.letter_path
            if path:
                url = await storage.resolve_url("internship-letters", path, None, expires_in=expires_in)
                if url:
                    links[ip.user_id]["internship_letter"] = url

    if "contract" in wanted_set:
        prof_rows = (
            await db.execute(select(InstructorProfile).where(InstructorProfile.user_id.in_(user_ids)))
        ).scalars().all()
        for prof in prof_rows:
            path = prof.signed_contract_path or prof.contract_path
            fallback = prof.signed_contract_url or prof.contract_url
            if path or fallback:
                url = await storage.resolve_url("contracts", path, fallback, expires_in=expires_in)
                if url:
                    links[prof.user_id]["contract"] = url

    for vkey in vault_keys - {"cv"}:
        for u in users:
            doc = vault_by_user.get(u.id, {}).get(vkey)
            if doc:
                url = await storage.resolve_url(doc.bucket, doc.file_path, doc.file_url, expires_in=expires_in)
                if url:
                    links[u.id][vkey] = url

    if "certificates" in wanted_set:
        cert_rows = (
            await db.execute(
                select(Certificate)
                .where(Certificate.user_id.in_(user_ids))
                .order_by(Certificate.generated_at.desc())
            )
        ).scalars().all()
        seen_cert: set[UUID] = set()
        for cert in cert_rows:
            if cert.user_id in seen_cert:
                continue
            url = await storage.resolve_url(cert.bucket, cert.file_path, cert.file_url, expires_in=expires_in)
            if url:
                seen_cert.add(cert.user_id)
                links[cert.user_id]["certificates"] = url

    return links


async def _collect_users_export_data(
    db: AsyncSession,
    *,
    view: str,
    role: str | None,
    q: str | None,
    affiliation_id: UUID | None,
    affiliation_ids: list[UUID] | None,
    affiliation: str | None,
    statuses: list[str] | None,
    countries: list[str] | None,
    invite_codes: list[str] | None,
    onboarded_from: date | None,
    onboarded_to: date | None,
    work_city_ids: list[UUID] | None,
    start_from: date | None,
    start_to: date | None,
    letter_statuses: list[str] | None,
    duration_weeks: list[int] | None,
    include_docs: list[str] | None = None,
) -> tuple[str, list[str], list[list[object]], str, set[int]]:
    """Return `(sheet_name, headers, rows, base_filename, hyperlink_col_indices)` for CSV and Excel exports."""
    _, list_stmt, bad_role = _build_filtered_user_queries(
        view=view,
        role=role,
        q=q,
        affiliation_id=affiliation_id,
        affiliation_ids=affiliation_ids,
        affiliation=affiliation,
        statuses=statuses,
        countries=countries,
        invite_codes=invite_codes,
        onboarded_from=onboarded_from,
        onboarded_to=onboarded_to,
        work_city_ids=work_city_ids,
        start_from=start_from,
        start_to=start_to,
        letter_statuses=letter_statuses,
        duration_weeks=duration_weeks,
    )
    users = [] if bad_role else list((await db.execute(list_stmt)).scalars().all())
    user_ids = [u.id for u in users]
    aff_map = await load_affiliations_map(db, {u.affiliation_id for u in users if u.affiliation_id})

    selected_doc_keys = [k for k, _ in _EXPORT_DOC_SPECS if include_docs and k in include_docs]
    doc_links = await _resolve_user_doc_links(db, users, selected_doc_keys) if selected_doc_keys else {}

    if role == "intern":
        ip_map = (
            {
                ip.user_id: ip
                for ip in (
                    await db.execute(select(InternProfile).where(InternProfile.user_id.in_(user_ids)))
                ).scalars().all()
            }
            if user_ids
            else {}
        )
        city_ids = {ip.work_city_id for ip in ip_map.values() if ip.work_city_id}
        city_map = (
            {
                c.id: c.name
                for c in (await db.execute(select(City).where(City.id.in_(city_ids)))).scalars().all()
            }
            if city_ids
            else {}
        )
        headers = [
            "Full Name",
            "Email",
            "Phone",
            "Country",
            "Affiliation",
            "University ID",
            "Ref Number",
            "Department",
            "Work City",
            "Start Date",
            "Duration (Weeks)",
            "Hours/Week",
            "Accepted / Letter Date",
            "Letter Status",
            "Signed Date",
            "Status",
            "Invite Code Used",
            "Card ID",
        ]
        doc_start_idx = len(headers)
        headers.extend(_EXPORT_DOC_LABELS[k] for k in selected_doc_keys)
        link_cols = set(range(doc_start_idx, len(headers)))
        rows: list[list[object]] = []
        for u in users:
            aff = aff_map.get(u.affiliation_id) if u.affiliation_id else None
            ip = ip_map.get(u.id)
            accepted_date = (
                ip.letter_date.isoformat()
                if ip and ip.letter_date
                else (ip.created_at.date().isoformat() if ip and ip.created_at else "")
            )
            ls = _intern_letter_status(ip)
            ls_label = {"signed": "Signed", "unsigned": "Awaiting signature", "no_letter": "No letter"}.get(ls or "", "")
            u_links = doc_links.get(u.id, {})
            rows.append([
                u.full_name,
                u.email,
                u.phone or "",
                COUNTRY_NAMES.get((u.country or "").upper(), u.country or ""),
                aff.name if aff else "",
                ip.university_id_number if ip and ip.university_id_number else u.student_id or "",
                ip.ref_number if ip and ip.ref_number else "",
                ip.department if ip and ip.department else "",
                city_map.get(ip.work_city_id, "") if ip and ip.work_city_id else "",
                ip.start_date.isoformat() if ip and ip.start_date else "",
                ip.duration_weeks if ip and ip.duration_weeks is not None else "",
                ip.hours_per_week if ip and ip.hours_per_week is not None else "",
                accepted_date,
                ls_label,
                ip.letter_signed_at.date().isoformat() if ip and ip.letter_signed_at else "",
                u.status or "",
                u.invitation_code_used or "",
                format_card_id(u.card_number, u.roles) if u.card_number is not None else "",
                *(u_links.get(k, "") for k in selected_doc_keys),
            ])
        return "Interns", headers, rows, "interns_export", link_cols

    headers = [
        "Full Name",
        "Email",
        "Phone",
        "Roles",
        "Affiliation",
        "Status",
        "Country",
        "Invite Code Used",
        "Created At",
        "Card ID",
    ]
    doc_start_idx = len(headers)
    headers.extend(_EXPORT_DOC_LABELS[k] for k in selected_doc_keys)
    link_cols = set(range(doc_start_idx, len(headers)))
    rows = []
    for u in users:
        aff = aff_map.get(u.affiliation_id) if u.affiliation_id else None
        u_links = doc_links.get(u.id, {})
        rows.append([
            u.full_name,
            u.email,
            u.phone or "",
            ", ".join(u.role_values),
            aff.name if aff else "",
            u.status or "",
            COUNTRY_NAMES.get((u.country or "").upper(), u.country or ""),
            u.invitation_code_used or "",
            u.created_at.date().isoformat() if u.created_at else "",
            format_card_id(u.card_number, u.roles) if u.card_number is not None else "",
            *(u_links.get(k, "") for k in selected_doc_keys),
        ])
    return "Users", headers, rows, "users_export", link_cols


@router.get("/export.xlsx")
async def export_users_xlsx(
    view: str = Query(default="staff", pattern="^(staff|students|organizations|all)$"),
    role: str | None = Query(default=None),
    q: str | None = Query(default=None),
    affiliation_id: UUID | None = Query(default=None),
    affiliation_ids: list[UUID] | None = Query(default=None),
    affiliation: str | None = Query(default=None),
    statuses: list[str] | None = Query(default=None),
    countries: list[str] | None = Query(default=None),
    invite_codes: list[str] | None = Query(default=None),
    onboarded_from: date | None = Query(default=None),
    onboarded_to: date | None = Query(default=None),
    work_city_ids: list[UUID] | None = Query(default=None),
    start_from: date | None = Query(default=None),
    start_to: date | None = Query(default=None),
    letter_statuses: list[str] | None = Query(default=None),
    duration_weeks: list[int] | None = Query(default=None),
    include_docs: list[str] | None = Query(default=None),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_admin),
):
    """Export the currently filtered Users list as a styled Excel (.xlsx) workbook."""
    import openpyxl
    from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
    from openpyxl.utils import get_column_letter

    sheet_name, headers, rows, base_filename, link_cols = await _collect_users_export_data(
        db,
        view=view,
        role=role,
        q=q,
        affiliation_id=affiliation_id,
        affiliation_ids=affiliation_ids,
        affiliation=affiliation,
        statuses=statuses,
        countries=countries,
        invite_codes=invite_codes,
        onboarded_from=onboarded_from,
        onboarded_to=onboarded_to,
        work_city_ids=work_city_ids,
        start_from=start_from,
        start_to=start_to,
        letter_statuses=letter_statuses,
        duration_weeks=duration_weeks,
        include_docs=include_docs,
    )

    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = sheet_name

    header_fill = PatternFill(start_color="231134", end_color="231134", fill_type="solid")
    header_font = Font(name="Calibri", size=11, bold=True, color="FFFFFF")
    stripe_fill = PatternFill(start_color="F8F7FB", end_color="F8F7FB", fill_type="solid")
    body_font = Font(name="Calibri", size=11, color="111827")
    link_font = Font(name="Calibri", size=11, color="2563EB", underline="single")
    thin_side = Side(style="thin", color="E2E8F0")
    row_border = Border(bottom=thin_side)

    ws.append(headers)
    for cell in ws[1]:
        cell.fill = header_fill
        cell.font = header_font
        cell.alignment = Alignment(vertical="center", horizontal="left")
    ws.row_dimensions[1].height = 26

    for idx, row_vals in enumerate(rows, start=2):
        safe_row = [
            val if isinstance(val, (int, float)) else _csv_cell(val)
            for val in row_vals
        ]
        ws.append(safe_row)
        use_stripe = idx % 2 == 1
        for col_zero_idx, cell in enumerate(ws[idx]):
            cell.alignment = Alignment(vertical="center")
            cell.border = row_border
            if use_stripe:
                cell.fill = stripe_fill
            raw_val = row_vals[col_zero_idx]
            if col_zero_idx in link_cols and isinstance(raw_val, str) and raw_val.startswith(("http://", "https://")):
                cell.value = raw_val
                cell.hyperlink = raw_val
                cell.font = link_font
            else:
                cell.font = body_font
        ws.row_dimensions[idx].height = 20

    # Auto-size columns with sensible min/max bounds
    for col_idx, header in enumerate(headers, start=1):
        max_len = len(header)
        for row_vals in rows:
            val = row_vals[col_idx - 1]
            if val is not None:
                max_len = max(max_len, len(str(val)))
        ws.column_dimensions[get_column_letter(col_idx)].width = max(12, min(max_len + 4, 48))

    ws.freeze_panes = "A2"
    ws.auto_filter.ref = ws.dimensions

    out = io.BytesIO()
    wb.save(out)
    out.seek(0)
    return StreamingResponse(
        iter([out.getvalue()]),
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{base_filename}.xlsx"'},
    )


@router.get("/documents/export.zip")
async def export_filtered_users_documents_zip(
    view: str = Query(default="staff", pattern="^(staff|students|organizations|all)$"),
    role: str | None = Query(default=None),
    q: str | None = Query(default=None),
    affiliation_id: UUID | None = Query(default=None),
    affiliation_ids: list[UUID] | None = Query(default=None),
    affiliation: str | None = Query(default=None),
    statuses: list[str] | None = Query(default=None),
    countries: list[str] | None = Query(default=None),
    invite_codes: list[str] | None = Query(default=None),
    onboarded_from: date | None = Query(default=None),
    onboarded_to: date | None = Query(default=None),
    work_city_ids: list[UUID] | None = Query(default=None),
    start_from: date | None = Query(default=None),
    start_to: date | None = Query(default=None),
    letter_statuses: list[str] | None = Query(default=None),
    duration_weeks: list[int] | None = Query(default=None),
    include_docs: list[str] | None = Query(default=None),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_admin),
):
    """Download selected documents for all currently filtered Users as a single ZIP archive."""
    _, list_stmt, bad_role = _build_filtered_user_queries(
        view=view,
        role=role,
        q=q,
        affiliation_id=affiliation_id,
        affiliation_ids=affiliation_ids,
        affiliation=affiliation,
        statuses=statuses,
        countries=countries,
        invite_codes=invite_codes,
        onboarded_from=onboarded_from,
        onboarded_to=onboarded_to,
        work_city_ids=work_city_ids,
        start_from=start_from,
        start_to=start_to,
        letter_statuses=letter_statuses,
        duration_weeks=duration_weeks,
    )
    users = [] if bad_role else list((await db.execute(list_stmt)).scalars().all())
    if not users:
        raise HTTPException(status_code=404, detail="No matching users found for the current filters.")

    selected_doc_keys = [k for k, _ in _EXPORT_DOC_SPECS if include_docs and k in include_docs]
    zip_bytes, zip_filename = await build_multi_users_documents_zip(
        user_ids=[u.id for u in users],
        db=db,
        include_generated=True,
        document_types=selected_doc_keys or None,
        filename_prefix="interns_documents" if role == "intern" else "users_documents",
    )
    return Response(
        content=zip_bytes,
        media_type="application/zip",
        headers={"Content-Disposition": f'attachment; filename="{zip_filename}"'},
    )


@router.post("/interns/send-doc-reminders")
async def send_filtered_interns_doc_reminders(
    view: str = Query(default="staff", pattern="^(staff|students|organizations|all)$"),
    q: str | None = Query(default=None),
    affiliation_id: UUID | None = Query(default=None),
    affiliation_ids: list[UUID] | None = Query(default=None),
    affiliation: str | None = Query(default=None),
    statuses: list[str] | None = Query(default=None),
    countries: list[str] | None = Query(default=None),
    invite_codes: list[str] | None = Query(default=None),
    onboarded_from: date | None = Query(default=None),
    onboarded_to: date | None = Query(default=None),
    work_city_ids: list[UUID] | None = Query(default=None),
    start_from: date | None = Query(default=None),
    start_to: date | None = Query(default=None),
    letter_statuses: list[str] | None = Query(default=None),
    duration_weeks: list[int] | None = Query(default=None),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_admin),
):
    """Send personalized email + in-app reminders to active filtered interns
    who still have an unsigned internship letter, missing CV, or missing required vault docs."""
    from app.services.internship.doc_reminders import send_intern_docs_reminders

    _, list_stmt, bad_role = _build_filtered_user_queries(
        view=view,
        role="intern",
        q=q,
        affiliation_id=affiliation_id,
        affiliation_ids=affiliation_ids,
        affiliation=affiliation,
        statuses=statuses or ["active"],
        countries=countries,
        invite_codes=invite_codes,
        onboarded_from=onboarded_from,
        onboarded_to=onboarded_to,
        work_city_ids=work_city_ids,
        start_from=start_from,
        start_to=start_to,
        letter_statuses=letter_statuses,
        duration_weeks=duration_weeks,
    )
    users = [] if bad_role else list((await db.execute(list_stmt)).scalars().all())
    if not users:
        return {"sent_count": 0, "skipped_count": 0, "failed_count": 0, "total_checked": 0}

    summary = await send_intern_docs_reminders(db, users)
    await db.commit()
    return summary


@router.get("/export.csv")
async def export_users_csv(
    view: str = Query(default="staff", pattern="^(staff|students|organizations|all)$"),
    role: str | None = Query(default=None),
    q: str | None = Query(default=None),
    affiliation_id: UUID | None = Query(default=None),
    affiliation_ids: list[UUID] | None = Query(default=None),
    affiliation: str | None = Query(default=None),
    statuses: list[str] | None = Query(default=None),
    countries: list[str] | None = Query(default=None),
    invite_codes: list[str] | None = Query(default=None),
    onboarded_from: date | None = Query(default=None),
    onboarded_to: date | None = Query(default=None),
    work_city_ids: list[UUID] | None = Query(default=None),
    start_from: date | None = Query(default=None),
    start_to: date | None = Query(default=None),
    letter_statuses: list[str] | None = Query(default=None),
    duration_weeks: list[int] | None = Query(default=None),
    include_docs: list[str] | None = Query(default=None),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_admin),
):
    """Export the currently filtered Users list as UTF-8 CSV (with BOM for Excel).
    When role='intern', includes internship-specific confirmation columns."""
    _, headers, rows, base_filename, _ = await _collect_users_export_data(
        db,
        view=view,
        role=role,
        q=q,
        affiliation_id=affiliation_id,
        affiliation_ids=affiliation_ids,
        affiliation=affiliation,
        statuses=statuses,
        countries=countries,
        invite_codes=invite_codes,
        onboarded_from=onboarded_from,
        onboarded_to=onboarded_to,
        work_city_ids=work_city_ids,
        start_from=start_from,
        start_to=start_to,
        letter_statuses=letter_statuses,
        duration_weeks=duration_weeks,
        include_docs=include_docs,
    )

    buf = io.StringIO()
    buf.write("\ufeff")
    writer = csv.writer(buf)
    writer.writerow(headers)
    for row_vals in rows:
        writer.writerow([_csv_cell(v) for v in row_vals])

    buf.seek(0)
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{base_filename}.csv"'},
    )


@router.get("", response_model=List[UserOut])
async def read_users(db: AsyncSession = Depends(get_db), current_user: User = Depends(require_admin)):
    """Every account, with the school and grade behind each one."""
    users = list(await user_service.get_users(db))
    return await _hydrate_users(db, users)


@router.patch("/{id}", response_model=UserOut)
async def update_user(id: UUID, user_in: UserUpdate, db: AsyncSession = Depends(get_db), current_user: User = Depends(require_admin)):
    user = await user_service.update_user(db, id, user_in, actor_user_id=current_user.id)
    row = UserOut.model_validate(user)
    return await _attach_org_and_author(db, user, row)


@router.delete("/{id}")
async def delete_user(id: UUID, db: AsyncSession = Depends(get_db), current_user: User = Depends(require_admin)):
    target = await user_service.get_user_by_id(db, id)
    if settings.is_test_email(target.email) and "admin" not in target.role_values:
        from app.services.test_account_cleanup import cascade_delete_test_account
        return await cascade_delete_test_account(db, user_id=id)
    return await user_service.delete_user(db, id)


@router.post("/{id}/reset-link")
async def generate_user_password_reset_link(
    id: UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_admin),
):
    """Generates a direct password-set/reset link for a user account (valid for 7 days)."""
    from datetime import timedelta
    from app.core.config import settings
    from app.core.security import create_password_set_token

    target = await db.get(User, id)
    if not target:
        raise HTTPException(status_code=404, detail="User not found")
    token = create_password_set_token(target.id, expires_delta=timedelta(days=7))
    base = (settings.FRONTEND_URL or "http://localhost:5173").rstrip("/")
    return {
        "user_id": str(target.id),
        "email": target.email,
        "reset_url": f"{base}/set-password?token={token}",
    }


@router.get("/{id}/documents", response_model=UserDossierOut)
async def get_user_dossier(id: UUID, db: AsyncSession = Depends(get_db), current_user: User = Depends(require_admin)):
    """Everything on file for one person, across every domain — the admin
    "all documents for this user" dossier (PIVOT_HANDOFF §Phase 5)."""
    target = (await db.execute(select(User).where(User.id == id))).scalars().first()
    if not target:
        raise HTTPException(status_code=404, detail="User not found")

    items: list[DossierItem] = []

    for d in (await db.execute(select(Document).where(Document.user_id == id))).scalars().all():
        items.append(DossierItem(
            category="Documents", label=d.label, date=d.generated_at,
            url=await storage.resolve_url(d.bucket, d.file_path, d.file_url),
            id=d.id,
        ))

    for c in (await db.execute(select(Certificate).where(Certificate.user_id == id))).scalars().all():
        items.append(DossierItem(
            category="Certificates",
            label=_CERT_LABEL.get(c.type, str(c.type)),
            date=c.generated_at,
            url=await storage.resolve_url(c.bucket, c.file_path, c.file_url),
            meta=c.workshop_name,
            id=c.id,
        ))

    for v in (await db.execute(select(InstructorDocument).where(InstructorDocument.user_id == id))).scalars().all():
        items.append(DossierItem(
            category="Personal Vault", label=v.document_type, date=v.uploaded_at,
            url=await storage.resolve_url(v.bucket, v.file_path, v.file_url),
        ))

    subs = (await db.execute(
        select(ModuleSubmission, ChecklistModule.title)
        .join(ChecklistModule, ChecklistModule.id == ModuleSubmission.module_id)
        .where(ModuleSubmission.user_id == id)
    )).all()
    for sub, module_title in subs:
        items.append(DossierItem(
            category="Module Submissions",
            label=f"{module_title} — {sub.original_filename or 'submission'}",
            date=sub.submitted_at,
            url=await storage.resolve_url(sub.bucket, sub.file_path, sub.file_url),
            meta=sub.status.value if hasattr(sub.status, "value") else str(sub.status),
        ))

    pres = (await db.execute(select(PresentationSubmission).where(PresentationSubmission.user_id == id))).scalars().first()
    if pres:
        items.append(DossierItem(
            category="Applicant Pipeline", label="Presentation Submission", date=pres.submitted_at, url=pres.video_link,
        ))

    applicant_profile = (await db.execute(select(ApplicantProfile).where(ApplicantProfile.user_id == id))).scalars().first()
    if applicant_profile:
        residence_city = (
            await db.get(City, applicant_profile.city_of_residence_id)
        ) if applicant_profile.city_of_residence_id else None
        items.append(DossierItem(
            category="Applicant Pipeline",
            label="Applicant Profile",
            meta=f"{residence_city.name if residence_city else ''} "
                 f"{COUNTRY_NAMES.get(applicant_profile.country, applicant_profile.country or '')}".strip() or None,
        ))

    seen_cv_keys: set[str] = set()
    app_row = (await db.execute(
        select(Application).where(func.lower(Application.email) == (target.email or "").strip().lower()).order_by(Application.created_at.desc())
    )).scalars().first()
    if app_row and (app_row.cv_url or app_row.cv_path):
        seen_cv_keys.add(app_row.cv_path or app_row.cv_url or "")
        items.append(DossierItem(
            category="Applicant Pipeline", label="CV / Resume", date=app_row.created_at,
            url=await storage.resolve_url("cvs", app_row.cv_path, app_row.cv_url),
        ))

    if applicant_profile and applicant_profile.cv_path and applicant_profile.cv_path not in seen_cv_keys:
        seen_cv_keys.add(applicant_profile.cv_path)
        items.append(DossierItem(
            category="Applicant Pipeline", label="CV / Resume", date=applicant_profile.created_at,
            url=await storage.resolve_url("cvs", applicant_profile.cv_path, None),
        ))

    role_reqs = (await db.execute(
        select(RoleRequest).where(RoleRequest.requester_user_id == id).order_by(RoleRequest.created_at.desc())
    )).scalars().all()
    for rr in role_reqs:
        details = rr.details or {}
        rr_cv_path = details.get("cv_path")
        rr_cv_url = details.get("cv_url")
        if rr_cv_path or rr_cv_url:
            key = rr_cv_path or rr_cv_url or ""
            if key not in seen_cv_keys:
                seen_cv_keys.add(key)
                items.append(DossierItem(
                    category="Applicant Pipeline", label="CV / Resume", date=rr.created_at,
                    url=await storage.resolve_url("cvs", rr_cv_path, rr_cv_url),
                ))

    intern_prof = (await db.execute(select(InternProfile).where(InternProfile.user_id == id))).scalars().first()
    if intern_prof:
        if intern_prof.letter_path:
            items.append(DossierItem(
                category="Internship", label="Internship Letter", date=intern_prof.created_at,
                url=await storage.resolve_url("internship-letters", intern_prof.letter_path, None),
                meta=intern_prof.ref_number,
            ))
        if intern_prof.signed_letter_path:
            items.append(DossierItem(
                category="Internship", label="Signed Internship Letter", date=intern_prof.letter_signed_at or intern_prof.updated_at,
                url=await storage.resolve_url("internship-letters", intern_prof.signed_letter_path, None),
                meta=intern_prof.ref_number,
            ))

    profile = (await db.execute(select(InstructorProfile).where(InstructorProfile.user_id == id))).scalars().first()
    if profile:
        if profile.contract_url or profile.contract_path:
            items.append(DossierItem(
                category="Contract", label="Contract", date=profile.created_at,
                url=await storage.resolve_url("contracts", profile.contract_path, profile.contract_url),
            ))
        if profile.signed_contract_url or profile.signed_contract_path:
            items.append(DossierItem(
                category="Contract", label="Signed Contract", date=profile.updated_at,
                url=await storage.resolve_url("contracts", profile.signed_contract_path, profile.signed_contract_url),
            ))

    for letter in (await db.execute(select(PaymentLetter).where(PaymentLetter.instructor_user_id == id))).scalars().all():
        if letter.pdf_url or letter.pdf_path:
            items.append(DossierItem(
                category="Payment Letters", label=f"Payment Letter ({letter.reference})",
                date=letter.created_at,
                url=await storage.resolve_url("payment-letters", letter.pdf_path, letter.pdf_url),
                meta=letter.status.value,
            ))
        if letter.signed_pdf_url or letter.signed_pdf_path:
            items.append(DossierItem(
                category="Payment Letters", label=f"Signed Payment Letter ({letter.reference})",
                date=letter.signed_at,
                url=await storage.resolve_url("payment-letters", letter.signed_pdf_path, letter.signed_pdf_url),
                meta=letter.status.value,
            ))

    for card in (await db.execute(select(IdCard).where(IdCard.user_id == id))).scalars().all():
        role_label = card.role.value if hasattr(card.role, "value") else str(card.role)
        items.append(DossierItem(
            category="ID Cards",
            label=f"ID Card — {role_label.title()}",
            date=card.generated_at,
            url=f"/admin/users/{id}/id-card?role={role_label}",
            meta=card.card_id,
        ))

    return UserDossierOut(items=items)


@router.get("/{id}/documents/zip")
async def download_user_documents_zip(
    id: UUID,
    include_generated: bool = Query(False, description="Include system-generated documents/certificates in addition to uploaded documents"),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_admin),
):
    """Download all uploaded documents for a user bundled into a ZIP archive."""
    zip_bytes, zip_filename = await build_user_documents_zip(
        user_id=id, db=db, include_generated=include_generated
    )
    return Response(
        content=zip_bytes,
        media_type="application/zip",
        headers={"Content-Disposition": f'attachment; filename="{zip_filename}"'},
    )


@router.get("/{id}/id-card", response_model=IdCardOut)
async def get_user_id_card(
    id: UUID, role: UserRole, db: AsyncSession = Depends(get_db), current_user: User = Depends(require_admin),
):
    """Admin view of another user's ID card — same renderer `id-card`/`me` uses,
    just gated on `require_admin` instead of self, for the dossier's ID Cards section."""
    target = (await db.execute(select(User).where(User.id == id))).scalars().first()
    if not target:
        raise HTTPException(status_code=404, detail="User not found")
    if role not in target.roles:
        raise HTTPException(status_code=400, detail="User does not have this role")

    card_row = await ensure_card_id(db, target.id, role)
    await db.commit()

    photo_url = target.photo_url
    linkedin_url = target.linkedin_url

    photo_bytes = None
    if photo_url:
        from app.routers.instructors.instructor import _fetch_photo, _resolve_photo_url
        resolved = await _resolve_photo_url(photo_url)
        if resolved != photo_url:
            target.photo_url = resolved
            await db.commit()
            photo_url = resolved
        try:
            photo_bytes = await _fetch_photo(photo_url)
        except Exception:
            pass

    front_png = render_card_png(role, photo_bytes, linkedin_url, target.full_name)
    issue_date = card_row.generated_at or datetime.now(timezone.utc)
    back_png = render_card_back_png(role, card_row.card_id, issue_date)

    return IdCardOut(
        card_id=card_row.card_id,
        front_b64=base64.b64encode(front_png).decode(),
        back_b64=base64.b64encode(back_png).decode(),
        generated_at=card_row.generated_at,
        has_photo=bool(photo_url),
        has_linkedin=bool(linkedin_url),
        photo_url=photo_url,
        linkedin_url=linkedin_url,
    )
