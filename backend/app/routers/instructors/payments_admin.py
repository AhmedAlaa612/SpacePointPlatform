import asyncio
import logging
import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, Response, UploadFile
from sqlalchemy import func, or_
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select

from app.core.dependencies import require_admin
from app.core.config import settings
from app.db.session import get_db
from app.models.certificate import Certificate
from app.models.enums import CertificateType, PaymentLetterStatus
from app.models.sessions.payment_coverage import PaymentSessionCoverage
from app.models.instructors.payment import (
    InstructorBankDetails,
    PaymentAddon,
    PaymentBatch,
    PaymentLetter,
    PaymentSession,
)
from app.schemas.pagination import (
    DEFAULT_PAGE_SIZE,
    MAX_PAGE_SIZE,
    PaginatedResponse,
    build_page,
    clamp_pagination,
)
from app.services.settings import get_portal_setting as _get_setting
from app.models.user import User
from app.schemas.instructors.payment import (
    BulkImportPreviewOut,
    CertificateCreate,
    CertificateOut,
    CohortInstructorActionIn,
    CompletedCohortPaymentOut,
    InstructorPaymentHistoryOut,
    PaymentAddonCreate,
    PaymentBatchCreate,
    PaymentBatchOut,
    PaymentLetterCreate,
    PaymentLetterOut,
    PaymentSessionCreate,
    PaymentAddonUpdate,
    PaymentLetterUpdate,
    PaymentSessionUpdate,
    PaymentsAnalyticsOut,
    SettleCohortPaymentIn,
    SettleCohortPaymentOut,
)
from app.schemas.sessions.journey import BillSessionsIn, PendingPaymentInstructorOut, UnbilledSessionOut
from app.services.instructors.payment_cohorts import (
    compute_paid_analytics,
    get_instructor_payment_history,
    ignore_cohort_payment,
    list_completed_cohort_payments,
    record_ignored_for_draft_letter,
    record_ignored_for_removed_line,
    restore_cohort_payment,
    settle_cohort_payment,
)
from app.services.sessions.journey import find_or_create_draft_letter, pending_payment_instructors, unbilled_sessions
from app.services import storage
from app.services.spine.identity import normalize_user_email, user_email_matches
from app.services.documents.certificate import generate_completion_certificate_pdf
from app.services.documents.payment_letter import (
    generate_excel_template,
    generate_payment_letter_pdf,
    parse_excel_bulk_import,
)
from app.services.email import send_payment_letter_ready_email, send_workshop_certificate_ready_email

router = APIRouter(prefix="/admin/payments", tags=["instructors-payments-admin"])

logger = logging.getLogger("payments_admin")


async def _letter_with_children(db: AsyncSession, letter: PaymentLetter) -> PaymentLetterOut:
    sessions = (await db.execute(
        select(PaymentSession).where(PaymentSession.payment_letter_id == letter.id).order_by(PaymentSession.sort_order)
    )).scalars().all()
    addons = (await db.execute(
        select(PaymentAddon).where(PaymentAddon.payment_letter_id == letter.id).order_by(PaymentAddon.sort_order)
    )).scalars().all()
    instructor = (await db.execute(select(User.full_name).where(User.id == letter.instructor_user_id))).scalar_one_or_none()
    batch_name = None
    if letter.batch_id is not None:
        batch_name = (await db.execute(
            select(PaymentBatch.name).where(PaymentBatch.id == letter.batch_id)
        )).scalar_one_or_none()
    out = PaymentLetterOut.model_validate(letter, from_attributes=True)
    out.instructor_name = instructor
    out.batch_name = batch_name
    out.sessions = sessions
    out.addons = addons
    out.pdf_url = await storage.resolve_url("payment-letters", letter.pdf_path, letter.pdf_url)
    out.signed_pdf_url = await storage.resolve_url("payment-letters", letter.signed_pdf_path, letter.signed_pdf_url)
    return out


# ── Batches ────────────────────────────────────────────────────

@router.get("/batches", response_model=list[PaymentBatchOut])
async def list_batches(db: AsyncSession = Depends(get_db), current_user: User = Depends(require_admin)):
    batches = (await db.execute(select(PaymentBatch).order_by(PaymentBatch.created_at.desc()))).scalars().all()
    counts = (await db.execute(
        select(PaymentLetter.batch_id, func.count()).group_by(PaymentLetter.batch_id)
    )).all()
    count_by_batch = {b: c for b, c in counts}
    return [
        PaymentBatchOut(id=b.id, name=b.name, description=b.description, letter_count=count_by_batch.get(b.id, 0))
        for b in batches
    ]


