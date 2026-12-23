"""Instructor session delivery (V2 W5 S5-1): roster, manual + QR attendance,
start/mark-done. Session-scoped throughout, matching W4's staffing model —
assignment lives on SessionInstructor, not on the cohort.

Every function here enforces "the assigned instructor, or ops/admin" itself
(via _get_deliverable_session), rather than leaving it to the router, so the
same rule can't drift between endpoints. Not-assigned is a 404 ("session not
found"), not a 403 — matches this codebase's existing "don't leak existence"
convention (see checkin.py, cohorts.py).
"""

from __future__ import annotations

import asyncio
from datetime import datetime, timezone
from html import escape
from uuid import UUID, uuid4

from fastapi import HTTPException, status
from sqlalchemy import exists, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.certificate import Certificate
from app.models.document_template import DocumentTemplate
from app.models.enums import CertificateType
from app.models.sessions.attendance import AttendanceRecord
from app.models.sessions.cohort import Cohort
from app.models.sessions.program import Program
from app.models.sessions.registration import Registration, RegistrationSession
from app.models.sessions.session import Session, SessionInstructor
from app.models.spine.contact import Contact
from app.models.user import User
from app.models.lms.program import LmsProgramAssignment
from app.services.documents.certificate import (
    STUDENT_COMPLETION_FALLBACK_BODY, expand_certificate_body_template,
    format_certificate_program_title, generate_completion_certificate_pdf,
)
from app.services.email import try_send_email
from app.services.lms.program import certificate_gate_satisfied
from app.services.sessions.registration import check_in, format_cohort_dates
from app.services.sessions.staffing import resolve_session_location_display


async def _get_deliverable_session(
    db: AsyncSession,
    session_id: UUID,
    user: User,
    *,
    read_only: bool = False,
    delivery_control: bool = False,
) -> Session:
    session = await db.get(Session, session_id)
    if session is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Session not found")
    if "operations" in user.role_values or "admin" in user.role_values:
        return session
    cohort = await db.get(Cohort, session.cohort_id)
    if cohort is not None:
        # Scoped SpacePoint operations grants stay exempt from partner read-only.
        from app.services.scoped_access import has_cohort_ops_access

        if await has_cohort_ops_access(db, cohort_id=cohort.id, user=user, cohort=cohort):
            return session
    assigned = await db.scalar(
        select(SessionInstructor).where(
            SessionInstructor.session_id == session_id, SessionInstructor.user_id == user.id,
        )
    )
    if assigned is not None:
        if not read_only and cohort is not None:
            from app.services.org_access import COHORT_READ_ONLY_DETAIL, is_cohort_partner_read_only

            if await is_cohort_partner_read_only(db, cohort, user):
                raise HTTPException(status.HTTP_403_FORBIDDEN, detail=COHORT_READ_ONLY_DETAIL)
        return session
    if "organization" in user.role_values:
        from app.services.org_access import (
            COHORT_READ_ONLY_DETAIL,
            can_manage_cohort_delivery,
            can_read_cohort,
            is_cohort_org_manager,
            is_cohort_partner_read_only,
        )

        if cohort is not None:
            if read_only:
                if await can_read_cohort(db, cohort, user):
                    return session
            else:
                if await is_cohort_partner_read_only(db, cohort, user):
                    raise HTTPException(status.HTTP_403_FORBIDDEN, detail=COHORT_READ_ONLY_DETAIL)
                if delivery_control:
                    if await is_cohort_org_manager(db, cohort, user):
                        if not await can_manage_cohort_delivery(db, cohort, user):
                            raise HTTPException(
                                status.HTTP_403_FORBIDDEN,
                                detail="Delivery controls for SpacePoint-managed cohorts are managed by SpacePoint Ops.",
                            )
                        return session
                elif await is_cohort_org_manager(db, cohort, user):
                    return session
    raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Session not found")


