"""Shared constants for the unified public application pipeline (/apply/*)."""

# Roles a member of the public can self-apply for via /apply/{role}.
VALID_ROLES = {"ambassador", "intern", "teacher", "facilitator", "bd_partner"}

# All application roles that support configurable form fields & custom questions.
CONFIGURABLE_APPLY_ROLES = {
    "ambassador",
    "intern",
    "teacher",
    "facilitator",
    "instructor",
    "organization",
    "student",
    "bd_partner",
}

# Roles whose apply form collects a CV upload.
ROLES_WITH_CV = {"ambassador", "intern", "teacher", "facilitator", "bd_partner"}

# Roles that must supply a valid invite code to apply.
ROLES_REQUIRING_CODE = {"teacher"}

# Valid applicant sources per configurable role (drives admin UI + submit validation).
ROLE_SOURCES: dict[str, list[dict[str, str]]] = {
    "intern": [
        {"key": "public", "label": "Public applicants"},
        {"key": "student", "label": "Existing students"},
        {"key": "instructor", "label": "Existing instructors"},
    ],
    "instructor": [
        {"key": "public", "label": "Public applicants"},
        {"key": "student", "label": "Existing students"},
    ],
    "student": [{"key": "public", "label": "Public signup"}],
    "organization": [{"key": "public", "label": "Public signup"}],
    "ambassador": [{"key": "public", "label": "Public applicants"}],
    "teacher": [{"key": "public", "label": "Public applicants"}],
    "facilitator": [{"key": "public", "label": "Public applicants"}],
    "bd_partner": [
        {"key": "public", "label": "Public applicants"},
        {"key": "student", "label": "Existing students"},
    ],
}

SOURCE_RULE_STATES = ("hidden", "optional", "required")

QUESTION_TYPE_META: list[dict] = [
    {"value": "text", "label": "Short text", "supports_options": False, "supports_file": False, "signup_allowed": True},
    {"value": "textarea", "label": "Long text (Paragraph)", "supports_options": False, "supports_file": False, "signup_allowed": True},
    {"value": "number", "label": "Number", "supports_options": False, "supports_file": False, "signup_allowed": True},
    {"value": "date", "label": "Date", "supports_options": False, "supports_file": False, "signup_allowed": True},
    {"value": "url", "label": "URL / Link", "supports_options": False, "supports_file": False, "signup_allowed": True},
    {"value": "radio", "label": "Radio (single choice)", "supports_options": True, "supports_file": False, "signup_allowed": True},
    {"value": "multiple_choice", "label": "Multiple choice (checkboxes)", "supports_options": True, "supports_file": False, "signup_allowed": True},
    {"value": "file_upload", "label": "File upload", "supports_options": False, "supports_file": True, "signup_allowed": False},
]

VALID_QUESTION_TYPES = {item["value"] for item in QUESTION_TYPE_META}
SIGNUP_ONLY_ROLES = {"student", "organization"}

DEFAULT_FILE_UPLOAD_CONFIG: dict = {
    "accepted_extensions": [".pdf"],  # empty list = any format
    "max_size_mb": 10,
    "template_path": None,
    "template_filename": None,
    "template_content_type": None,
    "template_button_label": "Download template",
    "upload_button_label": "Upload file",
}

CONDITION_BUILT_IN_SOURCES: list[dict] = [
    {
        "key": "applicant_age",
        "label": "Applicant age (years)",
        "value_type": "number",
        "operators": [
            {"value": "lt", "label": "is less than (<)"},
            {"value": "lte", "label": "is at most (<=)"},
            {"value": "gt", "label": "is greater than (>)"},
            {"value": "gte", "label": "is at least (>=)"},
            {"value": "eq", "label": "equals (=)"},
            {"value": "neq", "label": "does not equal (!=)"},
        ],
    }
]

QUESTION_OPERATORS_BY_TYPE: dict[str, list[dict[str, str]]] = {
    "text": [
        {"value": "eq", "label": "equals"},
        {"value": "neq", "label": "does not equal"},
        {"value": "contains", "label": "contains"},
        {"value": "not_empty", "label": "is answered"},
        {"value": "empty", "label": "is empty"},
    ],
    "textarea": [
        {"value": "contains", "label": "contains"},
        {"value": "not_empty", "label": "is answered"},
        {"value": "empty", "label": "is empty"},
    ],
    "url": [
        {"value": "contains", "label": "contains"},
        {"value": "not_empty", "label": "is answered"},
        {"value": "empty", "label": "is empty"},
    ],
    "date": [
        {"value": "eq", "label": "equals"},
        {"value": "neq", "label": "does not equal"},
        {"value": "not_empty", "label": "is answered"},
        {"value": "empty", "label": "is empty"},
    ],
    "number": [
        {"value": "eq", "label": "equals (=)"},
        {"value": "neq", "label": "does not equal (!=)"},
        {"value": "lt", "label": "is less than (<)"},
        {"value": "lte", "label": "is at most (<=)"},
        {"value": "gt", "label": "is greater than (>)"},
        {"value": "gte", "label": "is at least (>=)"},
        {"value": "not_empty", "label": "is answered"},
        {"value": "empty", "label": "is empty"},
    ],
    "radio": [
        {"value": "eq", "label": "equals"},
        {"value": "neq", "label": "does not equal"},
        {"value": "not_empty", "label": "is answered"},
        {"value": "empty", "label": "is empty"},
    ],
    "multiple_choice": [
        {"value": "includes", "label": "includes option"},
        {"value": "not_includes", "label": "does not include option"},
        {"value": "not_empty", "label": "is answered"},
        {"value": "empty", "label": "is empty"},
    ],
    "file_upload": [
        {"value": "not_empty", "label": "has file uploaded"},
        {"value": "empty", "label": "has no file"},
    ],
}

APPLY_TEMPLATES_BUCKET = "apply-templates"
APPLY_UPLOADS_BUCKET = "apply-uploads"
INTERNSHIP_INTEREST_PROMPT_KEY = "internship_interest_v1"

# Keys stored inside Application.answers or RoleRequest.details that belong to
# structured sections or internal snapshots rather than freeform question answers.
RESERVED_ANSWER_KEYS = {
    "user_id",
    "organization_id",
    "city_id",
    "final_city_id",
    "full_name",
    "email",
    "phone",
    "country",
    "birthdate",
    "nationality",
    "city",
    "city_other",
    "university",
    "major",
    "university_id_number",
    "graduation_year",
    "education_level",
    "teaching_experience",
    "preferred_city_id",
    "requested_start_date",
    "requested_duration_weeks",
    "organization_name",
    "organization_name_ar",
    "organization_type",
    "org_type",
    "website",
    "bio",
    "linkedin",
    "experience",
    "motivation",
    "has_transportation",
    "invite_code",
    "cv_path",
    "cv_url",
    "parent_name",
    "parent_email",
    "parent_phone",
    "answers",
    "_question_snapshots",
}