@router.post("/batches", response_model=PaymentBatchOut, status_code=201)
async def create_batch(
    body: PaymentBatchCreate, db: AsyncSession = Depends(get_db), current_user: User = Depends(require_admin)
):
    batch = PaymentBatch(name=body.name, description=body.description, created_by_admin_id=current_user.id)
    db.add(batch)
    await db.commit()
    await db.refresh(batch)
    return PaymentBatchOut(id=batch.id, name=batch.name, description=batch.description, letter_count=0)


@router.delete("/batches/{batch_id}")
async def delete_batch(
    batch_id: uuid.UUID, db: AsyncSession = Depends(get_db), current_user: User = Depends(require_admin)
):
    batch = (await db.execute(select(PaymentBatch).where(PaymentBatch.id == batch_id))).scalars().first()
    if not batch:
        raise HTTPException(status_code=404, detail="Batch not found")
    await db.delete(batch)
    await db.commit()
    return {"status": "deleted"}


# ── To-do: instructors awaiting a payment letter ────────────────

@router.get("/todo", response_model=list[PendingPaymentInstructorOut])
async def list_pending_payment_instructors(
    db: AsyncSession = Depends(get_db), current_user: User = Depends(require_admin)
):
    """I5-8 follow-on: who has delivered completed sessions that aren't on a
    payment letter yet, without admin having to already know who to check."""
    return [PendingPaymentInstructorOut(**r) for r in await pending_payment_instructors(db)]


@router.get("/todo/{instructor_user_id}/preview", response_model=list[UnbilledSessionOut])
async def preview_pending_payment_lines(
    instructor_user_id: uuid.UUID,
    db: AsyncSession = Depends(get_db), current_user: User = Depends(require_admin),
):
    """Exactly what "Create letter" on this to-do card would pull in — every
    cohort/session line, unbilled, before committing to actually creating
    the letter. Same computation `unbilled_sessions` always was; this just
    exposes it without requiring a letter to already exist."""
    return [UnbilledSessionOut(**r) for r in await unbilled_sessions(db, instructor_user_id)]


# ── Letters ────────────────────────────────────────────────────

@router.get("/letters/paged", response_model=PaginatedResponse[PaymentLetterOut])
async def list_letters_paged(
    batch_id: uuid.UUID | None = None,
    status: PaymentLetterStatus | None = None,
    q: str | None = None,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=DEFAULT_PAGE_SIZE, ge=1, le=MAX_PAGE_SIZE),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_admin),
):
    safe_page, safe_size, offset = clamp_pagination(page, page_size)
    stmt = select(PaymentLetter).outerjoin(User, User.id == PaymentLetter.instructor_user_id)
    if batch_id:
        stmt = stmt.where(PaymentLetter.batch_id == batch_id)
    if status:
        stmt = stmt.where(PaymentLetter.status == status)
    if q and q.strip():
        pat = f"%{q.strip()}%"
        stmt = stmt.where(
            or_(
                User.full_name.ilike(pat),
                User.email.ilike(pat),
                PaymentLetter.notes.ilike(pat),
            )
        )
    total = int((await db.execute(select(func.count()).select_from(stmt.subquery()))).scalar() or 0)
    letters = (
        await db.execute(
            stmt.order_by(PaymentLetter.created_at.desc()).offset(offset).limit(safe_size)
        )
    ).scalars().all()
    items = [await _letter_with_children(db, l) for l in letters]
    return build_page(items, total=total, page=safe_page, page_size=safe_size)


@router.get("/letters", response_model=list[PaymentLetterOut])
async def list_letters(
    batch_id: uuid.UUID | None = None, status: PaymentLetterStatus | None = None,
    db: AsyncSession = Depends(get_db), current_user: User = Depends(require_admin),
):
    q = select(PaymentLetter).order_by(PaymentLetter.created_at.desc())
    if batch_id:
        q = q.where(PaymentLetter.batch_id == batch_id)
    if status:
        q = q.where(PaymentLetter.status == status)
    letters = (await db.execute(q)).scalars().all()
    return [await _letter_with_children(db, l) for l in letters]