async def get_roster(
    db: AsyncSession, session_id: UUID, user: User,
) -> tuple[Session, Cohort, list[tuple[Registration, Contact, AttendanceRecord | None]]]:
    session = await _get_deliverable_session(db, session_id, user, read_only=True)
    cohort = await db.get(Cohort, session.cohort_id)

    # A registration covers this session if it has an explicit RegistrationSession
    # row for it, OR has no RegistrationSession rows at all (default = every
    # session in the cohort) — same rule check_in() enforces, restated here as
    # a set query instead of a per-registration check.
    covers_this_session = exists().where(
        RegistrationSession.registration_id == Registration.id,
        RegistrationSession.session_id == session_id,
    )
    has_any_restriction = exists().where(RegistrationSession.registration_id == Registration.id)

    rows = (await db.execute(
        select(Registration, Contact, AttendanceRecord)
        .join(Contact, Contact.id == Registration.contact_id)
        .outerjoin(AttendanceRecord, (AttendanceRecord.registration_id == Registration.id)
                   & (AttendanceRecord.session_id == session_id))
        .where(
            Registration.cohort_id == session.cohort_id,
            Registration.status != "cancelled",
            covers_this_session | ~has_any_restriction,
        )
        .order_by(Contact.full_name.asc())
    )).all()
    return session, cohort, [(reg, contact, att) for reg, contact, att in rows]


async def start_session(db: AsyncSession, session_id: UUID, user: User) -> Session:
    """Idempotent — tapping "start" twice (a real risk on a flaky 3G
    connection, per the mobile-first spec) must not error, just no-op past
    the first tap."""
    session = await _get_deliverable_session(db, session_id, user, delivery_control=True)
    if session.started_at is None:
        # Gate on cohort-level readiness pipeline if one is assigned
        from app.models.sessions.pre_session_quiz import PreSessionQuizAttempt
        from app.services.sessions.pre_session_quiz import get_assignment_for_scope

        is_ops = any(r in user.role_values for r in ("operations", "admin", "facilitator"))
        if not is_ops:
            from app.services.org_access import is_cohort_org_manager

            cohort_for_gate = await db.get(Cohort, session.cohort_id)
            is_ops = bool(cohort_for_gate and await is_cohort_org_manager(db, cohort_for_gate, user))
        if not is_ops:
            assign_info = await get_assignment_for_scope(db, "cohorts", session.cohort_id)
            if assign_info.get("preset_id") is not None:
                attempt = (
                    await db.execute(
                        select(PreSessionQuizAttempt).where(
                            PreSessionQuizAttempt.cohort_id == session.cohort_id,
                            PreSessionQuizAttempt.user_id == user.id,
                        )
                    )
                ).scalars().first()
                if attempt is None or attempt.status != "completed":
                    raise HTTPException(
                        status.HTTP_400_BAD_REQUEST,
                        detail="Please complete all phases of the Cohort Readiness Quiz before starting the session.",
                    )

        session.started_at = datetime.now(timezone.utc)
        cohort = await db.get(Cohort, session.cohort_id)
        if cohort.status in ("planned", "registration_open"):
            cohort.status = "running"
        await db.flush()
    return session


async def mark_done(db: AsyncSession, session_id: UUID, user: User) -> Session:
    """Idempotent, same reasoning as start_session.

    Kit counting is optional (operator request 2026-08-02): instructors can
    complete and close out the session regardless of whether kit post-checks
    have been performed.
    """
    session = await _get_deliverable_session(db, session_id, user, delivery_control=True)
    if session.completed_at is None:
        session.completed_at = datetime.now(timezone.utc)
        await db.flush()
    return session


async def mark_attendance(
    db: AsyncSession, session_id: UUID, registration_id: UUID, att_status: str, user: User,
) -> tuple[AttendanceRecord, Contact]:
    session = await _get_deliverable_session(db, session_id, user)
    registration = await db.get(Registration, registration_id)
    if registration is None or registration.cohort_id != session.cohort_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Registration not found for this session")

    existing = await db.scalar(
        select(AttendanceRecord).where(
            AttendanceRecord.registration_id == registration_id, AttendanceRecord.session_id == session_id,
        )
    )
    if existing is not None:
        existing.att_status = att_status
        existing.method = "manual"
        existing.recorded_by_user_id = user.id
        existing.recorded_at = datetime.now(timezone.utc)
        record = existing
    else:
        record = AttendanceRecord(
            id=uuid4(), registration_id=registration_id, session_id=session_id,
            att_status=att_status, method="manual", recorded_by_user_id=user.id,
        )
        db.add(record)
    await db.flush()

    contact = await db.get(Contact, registration.contact_id)
    return record, contact


