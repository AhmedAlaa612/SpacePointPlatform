import enum


class UserRole(str, enum.Enum):
    admin = "admin"
    intern = "intern"
    leader = "leader"
    applicant = "applicant"
    instructor = "instructor"
    facilitator = "facilitator"
    ambassador = "ambassador"
    teacher = "teacher"
    operations = "operations"
    # Inventory phase (I0-2). `coo` approves; `storekeeper` is deliberately
    # narrow — refill/receive/move stock only, no session assignments, no kit
    # create/edit/delete. See core/dependencies.py.
    coo = "coo"
    storekeeper = "storekeeper"
    # LMS phase (LM0-2). A learner surface, not an ops account: `student` must
    # be rejected by require_operations. Content access is gated by
    # `enrollments`, not by this role — see services/lms/.
    student = "student"
    # Competition domain (2026-08-24). A temporary, cohort-scoped judging
    # account — see core/dependencies.py::require_judge and
    # services/competitions/judges.py.
    judge = "judge"
    # LMS author role for external partners and contributors
    lms_author = "lms_author"
    # Observer mode — a student-parity testing label. Observers run the
    # full student engine (quiz grading, missions, teams, final gate)
    # partitioned by LmsProgramAssignment.mode / Team.is_observer.
    observer = "observer"
    # External partner/organization account that can create & edit its own
    # website events while admin controls publishing.
    organization = "organization"
    # Satellite & space mentor role (public profile, 1:1 sessions & inquiries)
    mentor = "mentor"
    # External Business Development Partner role (onboarding -> curated pool & lead submissions)
    bd_applicant = "bd_applicant"
    bd_partner = "bd_partner"
    # Developer role (2026-12) — owns the technical ticketing backlog at
    # /dev/backlog and the internal Portal Docs Wiki. Stackable like every other
    # role (`["intern", "developer"]`); admin still passes every guard.
    developer = "developer"


# ── Interns domain ───────────────────────────────────────────────────────────
class WorkStatus(str, enum.Enum):
    todo = "todo"
    in_progress = "in_progress"
    done = "done"


class SubmissionStatus(str, enum.Enum):
    submitted = "submitted"
    reviewed = "reviewed"


# ── Instructors domain ──────────────────────────────────────────────────────
class ApplicationStatus(str, enum.Enum):
    in_progress = "in_progress"
    under_review = "under_review"
    phase_1_approved = "phase_1_approved"
    research_approved = "research_approved"  # Phase-2 research presentation gate (parity with the live VPS pipeline)
    approved = "approved"
    rejected = "rejected"


class VideoSubmissionStatus(str, enum.Enum):
    draft = "draft"
    submitted = "submitted"


class ModuleSubmissionStatus(str, enum.Enum):
    submitted = "submitted"
    approved = "approved"
    rejected = "rejected"


class PaymentLetterStatus(str, enum.Enum):
    draft = "draft"
    published = "published"
    signed = "signed"
    paid = "paid"


class PaymentSessionRole(str, enum.Enum):
    lead_facilitator = "Lead Facilitator"
    facilitator = "Facilitator"
    assistant_facilitator = "Assistant Facilitator"


# ── Shared documents (PLAN §4.5) ────────────────────────────────────────────
class CertificateType(str, enum.Enum):
    workshop_delivery = "workshop_delivery"
    internship_completion = "internship_completion"
    instructor_completion = "instructor_completion"
    student_completion = "student_completion"  # W5 S5-3 — cohort completion, contact-owned
    team_completion = "team_completion"  # Team certificate, contact-owned, registration-linked
    # LMS (2026-08-13) — earned by finishing a course or a learning path, not
    # by attending a cohort. User-owned (an LMS learner always has a User row
    # — enrollments key on user_id), unlike student_completion above which is
    # contact-owned because a public registrant may have no account.
    lms_course_completion = "lms_course_completion"
    lms_path_completion = "lms_path_completion"