@router.get("/letters/{letter_id}", response_model=PaymentLetterOut)
async def get_letter(
    letter_id: uuid.UUID, db: AsyncSession = Depends(get_db), current_user: User = Depends(require_admin)
):
    letter = (await db.execute(select(PaymentLetter).where(PaymentLetter.id == letter_id))).scalars().first()
    if not letter:
        raise HTTPException(status_code=404, detail="Letter not found")
    return await _letter_with_children(db, letter)


@router.post("/letters", response_model=PaymentLetterOut, status_code=201)
async def create_letter(
    body: PaymentLetterCreate, db: AsyncSession = Depends(get_db), current_user: User = Depends(require_admin)
):
    """Reuses that instructor's already-open draft rather than starting a new
    one every time (2026-08-30) — same rule `accrue_cohort_pay` always used
    internally: one open draft per instructor, appended to until it's
    published or signed, so clicking "Create letter" from the to-do list
    once a week doesn't scatter one person's pay across several documents.
    """
    letter = await find_or_create_draft_letter(db, body.instructor_user_id)
    if body.batch_id and letter.batch_id is None:
        letter.batch_id = body.batch_id
    await db.commit()
    await db.refresh(letter)
    return await _letter_with_children(db, letter)


@router.patch("/letters/{letter_id}", response_model=PaymentLetterOut)
async def update_letter(
    letter_id: uuid.UUID, body: PaymentLetterUpdate,
    db: AsyncSession = Depends(get_db), current_user: User = Depends(require_admin),
):
    """I5-7: the certificate checkbox, plus admin notes. Allowed on a signed
    letter — unlike the line items, these change nothing the instructor put
    their name to, and turning certificates off after the fact is exactly the
    correction somebody will want."""
    letter = (await db.execute(select(PaymentLetter).where(PaymentLetter.id == letter_id))).scalars().first()
    if not letter:
        raise HTTPException(status_code=404, detail="Letter not found")
    for field, value in body.model_dump(exclude_unset=True).items():
        setattr(letter, field, value)
    await db.commit()
    return await _letter_with_children(db, letter)


@router.get("/letters/{letter_id}/billable", response_model=list[UnbilledSessionOut])
async def letter_billable_sessions(
    letter_id: uuid.UUID,
    db: AsyncSession = Depends(get_db), current_user: User = Depends(require_admin),
):
    """I5-8: completed sessions this instructor delivered that no payment line
    covers yet."""
    letter = (await db.execute(select(PaymentLetter).where(PaymentLetter.id == letter_id))).scalars().first()
    if not letter:
        raise HTTPException(status_code=404, detail="Letter not found")
    return [UnbilledSessionOut(**r) for r in await unbilled_sessions(db, letter.instructor_user_id)]


@router.post("/letters/{letter_id}/bill-sessions", response_model=PaymentLetterOut, status_code=201)
async def bill_sessions(
    letter_id: uuid.UUID, body: BillSessionsIn,
    db: AsyncSession = Depends(get_db), current_user: User = Depends(require_admin),
):
    """Turn chosen billable lines into payment lines, prefilled from real data.

    A line is normally a whole cohort (2026-08-24): the cohort's date range,
    the role, and `n sessions x rate`, where n is the days ops actually
    approved. Work delivered outside any cohort assignment still bills one row
    per session, as it always did.

    **The amount now arrives pre-computed**, which reverses the earlier choice
    to leave it at 0. The reasoning behind that choice is preserved, not
    discarded: the money is still a decision, ops still sees every figure and
    can change it, and `_refuse_if_signed` still blocks edits once signed. What
    changed is that ops no longer retypes a number the system already agreed at
    staffing time — that transcription was the actual source of error, not the
    automation. A line with no agreed rate behind it still arrives at 0.
    """
    letter = (await db.execute(select(PaymentLetter).where(PaymentLetter.id == letter_id))).scalars().first()
    if not letter:
        raise HTTPException(status_code=404, detail="Letter not found")
    _refuse_if_signed(letter)

    available = {r["line_id"]: r for r in await unbilled_sessions(db, letter.instructor_user_id)}
    highest = (await db.execute(
        select(func.max(PaymentSession.sort_order)).where(PaymentSession.payment_letter_id == letter_id)
    )).scalar() or 0

    for offset, line_id in enumerate(body.line_ids, start=1):
        row = available.get(line_id)
        if row is None:
            # Either not theirs, not delivered, or already on a letter — all
            # three mean the same thing to the caller and naming which would
            # leak who else has been paid for it.
            raise HTTPException(status_code=409, detail="That work isn't available to bill")
        line = PaymentSession(
            id=uuid.uuid4(),
            payment_letter_id=letter_id,
            cohort_id=row["cohort_id"],
            # NULL on a cohort line: the coverage rows below carry the real
            # answer, and naming one session of five would be a lie.
            session_id=row["session_id"],
            session_date=row["session_date"],
            workshop_description=row["workshop_description"],
            role=row["role"],
            location=row["location"],
            duration_hours=row["duration_hours"],
            compensation_aed=row["compensation_aed"],
            session_count=row["session_count"],
            rate_aed=row["rate_aed"],
            sort_order=highest + offset,
        )
        db.add(line)
        await db.flush()
        for session_id in row["session_ids"]:
            db.add(PaymentSessionCoverage(
                id=uuid.uuid4(), payment_session_id=line.id, session_id=session_id,
            ))

    _invalidate_pdf(letter)
    await db.commit()
    return await _letter_with_children(db, letter)