async def scan_attendance(db: AsyncSession, session_id: UUID, token: str, user: User) -> tuple[AttendanceRecord, Contact]:
    await _get_deliverable_session(db, session_id, user)
    record = await check_in(db, token=token, session_id=session_id, actor_user_id=user.id)
    registration = await db.get(Registration, record.registration_id)
    contact = await db.get(Contact, registration.contact_id)
    return record, contact


async def _sessions_covered(db: AsyncSession, cohort_id: UUID, registration_id: UUID) -> int:
    """"Total meetings" for the completion-rate denominator — respects the
    same default-all-if-unrestricted RegistrationSession convention as
    get_roster/check_in, just counting instead of filtering a roster."""
    restricted_ids = (await db.scalars(
        select(RegistrationSession.session_id).where(RegistrationSession.registration_id == registration_id)
    )).all()
    if restricted_ids:
        return len(restricted_ids)
    return await db.scalar(
        select(func.count()).select_from(Session).where(Session.cohort_id == cohort_id)
    ) or 0


async def _present_count(db: AsyncSession, registration_id: UUID) -> int:
    # attendance_rate = present / total sessions. With attendance now binary
    # (present|absent), this is simply the count of sessions attended.
    return await db.scalar(
        select(func.count()).select_from(AttendanceRecord).where(
            AttendanceRecord.registration_id == registration_id, AttendanceRecord.att_status == "present",
        )
    ) or 0


def _meets_completion_rule(
    program: Program,
    present: int,
    total: int,
    *,
    cohort: Cohort | None = None,
    variation=None,
) -> bool:
    """Resolve completion rule along cohort -> variation -> program."""
    rule_type = (
        getattr(cohort, "completion_rule_type", None)
        or (getattr(variation, "completion_rule_type", None) if variation else None)
        or program.completion_rule_type
    )
    rule_value = (
        getattr(cohort, "completion_rule_value", None)
        if cohort is not None and getattr(cohort, "completion_rule_value", None) is not None
        else (
            variation.completion_rule_value
            if variation is not None and getattr(variation, "completion_rule_value", None) is not None
            else program.completion_rule_value
        )
    )
    if rule_type == "session_count":
        return present >= int(rule_value)
    rate = (present / total) if total else 0.0
    return rate >= (float(rule_value) / 100)


async def _send_certificate_email(
    db: AsyncSession, contact: Contact, cohort: Cohort, program: Program, dates: str, location_name: str | None,
) -> None:
    if not contact.email:
        return
    from app.services.competitions.certificates import _resolve_certificate_template
    layout = await _resolve_certificate_template(db, program=program, cohort=cohort, theme="dark")
    if layout.get("is_custom"):
        template_body = layout.get("body_text_template") or ""
    else:
        template = (await db.execute(
            select(DocumentTemplate).where(DocumentTemplate.key == "student_completion")
        )).scalars().first()
        template_body = layout.get("body_text_template") or (template.body_text if template else STUDENT_COMPLETION_FALLBACK_BODY)
    cohort_title = cohort.name if cohort and cohort.name else ""
    body_text = expand_certificate_body_template(
        template_body,
        program_name=program.name,
        cohort_name=cohort_title,
        dates=dates,
        starts_on=cohort.starts_on,
        ends_on=cohort.ends_on,
        location=location_name,
    )
    cert_bytes = await asyncio.to_thread(
        generate_completion_certificate_pdf,
        contact.full_name,
        body_text,
        background_bytes=layout.get("background_bytes"),
        theme=layout.get("theme", "dark"),
        name_font_size=layout.get("name_font_size", 34),
        name_y=layout.get("name_y", 298.0),
        name_color=layout.get("name_color"),
        body_font_size=layout.get("body_font_size", 20),
        body_y=layout.get("body_y", 260.0),
        body_color=layout.get("body_color"),
        body_max_width=layout.get("body_max_width", 600.0),
        body_alignment=layout.get("body_alignment", "center"),
        show_signature=layout.get("show_signature", False),
        signature_bytes=layout.get("signature_bytes"),
        signature_x=layout.get("signature_x"),
        signature_y=layout.get("signature_y", 90.0),
        signature_width=layout.get("signature_width", 140.0),
        signature_height=layout.get("signature_height", 50.0),
        signatory_name=layout.get("signatory_name"),
        signatory_title=layout.get("signatory_title"),
    )
    filename = f"SpacePoint_Certificate_{program.name.replace(' ', '_')}.pdf"
    await try_send_email(
        contact.email,
        f"Your SpacePoint certificate — {program.name}",
        _cert_email_body(contact.full_name, program.name, dates),
        html=True,
        attachments=[(filename, cert_bytes, "pdf")],
    )


