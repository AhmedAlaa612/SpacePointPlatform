// Instructors domain types (applicant pipeline — Phase 3.2)

export type ApplicationStatus = "in_progress" | "under_review" | "phase_1_approved" | "research_approved" | "approved" | "rejected"
export type VideoStatus = "draft" | "submitted"
export type ModuleSubmissionStatus = "submitted" | "approved" | "rejected"

export interface VideoSubmission {
  id: string
  video_no: number
  youtube_url: string | null
  summary_text: string | null
  word_count: number
  status: VideoStatus
  submitted_at: string | null
}

export interface ChecklistItemProgress {
  id: string
  item_code: string
  title: string
  description: string | null
  is_required: boolean
  is_completed: boolean
}

export interface ModuleSection {
  id: string | null
  title: string | null
  items: ChecklistItemProgress[]
}

export interface ChecklistModule {
  id: string
  title: string
  sort_order: number
  sections: ModuleSection[]
  item_count: number
  completed_count: number
  submission_status: ModuleSubmissionStatus | null
  submission_feedback: string | null
}

export interface AssessmentSubmissionOut {
  file_url: string | null
  google_drive_link: string | null
  comments: string | null
  submitted_at: string | null
}

export interface ApplicationStatusOut {
  status: ApplicationStatus
  feedback: string | null
  reviewed_at: string | null
  presentation_video_link: string | null
  assessment: AssessmentSubmissionOut | null
  phase_deadline: string | null
  extension_used: boolean
  can_extend: boolean
  hours_remaining: number | null
  created_at: string | null
  also_grant_role?: string | null
}

export const STATUS_LABEL: Record<ApplicationStatus, string> = {
  in_progress: "In progress",
  under_review: "Under review",
  phase_1_approved: "Phase 1 approved",
  research_approved: "Research approved",
  approved: "Approved",
  rejected: "Not approved",
}

// Instructor portal (Phase 3.3/3.4)

export interface InstructorProfile {
  user_id: string
  linkedin_url: string | null
  photo_url: string | null
  nationality?: string | null
  work_status?: string | null
  fluent_languages?: string[] | null
  graduated_university?: string | null
  contract_url: string | null
  signed_contract_url: string | null
  contract_signed_at: string | null
}

export interface IdCard {
  card_id: string | null
  front_b64: string | null   // base64-encoded PNG
  back_b64: string | null    // base64-encoded PNG
  generated_at: string | null
  has_photo: boolean
  has_linkedin: boolean
  photo_url?: string | null
  linkedin_url?: string | null
}

export interface BankDetails {
  account_holder_name: string | null
  bank_name: string | null
  iban: string | null
  swift_bic: string | null
  bank_location: string | null
}

export interface InstructorDocument {
  id: string
  document_type: string
  file_url: string
  uploaded_at: string
}

export interface TrainingVideo {
  id: string
  title: string
  description: string | null
  notes: string | null
  video_url: string
  /** True once a real file has been uploaded through the standardized
   * video service — fetch the actual playback URL on demand via
   * `streamVideoApi`, same posture as `format`/`guideline_video_uploaded`. */
  video_uploaded: boolean
  /** Set (e.g. "PDF", "PPTX") once a generic file has been uploaded for this
   * item instead of a video — mutually exclusive with video_uploaded/a
   * link. Same LibraryResource.format pattern: check
   * format?.toUpperCase() === "PDF" for an inline viewer, anything else
   * just opens as a link. Resolved fresh via `getTrainingFileUrlApi`, never
   * baked in here. */
  format: string | null
  sort_order: number
  is_completed: boolean
}

export interface TrainingModule {
  id: string
  title: string
  description: string | null
  sort_order: number
  videos: TrainingVideo[]
}

export interface LibraryResource {
  id: string
  title: string
  description: string | null
  format: string
  file_url: string   // signed URL for files, raw URL for links
  resource_type: "link" | "file"
  is_published?: boolean
  /** Set only for a video-service-backed resource (uploaded OR embedded
   * video, format === "EMBED" for the latter) — mirrors
   * video_service.get_playback_info() / VideoPlaybackInfo exactly, so it's
   * passed straight through as <VideoPlayer info={...}>. */
  video_info?: import("@/components/video/VideoPlayer").VideoPlaybackInfo | null
}

export interface LibraryModule {
  id: string
  name: string
  description: string | null
  resources: LibraryResource[]
}

// Facilitator — Application Content management

export interface ApplicationVideoConfig {
  video_no: number
  title: string
  url: string
}

export interface ApplicationChecklistItem {
  id: string
  module_id: string
  section_id: string | null
  item_code: string
  title: string
  description: string | null
  sort_order: number
  is_required: boolean
}

export interface ApplicationModule {
  id: string
  title: string
  sort_order: number
  created_at: string | null
  items: ApplicationChecklistItem[]
}

export type PaymentLetterStatus = "draft" | "published" | "signed" | "paid"
/** I5-3: roles are configurable rows now, so a letter's role is a free
 *  string holding the name at the time it was written, not a closed union. */
export type PaymentSessionRole = string

export interface PaymentSession {
  id: string
  /** I5-8: set when the line came from a real delivered session. */
  session_id?: string | null
  session_date: string | null
  workshop_description: string
  role: string
  location: string | null
  duration_hours: number | null
  compensation_aed: number
  /** Cohort lines (2026-08-24): one row standing for a whole cohort, with
   *  `session_date` holding its date range and the units column printing
   *  "n x rate". Null on a single-session or manual line. */
  cohort_id?: string | null
  session_count?: number | null
  rate_aed?: number | null
  /** The order the document prints these in (I5-1). */
  sort_order: number
}

export interface PaymentAddon {
  id: string
  description: string
  amount_aed: number
  notes: string | null
  sort_order: number
}

export interface PaymentLetter {
  id: string
  instructor_user_id?: string | null
  instructor_name?: string | null
  batch_id?: string | null
  batch_name?: string | null
  letter_date: string | null
  reference: string
  status: PaymentLetterStatus
  is_published: boolean
  /** I5-7: whether signing generates certificates. */
  issue_certificates?: boolean
  pdf_url: string | null
  signed_pdf_url: string | null
  signed_at?: string | null
  paid_at?: string | null
  created_at?: string | null
  updated_at?: string | null
  admin_notes?: string | null
  sessions: PaymentSession[]
  addons: PaymentAddon[]
}

export interface PaymentSummary {
  total_earned_aed: number
  total_hours: number
  total_sessions: number
  pending_signature: number
}