@router.delete("/letters/{letter_id}")
async def delete_letter(
    letter_id: uuid.UUID, db: AsyncSession = Depends(get_db), current_user: User = Depends(require_admin)
):
    letter = (await db.execute(select(PaymentLetter).where(PaymentLetter.id == letter_id))).scalars().first()
    if not letter:
        raise HTTPException(status_code=404, detail="Letter not found")
    if letter.status == PaymentLetterStatus.draft:
        await record_ignored_for_draft_letter(db, letter, current_user.id)
    await db.delete(letter)
    await db.commit()
    return {"status": "deleted"}


@router.post("/letters/{letter_id}/ignore")
async def ignore_draft_letter(
    letter_id: uuid.UUID, db: AsyncSession = Depends(get_db), current_user: User = Depends(require_admin)
):
    letter = (await db.execute(select(PaymentLetter).where(PaymentLetter.id == letter_id))).scalars().first()
    if not letter:
        raise HTTPException(status_code=404, detail="Letter not found")
    if letter.status != PaymentLetterStatus.draft:
        raise HTTPException(status_code=409, detail="Only draft letters can be ignored")
    await record_ignored_for_draft_letter(db, letter, current_user.id)
    await db.delete(letter)
    await db.commit()
    return {"status": "ignored"}


@router.post("/letters/{letter_id}/sessions", response_model=PaymentLetterOut, status_code=201)
async def add_session(
    letter_id: uuid.UUID, body: PaymentSessionCreate,
    db: AsyncSession = Depends(get_db), current_user: User = Depends(require_admin),
):
    letter = (await db.execute(select(PaymentLetter).where(PaymentLetter.id == letter_id))).scalars().first()
    if not letter:
        raise HTTPException(status_code=404, detail="Letter not found")
    _refuse_if_signed(letter)
    db.add(PaymentSession(payment_letter_id=letter_id, **body.model_dump()))
    _invalidate_pdf(letter)
    await db.commit()
    return await _letter_with_children(db, letter)


def _invalidate_pdf(letter: PaymentLetter) -> None:
    """Clear the stored PDF whenever a line changes underneath it (2026-08-01).

    `generate-pdf` is a one-shot snapshot, not something that reruns itself —
    adding a session or add-on to an already-generated (even published) letter
    left `pdf_url` pointing at a document whose tables and totals no longer
    matched the actual lines, silently. Clearing it here means the frontend's
    existing `!pdf_url -> "Generate PDF"` button does the right thing instead
    of "View draft" quietly serving stale numbers.
    """
    letter.pdf_url = None
    letter.pdf_path = None


def _refuse_if_signed(letter: PaymentLetter | None) -> None:
    """A signed letter is what the instructor put their name to.

    Editing a line afterwards would leave the stored signed PDF saying one
    thing and the table another, and the table is what a regenerated document
    and the workshop-delivery certificates are built from. Correcting a signed
    letter is a new letter, not an edit.
    """
    if letter is not None and letter.status in (PaymentLetterStatus.signed, PaymentLetterStatus.paid):
        raise HTTPException(
            status_code=409,
            detail="This letter is signed/paid — issue a corrected letter rather than editing it",
        )