async def _issue_student_certificate(
    db: AsyncSession,
    registration: Registration,
    contact: Contact,
    cohort: Cohort,
    program: Program,
    actor_user_id: UUID,
    *,
    send_email: bool = False,
) -> Certificate:
    """Idempotent — returns the existing certificate if one was already
    issued (auto on complete_cohort, or by manual override) rather than
    creating a duplicate.

    Student completion certs are generated from the template and emailed
    directly as a PDF attachment — they are NOT uploaded to storage. The DB
    row records the fact of issuance (id, contact_id, registration_id, type,
    generated_at, generated_by) but carries no file_url/bucket/file_path.
    A failed email send is logged and silently swallowed — cohort completion
    must never fail because SMTP is down.

    Rendered from the `student_completion` system template (2026-08-01) — an
    editable `document_templates` row, same as `workshop_delivery` — rather
    than a hardcoded string, so admins can change the wording without a code
    change. `is_system=True` + empty `roles` keeps it out of the self-service
    "request a document" picker: nobody requests this, the system issues it.
    """
    existing = await db.scalar(select(Certificate).where(Certificate.registration_id == registration.id))
    if existing is not None:
        if send_email:
            dates = format_cohort_dates(cohort)
            location = await resolve_session_location_display(db, None, cohort)
            await _send_certificate_email(db, contact, cohort, program, dates, location["name"])
        return existing

    dates = format_cohort_dates(cohort)
    # One-line venue snapshot on the stored certificate — resolved through
    # the canonical resolver (cohort-only, tickets/certs have no session) so
    # the printed line matches every other surface.
    location = await resolve_session_location_display(db, None, cohort)

    certificate = Certificate(
        id=uuid4(), contact_id=contact.id, registration_id=registration.id,
        type=CertificateType.student_completion,
        workshop_name=program.name, workshop_date=dates, location=location["name"],
        generated_by=actor_user_id,
    )
    db.add(certificate)
    await db.flush()

    if send_email:
        await _send_certificate_email(db, contact, cohort, program, dates, location["name"])

    return certificate


