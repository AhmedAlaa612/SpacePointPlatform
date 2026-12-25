# Portal Docs Authoring & Import Handoff

**Purpose:** exact spec for creating Markdown (`.md`) documents that import cleanly into the SpacePoint Portal Documentation Wiki (`/docs` — opened via **Support -> Documentation**, not the main sidebar).

Read this before generating or editing any guide meant to be uploaded via **New Doc / Edit Doc -> Import Markdown**.

---

## 1. File Format & Frontmatter

`parseMarkdownImport()` in `frontend/src/pages/shared/PortalDocs.tsx` accepts **optional** single-line YAML-style frontmatter wrapped in `---` lines at the very top of the file, followed by the Markdown body:

```markdown
---
title: Short Descriptive Title
summary: One-line description shown under the title.
category: Support & Documentation
roles: [operations, admin, developer]
---

## What Changed
- Concise summary of the change or workflow.

## How to Use
1. Step one.
2. Step two.

## Notes
- Important caveats or limits.
```

### Supported frontmatter keys
Only these four keys are parsed (case-insensitive, **single line each** — no multiline values, no nested YAML, no bullet-list arrays):

| Key | Required | Rules & constraints |
|---|---|---|
| `title` | Recommended | `2` to `200` characters (`backend/app/schemas/portal_docs.py`). Surrounding `"..."` or `'...'` quotes are stripped. |
| `summary` | Optional | Up to `500` characters. One short sentence describing who the doc helps or what changed. Surrounding quotes are stripped. |
| `category` | Optional | Matches an existing category by **name or slug** (case-insensitive). If no match exists, the dropdown is left as-is (does **not** auto-create a category — create it via the category picker's split button or sidebar `+ Add` first). |
| `roles` | Optional | Bracketed comma-separated list, e.g. `[operations, admin, developer]`. Use `[all]` to toggle **All Roles** (`is_all_roles = true`). |

### Valid `roles` slugs
Taken verbatim from `ROLE_OPTIONS` in `frontend/src/pages/shared/PortalDocs.tsx`:

- `all` *(special value: sets `is_all_roles = true`)*
- `admin`
- `operations`
- `developer`
- `instructor`
- `facilitator`
- `intern`
- `leader`
- `ambassador`
- `teacher`
- `student`
- `mentor`
- `organization`
- `coo`
- `storekeeper`
- `judge`
- `lms_author`
- `bd_partner`

*Visibility rule (`backend/app/services/portal_docs.py::visible_article_predicate`):*
- `developer` and `admin` see **all** documents, including `draft`s.
- All other roles see only **`published`** documents where `is_all_roles = true` OR their role overlaps `visible_roles`.

---

## 2. Markdown Body Guidelines

The body is rendered by `PortalDocContent.tsx` using `marked` (GitHub-Flavored Markdown, `breaks: true`) and sanitized with `DOMPurify`.

- **Start headings at `##`** (do **not** repeat the `title` as an `# H1` at the top — the reader header already renders `title` and `summary`).
- **Supported GFM features:** headings (`##`, `###`, `####`), bold/italic, ordered & unordered lists, tables (auto-wrapped in a horizontal scroll container on mobile), blockquotes, inline code, fenced code blocks (` ``` `), links, and horizontal rules (`---`).
- **Single line breaks render as `<br>`** (`breaks: true`), so avoid hard-wrapping prose mid-sentence inside a paragraph.
- **No raw HTML scripts or unsafe attributes:** `DOMPurify` strips unsafe markup (only `target` and `rel` are added to the default allowlist).
- **House style:** keep guides concise, direct, and scannable; avoid emojis; never use "AI" or "AI-ready" wording inside Documentation articles.

---

## 3. Media Embeds (Videos, Images, PDFs, Files)

You cannot bundle binary files inside the `.md` upload itself. Upload attachments in the editor's media picker after (or while) importing the Markdown.

- **Limits** (`backend/app/services/portal_docs.py`):
  - **100 MB** max per file
  - **250 MB** max total per article
  - Inline preview supported for `image/*`, `video/*`, and `application/pdf`; other file types render as download cards.
- **Automatic placement (when NOT embedded inline):**
  - Unembedded **videos** render automatically at the top of the article above the Markdown body.
  - Unembedded **images / PDFs / other files** render automatically below the body under a **Files** heading.
- **Inline placement (recommended for walkthroughs):**
  Put the embed on **its own line** outside fenced code blocks (` ``` `):
  - Already-uploaded media: `![Optional caption](media:<media-uuid>)`
  - Queued (unsaved) file in the current editor session: `![Optional caption](pending:<exact-file-name>)`
    *(On save, `PortalDocs.tsx` uploads the file and automatically rewrites `pending:<file-name>` to `media:<uuid>`.)*
  - If the alt text differs from the filename, it renders as a subtle caption underneath.
  - Any media embedded inline is automatically excluded from the top video list / bottom **Files** list so it never duplicates.
  - When authoring `.md` files offline before uploading media, leave a clear placeholder note (or add media via the editor's **Insert in article** button after selecting the file).

---

## 4. Import, Publish & Share Flow

1. Open **Support -> Documentation** (`/docs`) as a `developer` or `admin`.
2. Click **New Doc** (or **Edit** on an existing doc).
3. Click **Import Markdown**, then either paste the `.md` contents or click **Choose .md file** (accepts `.md`, `.markdown`, `.txt`).
4. Click **Apply to Editor** to populate `Title`, `Summary`, `Category`, `Visible Roles`, and `Content (Markdown)`.
5. Optionally attach/embed media, link related dev tickets, choose **Draft** or **Published**, and review the live **Side-by-Side Preview**.
6. Click **Save & Publish** (or **Save Draft**).
7. Use the **Share** icon button in the article header to copy the direct link (`/docs?slug=<slug>`) — available to all readers who can view the article.

*(Tip: use the **Insert structure** button in the editor for a quick `What Changed` / `How to Use` / `Notes` skeleton.)*

---

## 5. Repo `.gitignore` Note

This repo's `.gitignore` has:

```gitignore
*.md
!docs/*.md
!docs/archive/*.md
!/README.md
```

- Handoff docs directly inside `docs/` (like this file) are tracked normally.
- Draft `.md` articles stored in a subdirectory such as `docs/portal-docs/*.md` are **gitignored by default** — they stay local for manual upload in the UI unless explicitly force-added (`git add -f`).

---

## 6. Reference Implementation Files

- `frontend/src/pages/shared/PortalDocs.tsx` — `parseMarkdownImport`, `ROLE_OPTIONS`, `STRUCTURED_TEMPLATE`, side-by-side editor, **Import Markdown** modal, **Share** link button.
- `frontend/src/components/dev/PortalDocContent.tsx` — `PortalDocContent`, `EMBED_LINE_RE`, inline `media:<id>` / `pending:<name>` rendering.
- `frontend/src/components/lms/MarkdownContent.tsx` — `marked` GFM config and `DOMPurify` sanitization.
- `backend/app/schemas/portal_docs.py` — field length and status constraints.
- `backend/app/services/portal_docs.py` — role visibility predicate, slug generation, media size caps (`100 MB` / `250 MB`).
- `backend/app/routers/portal_docs.py` — `/portal-docs` REST API endpoints.
- `docs/HANDOFF_DEV_TICKETING.md` — full ticketing + Portal Docs architecture overview.