@router.patch("/sessions/{session_id}", response_model=PaymentLetterOut)
async def update_session(
    session_id: uuid.UUID, body: PaymentSessionUpdate,
    db: AsyncSession = Depends(get_db), current_user: User = Depends(require_admin),
):
    """Edit one row of the letter's table (I5-1).

    Partial: `exclude_unset` means an omitted field is left alone while an
    explicit null clears it, so the table can save a single cell.
    """
    row = (await db.execute(select(PaymentSession).where(PaymentSession.id == session_id))).scalars().first()
    if not row:
        raise HTTPException(status_code=404, detail="Session not found")
    letter = (await db.execute(
        select(PaymentLetter).where(PaymentLetter.id == row.payment_letter_id)
    )).scalars().first()
    _refuse_if_signed(letter)

    for field, value in body.model_dump(exclude_unset=True).items():
        setattr(row, field, value)
    _invalidate_pdf(letter)
    await db.commit()
    return await _letter_with_children(db, letter)


@router.patch("/addons/{addon_id}", response_model=PaymentLetterOut)
async def update_addon(
    addon_id: uuid.UUID, body: PaymentAddonUpdate,
    db: AsyncSession = Depends(get_db), current_user: User = Depends(require_admin),
):
    row = (await db.execute(select(PaymentAddon).where(PaymentAddon.id == addon_id))).scalars().first()
    if not row:
        raise HTTPException(status_code=404, detail="Add-on not found")
    letter = (await db.execute(
        select(PaymentLetter).where(PaymentLetter.id == row.payment_letter_id)
    )).scalars().first()
    _refuse_if_signed(letter)

    for field, value in body.model_dump(exclude_unset=True).items():
        setattr(row, field, value)
    _invalidate_pdf(letter)
    await db.commit()
    return await _letter_with_children(db, letter)


@router.delete("/sessions/{session_id}")
async def delete_session(
    session_id: uuid.UUID, db: AsyncSession = Depends(get_db), current_user: User = Depends(require_admin)
):
    session_row = (await db.execute(select(PaymentSession).where(PaymentSession.id == session_id))).scalars().first()
    if not session_row:
        raise HTTPException(status_code=404, detail="Session not found")
    letter = (await db.execute(
        select(PaymentLetter).where(PaymentLetter.id == session_row.payment_letter_id)
    )).scalars().first()
    _refuse_if_signed(letter)
    if letter is not None and letter.status == PaymentLetterStatus.draft:
        await record_ignored_for_removed_line(db, letter, session_row, current_user.id)
    await db.delete(session_row)
    _invalidate_pdf(letter)
    await db.commit()
    return {"status": "deleted"}


@router.post("/letters/{letter_id}/addons", response_model=PaymentLetterOut, status_code=201)
async def add_addon(
    letter_id: uuid.UUID, body: PaymentAddonCreate,
    db: AsyncSession = Depends(get_db), current_user: User = Depends(require_admin),
):
    letter = (await db.execute(select(PaymentLetter).where(PaymentLetter.id == letter_id))).scalars().first()
    if not letter:
        raise HTTPException(status_code=404, detail="Letter not found")
    _refuse_if_signed(letter)
    db.add(PaymentAddon(payment_letter_id=letter_id, **body.model_dump()))
    _invalidate_pdf(letter)
    await db.commit()
    return await _letter_with_children(db, letter)


@router.delete("/addons/{addon_id}")
async def delete_addon(
    addon_id: uuid.UUID, db: AsyncSession = Depends(get_db), current_user: User = Depends(require_admin)
):
    addon = (await db.execute(select(PaymentAddon).where(PaymentAddon.id == addon_id))).scalars().first()
    if not addon:
        raise HTTPException(status_code=404, detail="Add-on not found")
    letter = (await db.execute(
        select(PaymentLetter).where(PaymentLetter.id == addon.payment_letter_id)
    )).scalars().first()
    _refuse_if_signed(letter)
    await db.delete(addon)
    _invalidate_pdf(letter)
    await db.commit()
    return {"status": "deleted"}