async def complete_cohort(
    db: AsyncSession, cohort_id: UUID, actor_user_id: UUID, *, send_certificates: bool = False,
) -> Cohort:
    """Ops/admin only (enforced by the router dependency, not here — unlike
    the instructor actions above, there's no per-user assignment concept for
    a whole cohort). Per registration: meets the program's completion rule
    AND (2026-08-21) its LMS Program checklist, if any, is done ->
    status=completed + certificate issued; else status=attended (an ops
    can still manually issue one later — see issue_certificate_override,
    which deliberately bypasses the checklist gate too, same as it already
    bypasses the completion rule). Then the cohort itself flips to
    completed. S5-2's zero-reports warning is layered on top of this by
    the router, not here.

    Every session that was never marked done is completed too (2026-08-31,
    operator: "when I mark a cohort completed shouldn't all sessions just
    auto be completed"). Ops saying the cohort is finished is a statement
    that its days happened; leaving them Scheduled forever contradicted the
    cohort's own status and left `cohort_is_fully_reviewed` permanently
    false. A session that already has `completed_at` keeps its original
    timestamp — that stamp is the delivery record, not a flag. This lives
    here rather than in the router so `day.py::maybe_complete_cohort`
    inherits it; on that path it is a no-op, since it only fires once every
    session is already done."""
    cohort = await db.get(Cohort, cohort_id)
    if cohort is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Cohort not found")
    program = await db.get(Program, cohort.program_id)
    variation = None
    if getattr(cohort, "variation_id", None) is not None:
        from app.models.sessions.program_variation import ProgramVariation
        variation = await db.get(ProgramVariation, cohort.variation_id)

    registrations = (await db.execute(
        select(Registration).where(Registration.cohort_id == cohort_id, Registration.status != "cancelled")
    )).scalars().all()
    for registration in registrations:
        total = await _sessions_covered(db, cohort_id, registration.id)
        present = await _present_count(db, registration.id)
        user_id = await db.scalar(
            select(User.id).where(User.contact_id == registration.contact_id).order_by(User.created_at)
        )
        # Observer mode (2026-10): observers never auto-earn the student
        # certificate, even with everything done — suppressed by label.
        is_observer = False
        if user_id is not None:
            is_observer = await db.scalar(
                select(LmsProgramAssignment.id).where(
                    LmsProgramAssignment.user_id == user_id,
                    LmsProgramAssignment.cohort_id == cohort_id,
                    LmsProgramAssignment.mode == "observer",
                )
            ) is not None

        # Mode A partner cohorts manage certificates manually via judging / dashboard;
        # Mode B ('spacepoint') cohorts auto-issue certificates just like SpacePoint runs.
        from app.services.org_access import is_partner_managed

        is_org_program = is_partner_managed(cohort)
        effective_send_certificates = False if is_org_program else send_certificates

        gate_ok = False if is_observer else await certificate_gate_satisfied(db, cohort_id=cohort_id, user_id=user_id)
        if _meets_completion_rule(program, present, total, cohort=cohort, variation=variation) and gate_ok:
            registration.status = "completed"
            contact = await db.get(Contact, registration.contact_id)
            if not is_org_program:
                await _issue_student_certificate(
                    db, registration, contact, cohort, program, actor_user_id, send_email=effective_send_certificates,
                )
        else:
            registration.status = "attended"

    await db.execute(
        update(Session)
        .where(Session.cohort_id == cohort_id, Session.completed_at.is_(None))
        .values(completed_at=datetime.now(timezone.utc))
    )

    cohort.status = "completed"
    await db.flush()
    if not cohort.keep_course_access_after_completion:
        from app.services.lms.ops_integration import revoke_completed_cohort_course_access
        await revoke_completed_cohort_course_access(db, cohort)
    return cohort


async def issue_certificate_override(
    db: AsyncSession, registration_id: UUID, actor_user_id: UUID, *, send_email: bool = True,
) -> Certificate:
    """Ops/admin manual override (operator request 2026-07-25): a student
    who didn't meet the program's completion rule can still be given a
    certificate by hand — it's just not auto-issued. Marks the registration
    completed too, since the certificate is what "completed" means here.
    Idempotent — reuses _issue_student_certificate's existing-cert check, so
    calling this on an already-certified registration just returns it."""
    registration = await db.get(Registration, registration_id)
    if registration is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Registration not found")
    cohort = await db.get(Cohort, registration.cohort_id)
    program = await db.get(Program, cohort.program_id)
    contact = await db.get(Contact, registration.contact_id)

    certificate = await _issue_student_certificate(
        db, registration, contact, cohort, program, actor_user_id, send_email=send_email,
    )
    registration.status = "completed"
    await db.flush()
    return certificate


def _cert_email_body(student_name: str, program_name: str, dates: str) -> str:
    return (
        f"<p>Hi {student_name},</p>"
        f"<p>Congratulations on completing <strong>{program_name}</strong> ({dates})!</p>"
        "<p>Your certificate of completion is attached to this email as a PDF.</p>"
        "<p>— SpacePoint</p>"
    )
