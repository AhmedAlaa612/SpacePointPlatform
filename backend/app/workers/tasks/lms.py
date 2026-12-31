"""LMS worker jobs: import-batch account sync (LM1-7) + single-registration
account sync (B2, 2026-08-10). Video transcode (LM1-6) moved to
`workers/tasks/video.py`/`services/video_service.py` (2026-09) once video
handling was standardized across every feature, not just LMS.

`sync_import_batch_lms_accounts` mirrors `workers/tasks/imports.py`'s
`send_import_batch_emails` exactly — same contact_id lookup off the committed
batch, same "one job per batch, driven off real commit" shape — so LMS
account creation never runs inside the importer's rolled-back dry-run
SAVEPOINT (services/sessions/importer.py's whole design point).

`sync_registration_lms_job` is the same idea for `public_register`
(routers/sessions/public.py) — that endpoint is unauthenticated, so unlike
`desk_register` it must not call `sync_registration_lms` inline: an LMS
hiccup, however unlikely (it never raises itself, but the enqueue/worker
hop keeps a slow email send off the request), still shouldn't hold up the
response to a public form submitter. Enqueued right beside the existing
`send_ticket_email` job, same commit-then-enqueue discipline.
"""

import uuid

from sqlalchemy import select

from app.db.session import AsyncSessionLocal
from app.models.sessions.cohort import Cohort
from app.models.sessions.import_batch import ImportBatch
from app.models.sessions.program import Program
from app.models.sessions.registration import Registration
from app.models.spine.contact import Contact
from app.services.email_cc import CcRecipientSummaryRow, send_invitation_cc_summary_email
from app.services.lms.ops_integration import sync_registration_lms


async def sync_registration_lms_job(ctx, registration_id: str) -> dict:
    async with AsyncSessionLocal() as db:
        registration = await db.get(Registration, uuid.UUID(registration_id))
        if registration is None:
            return {"synced": False}
        cohort = await db.get(Cohort, registration.cohort_id)
        if cohort is None:
            return {"synced": False}
        user = await sync_registration_lms(db, registration=registration, cohort=cohort, create_account=True)
        await db.commit()
        return {"synced": user is not None}


async def sync_import_batch_lms_accounts(ctx, batch_id: str, send_welcome_email: bool = True) -> dict:
    synced = 0
    async with AsyncSessionLocal() as db:
        batch = await db.get(ImportBatch, uuid.UUID(batch_id))
        if batch is None:
            return {"synced": 0}
        cohort = await db.get(Cohort, batch.cohort_id)
        if cohort is None:
            return {"synced": 0}

        contact_ids = {
            row["contact_id"] for row in batch.counts.get("rows", [])
            if row.get("contact_id") and row["disposition"] in ("create", "link")
        }
        if not contact_ids:
            return {"synced": 0}

        registrations = (await db.execute(
            select(Registration).where(
                Registration.cohort_id == batch.cohort_id,
                Registration.contact_id.in_(contact_ids),
            )
        )).scalars().all()

        for registration in registrations:
            user = await sync_registration_lms(
                db, registration=registration, cohort=cohort, create_account=True,
                send_welcome_email=send_welcome_email,
            )
            await db.commit()
            synced += int(user is not None)

        options = batch.counts.get("options", {})
        cc_emails = list(options.get("cc_emails") or [])
        if send_welcome_email and cc_emails and not options.get("send_emails") and registrations:
            program = await db.get(Program, cohort.program_id) if cohort.program_id else None
            reg_contact_ids = [r.contact_id for r in registrations if r.contact_id is not None]
            contacts = (
                await db.execute(select(Contact).where(Contact.id.in_(reg_contact_ids)))
            ).scalars().all() if reg_contact_ids else []
            contact_by_id = {c.id: c for c in contacts}
            summary_rows = [
                CcRecipientSummaryRow(
                    name=contact_by_id[r.contact_id].full_name,
                    email=contact_by_id[r.contact_id].email,
                )
                for r in registrations
                if r.contact_id in contact_by_id
            ]
            await send_invitation_cc_summary_email(
                cc_emails=cc_emails,
                cohort_name=cohort.name,
                program_name=program.name if program else None,
                action_label="Cohort Roster Import",
                recipients=summary_rows,
                sent_items=["LMS onboarding email"],
                actor_name=options.get("actor_name"),
            )

    return {"synced": synced}