@router.post("/letters/{letter_id}/generate-pdf", response_model=PaymentLetterOut)
async def generate_pdf(
    letter_id: uuid.UUID, db: AsyncSession = Depends(get_db), current_user: User = Depends(require_admin)
):
    letter = (await db.execute(select(PaymentLetter).where(PaymentLetter.id == letter_id))).scalars().first()
    if not letter:
        raise HTTPException(status_code=404, detail="Letter not found")
    instructor = (await db.execute(select(User).where(User.id == letter.instructor_user_id))).scalars().first()
    sessions = (await db.execute(select(PaymentSession).where(PaymentSession.payment_letter_id == letter_id))).scalars().all()
    addons = (await db.execute(select(PaymentAddon).where(PaymentAddon.payment_letter_id == letter_id))).scalars().all()
    bank = (await db.execute(select(InstructorBankDetails).where(InstructorBankDetails.user_id == letter.instructor_user_id))).scalars().first()

    admin_signature_bytes = None
    sig_url = await _get_setting(db, "admin_signature_url", "")
    if sig_url:
        try:
            admin_signature_bytes = await storage.download_file("instructor-documents", "settings/admin_signature.png")
        except Exception as e:
            print(f"Error downloading admin signature: {e}")

    try:
        pdf_bytes = await asyncio.to_thread(
            generate_payment_letter_pdf,
            instructor_name=instructor.full_name, reference=letter.reference, letter_date=letter.letter_date or "",
            sessions=[{"session_date": s.session_date, "workshop_description": s.workshop_description, "role": s.role,
                       "location": s.location, "duration_hours": s.duration_hours, "compensation_aed": s.compensation_aed,
                       "session_count": s.session_count, "rate_aed": s.rate_aed} for s in sessions],
            addons=[{"description": a.description, "amount_aed": a.amount_aed, "notes": a.notes} for a in addons],
            bank={"account_holder_name": bank.account_holder_name, "bank_name": bank.bank_name, "iban": bank.iban,
                  "swift_bic": bank.swift_bic, "bank_location": bank.bank_location} if bank else None,
            admin_signatory_name=await _get_setting(db, "admin_signatory_name", settings.DEFAULT_SIGNATORY_NAME),
            admin_signatory_title=await _get_setting(db, "admin_signatory_title", settings.DEFAULT_SIGNATORY_TITLE),
            admin_signature_bytes=admin_signature_bytes,
            instructor_signature_b64=letter.instructor_signature_data,
            signed_date=letter.signed_at.strftime("%d/%m/%Y") if letter.signed_at else None,
        )
        letter_pdf_path = f"{letter.id}/letter.pdf"
        letter.pdf_url = await storage.upload_file("payment-letters", letter_pdf_path, pdf_bytes, "application/pdf")
        letter.pdf_path = letter_pdf_path
    except Exception as e:
        import traceback
        traceback.print_exc()
        raise HTTPException(
            status_code=500,
            detail=f"PDF generation or upload failed: {str(e)}"
        )
    await db.commit()
    return await _letter_with_children(db, letter)


@router.post("/letters/{letter_id}/publish", response_model=PaymentLetterOut)
async def publish_letter(
    letter_id: uuid.UUID, db: AsyncSession = Depends(get_db), current_user: User = Depends(require_admin)
):
    letter = (await db.execute(select(PaymentLetter).where(PaymentLetter.id == letter_id))).scalars().first()
    if not letter:
        raise HTTPException(status_code=404, detail="Letter not found")
    letter.is_published = True
    letter.status = PaymentLetterStatus.published
    instructor = (await db.execute(select(User).where(User.id == letter.instructor_user_id))).scalars().first()
    await send_payment_letter_ready_email(instructor.email, instructor.full_name)
    await db.commit()
    return await _letter_with_children(db, letter)


@router.post("/letters/{letter_id}/mark-paid", response_model=PaymentLetterOut)
async def mark_paid(
    letter_id: uuid.UUID, db: AsyncSession = Depends(get_db), current_user: User = Depends(require_admin)
):
    letter = (await db.execute(select(PaymentLetter).where(PaymentLetter.id == letter_id))).scalars().first()
    if not letter:
        raise HTTPException(status_code=404, detail="Letter not found")
    letter.status = PaymentLetterStatus.paid
    if letter.paid_at is None:
        letter.paid_at = datetime.now(timezone.utc)
    await db.commit()
    return await _letter_with_children(db, letter)


# ── Completed Cohorts Review & Settlement ──────────────────────

@router.get("/cohorts", response_model=list[CompletedCohortPaymentOut])
async def list_cohort_payments(
    db: AsyncSession = Depends(get_db), current_user: User = Depends(require_admin)
):
    return await list_completed_cohort_payments(db)


@router.post("/cohorts/{cohort_id}/settle", response_model=SettleCohortPaymentOut)
async def settle_cohort(
    cohort_id: uuid.UUID,
    body: SettleCohortPaymentIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_admin),
):
    return await settle_cohort_payment(db, cohort_id, body, current_user.id)


