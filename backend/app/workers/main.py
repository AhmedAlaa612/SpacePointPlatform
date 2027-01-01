"""ARQ worker entrypoint (V2 R2-1).

Main worker: run with `arq app.workers.main.WorkerSettings` for IO-bound jobs
(email, LMS sync, inventory reminders, etc.). This worker uses arq's default
concurrency (10) for short, IO-bound work.

Video worker: run with `arq app.workers.main.VideoWorkerSettings` for CPU-bound
transcoding. Single-concurrency to avoid saturating the VPS's 4 vCPUs; jobs
land on a separate Redis queue so long transcodes don't block other tasks.

`functions` and `cron_jobs` are registries other V2 tasks append to as they
land (R2-2's import-batch email job, later phases' scheduled jobs) — don't
replace these lists, extend them.
"""

from arq import cron, func

from app.core.config import settings
from app.core.log_context import configure_logging
from app.workers.heartbeat import heartbeat
from app.workers.settings import redis_settings
from app.workers.tasks.applicant_expiration import process_expired_applications
from app.workers.tasks.announcements import send_announcement_job
from app.workers.tasks.birthdays import send_daily_birthday_emails
from app.workers.tasks.certificates import send_cohort_certificates_job
from app.workers.tasks.cohort_interest import send_cohort_interest_notifications
from app.workers.tasks.dev_tickets import notify_dev_ticket_job
from app.workers.tasks.imports import (
    run_competition_registration_import_job,
    send_import_batch_emails,
)
from app.workers.tasks.intern_doc_reminders import send_intern_document_reminders
from app.workers.tasks.inventory import send_inventory_reminders
from app.workers.tasks.lms import sync_import_batch_lms_accounts, sync_registration_lms_job
from app.workers.tasks.orbit_reminders import send_orbit_daily_reminders
from app.workers.tasks.sales_sla import check_sales_slas
from app.workers.tasks.staffing import (
    send_assignment_email,
    send_call_invite_emails,
    send_cohort_call_invite_emails,
)
from app.workers.tasks.tickets import send_ticket_email
from app.workers.tasks.video import transcode_video


async def _configure_worker_logging(ctx: dict) -> None:
    """arq's CLI runs its own dictConfig (plain-text) right after importing
    this module — before run_worker() starts — so a bare top-of-file
    configure_logging() call here would just get immediately overwritten.
    on_startup is awaited after that point, which is why this is wired there
    instead (see app/core/log_context.py's module docstring)."""
    configure_logging(level=settings.LOG_LEVEL)


class WorkerSettings:
    redis_settings = redis_settings()
    on_startup = staticmethod(_configure_worker_logging)
    functions = [
        send_ticket_email,
        send_import_batch_emails,
        func(run_competition_registration_import_job, timeout=600),
        send_assignment_email,
        send_call_invite_emails,
        send_cohort_call_invite_emails,
        send_inventory_reminders,
        # 2h: a cohort-wide send renders a PDF + SMTP-sends per recipient at
        # ~40s each, so ~100 recipients ≈ 70 min. The old 600s cap killed big
        # batches mid-flight (and arq's retry of a timed-out run crashed on a
        # KeyError in run_job cleanup, ending the retry chain).
        func(send_cohort_certificates_job, timeout=7200),
        # arq's default job_timeout is 300s — fine for every other job here.
        # transcode_video is CPU-bound and runs long; it's on a separate queue
        # with max_jobs=1 (see VideoWorkerSettings below) to avoid blocking
        # IO-bound work like email and LMS sync (finding #2).
        sync_import_batch_lms_accounts,
        sync_registration_lms_job,
        send_cohort_interest_notifications,
        send_orbit_daily_reminders,
        send_daily_birthday_emails,
        process_expired_applications,
        # 4h: bulk admin email announcements can target thousands of active users
        # and commit per-batch so progress persists across retries.
        func(send_announcement_job, timeout=14400, max_tries=2),
        check_sales_slas,
        notify_dev_ticket_job,
        send_intern_document_reminders,
    ]
    cron_jobs = [
        cron(heartbeat, minute=set(range(0, 60, 5)), run_at_startup=True),
        # Once a day, mid-morning local time. Not hourly: a reminder that
        # arrives repeatedly is one people learn to ignore, and neither of
        # these situations changes fast enough to warrant it (I2-5).
        cron(send_inventory_reminders, hour={6}, minute={0}),
        cron(send_daily_birthday_emails, hour={6}, minute={0}),  # 06:00 UTC / 10:00 GST daily
        cron(process_expired_applications, hour={2}, minute={0}),  # 02:00 UTC daily applicant timeout check
        cron(check_sales_slas, hour={7}, minute={0}),  # 07:00 UTC / 11:00 GST daily BD SLA check
        cron(send_intern_document_reminders, hour={7}, minute={30}),  # 07:30 UTC / 11:30 GST daily intern docs nudge
        cron(send_orbit_daily_reminders, minute={0, 30}),  # every 30 min; sends <= 1 email/day per user after reminder_minute GST
    ]


class VideoWorkerSettings:
    redis_settings = redis_settings()
    queue_name = "arq:queue:video"
    on_startup = staticmethod(_configure_worker_logging)
    functions = [
        # CPU-bound HLS transcode with 3600s timeout (ffmpeg on a VPS takes time).
        # Kept on a separate queue and worker to avoid blocking IO-bound jobs like
        # email and LMS sync. max_jobs=1 prevents concurrent transcodes from
        # saturating all 4 vCPUs (finding #2).
        func(transcode_video, timeout=3600),
    ]
    max_jobs = 1