@router.post("/cohorts/{cohort_id}/ignore", response_model=CompletedCohortPaymentOut)
async def ignore_cohort(
    cohort_id: uuid.UUID,
    body: CohortInstructorActionIn | None = None,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_admin),
):
    return await ignore_cohort_payment(
        db,
        cohort_id,
        current_user.id,
        instructor_user_id=body.instructor_user_id if body else None,
    )


@router.post("/cohorts/{cohort_id}/restore", response_model=CompletedCohortPaymentOut)
async def restore_cohort(
    cohort_id: uuid.UUID,
    body: CohortInstructorActionIn | None = None,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_admin),
):
    return await restore_cohort_payment(
        db,
        cohort_id,
        instructor_user_id=body.instructor_user_id if body else None,
    )


# ── Paid-Only Analytics & Per-Instructor History ───────────────

@router.get("/analytics", response_model=PaymentsAnalyticsOut)
async def get_payments_analytics(
    db: AsyncSession = Depends(get_db), current_user: User = Depends(require_admin)
):
    return await compute_paid_analytics(db)


@router.get("/instructors/{instructor_user_id}/history", response_model=InstructorPaymentHistoryOut)
async def instructor_payment_history(
    instructor_user_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_admin),
):
    return await get_instructor_payment_history(db, instructor_user_id)


# ── Bulk import ────────────────────────────────────────────────

@router.post("/bulk-import/preview", response_model=BulkImportPreviewOut)
async def bulk_import_preview(
    file: UploadFile, db: AsyncSession = Depends(get_db), current_user: User = Depends(require_admin)
):
    data = await file.read()
    parsed = parse_excel_bulk_import(data)
    emails = [normalize_user_email(e) for e in parsed["instructors"].keys()]
    matched = (await db.execute(select(User.email).where(func.lower(User.email).in_(emails), User.roles.any("instructor")))).scalars().all()
    matched_norm = {normalize_user_email(e) for e in matched}
    unmatched = [e for e in parsed["instructors"].keys() if normalize_user_email(e) not in matched_norm]
    return BulkImportPreviewOut(
        instructor_count=len(parsed["instructors"]),
        session_count=sum(len(i["sessions"]) for i in parsed["instructors"].values()),
        addon_count=sum(len(i["addons"]) for i in parsed["instructors"].values()),
        unmatched_emails=unmatched, errors=parsed["errors"],
    )


@router.post("/bulk-import/confirm")
async def bulk_import_confirm(
    file: UploadFile, batch_id: uuid.UUID | None = None,
    db: AsyncSession = Depends(get_db), current_user: User = Depends(require_admin),
):
    data = await file.read()
    parsed = parse_excel_bulk_import(data)
    created_letters = 0
    for email, content in parsed["instructors"].items():
        instructor = (await db.execute(select(User).where(user_email_matches(email), User.roles.any("instructor")))).scalars().first()
        if not instructor:
            continue
        letter = PaymentLetter(
            instructor_user_id=instructor.id, batch_id=batch_id,
            letter_date=datetime.now(timezone.utc).strftime("%d/%m/%Y"),
        )
        db.add(letter)
        await db.flush()
        for i, s in enumerate(content["sessions"], 1):
            db.add(PaymentSession(payment_letter_id=letter.id, sort_order=i, **s))
        for i, a in enumerate(content["addons"], 1):
            db.add(PaymentAddon(payment_letter_id=letter.id, sort_order=i, **a))
        created_letters += 1
    await db.commit()
    return {"created_letters": created_letters, "errors": parsed["errors"]}


@router.get("/bulk-import/template")
async def bulk_import_template(current_user: User = Depends(require_admin)):
    content = generate_excel_template()
    return Response(
        content=content, media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": "attachment; filename=bulk_import_template.xlsx"},
    )


@router.get("/instructors")
async def payments_instructor_dropdown(db: AsyncSession = Depends(get_db), current_user: User = Depends(require_admin)):
    rows = (await db.execute(select(User.id, User.full_name, User.email).where(User.roles.any("instructor")))).all()
    return [{"id": str(r.id), "full_name": r.full_name, "email": r.email} for r in rows]


# ── Certificates ───────────────────────────────────────────────

@router.get("/certificates", response_model=list[CertificateOut])
async def list_certificates(db: AsyncSession = Depends(get_db), current_user: User = Depends(require_admin)):
    rows = (await db.execute(
        select(Certificate, User.full_name, User.email)
        .join(User, User.id == Certificate.user_id)
        .order_by(Certificate.generated_at.desc())
    )).all()
    return [
        CertificateOut(
            id=c.id, user_id=c.user_id, instructor_name=name, instructor_email=email, type=c.type.value,
            workshop_name=c.workshop_name, workshop_date=c.workshop_date, location=c.location,
            file_url=await storage.resolve_url(c.bucket, c.file_path, c.file_url),
        )
        for c, name, email in rows
    ]


@router.post("/certificates", response_model=CertificateOut, status_code=201)
async def create_certificate(
    body: CertificateCreate, db: AsyncSession = Depends(get_db), current_user: User = Depends(require_admin)
):
    """Manually issue a workshop-delivery certificate of achievement — the
    ad-hoc counterpart to the auto-issued instructor_completion cert fired on
    application approval (routers/instructors/admin.py `approved` branch)."""
    instructor = (await db.execute(
        select(User).where(User.id == body.instructor_user_id, User.roles.any("instructor"))
    )).scalars().first()
    if not instructor:
        raise HTTPException(status_code=404, detail="Instructor not found")

    body_text = f"For successfully delivering<br/>{body.workshop_name}<br/>{body.workshop_date} — {body.location}"
    cert_bytes = await asyncio.to_thread(generate_completion_certificate_pdf, instructor.full_name, body_text)
    cert_id = uuid.uuid4()
    cert_bucket, cert_path = "certificates", f"{instructor.id}/workshop_{cert_id}.pdf"
    cert_url = await storage.upload_file(cert_bucket, cert_path, cert_bytes, "application/pdf")

    certificate = Certificate(
        id=cert_id, user_id=instructor.id, type=CertificateType.workshop_delivery,
        workshop_name=body.workshop_name, workshop_date=body.workshop_date, location=body.location,
        generated_by=current_user.id, file_url=cert_url, bucket=cert_bucket, file_path=cert_path,
    )
    db.add(certificate)
    await db.commit()

    if body.send_email:
        await send_workshop_certificate_ready_email(
            instructor.email, instructor.full_name, body.workshop_name, cert_bytes
        )

    return CertificateOut(
        id=certificate.id, user_id=certificate.user_id, instructor_name=instructor.full_name,
        instructor_email=instructor.email, type=certificate.type.value,
        workshop_name=certificate.workshop_name, workshop_date=certificate.workshop_date,
        location=certificate.location,
        file_url=await storage.resolve_url(certificate.bucket, certificate.file_path, certificate.file_url),
    )


@router.post("/certificates/{certificate_id}/email")
async def email_certificate(
    certificate_id: uuid.UUID, db: AsyncSession = Depends(get_db), current_user: User = Depends(require_admin)
):
    """Re-send an already-issued certificate to its instructor as a PDF attachment."""
    row = (await db.execute(
        select(Certificate, User)
        .join(User, User.id == Certificate.user_id)
        .where(Certificate.id == certificate_id)
    )).first()
    if not row:
        raise HTTPException(status_code=404, detail="Certificate not found")
    certificate, instructor = row

    if not certificate.bucket or not certificate.file_path:
        raise HTTPException(status_code=409, detail="Certificate has no PDF file to send")
    cert_bytes = await storage.download_file(certificate.bucket, certificate.file_path)

    sent = await send_workshop_certificate_ready_email(
        instructor.email, instructor.full_name,
        certificate.workshop_name or "SpacePoint Workshop", cert_bytes,
    )
    if not sent:
        raise HTTPException(status_code=502, detail="Email failed to send — check SMTP configuration/logs")
    return {"status": "sent", "to": instructor.email}


@router.delete("/certificates/{certificate_id}")
async def delete_certificate(
    certificate_id: uuid.UUID, db: AsyncSession = Depends(get_db), current_user: User = Depends(require_admin)
):
    certificate = (await db.execute(select(Certificate).where(Certificate.id == certificate_id))).scalars().first()
    if not certificate:
        raise HTTPException(status_code=404, detail="Certificate not found")

    if certificate.bucket and certificate.file_path:
        try:
            await storage.delete_file(certificate.bucket, certificate.file_path)
        except Exception as e:
            logger.warning("certificate file delete failed (%s/%s): %s", certificate.bucket, certificate.file_path, e)

    await db.delete(certificate)
    await db.commit()
    return {"status": "deleted"}
