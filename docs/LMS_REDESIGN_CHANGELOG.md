# LMS Redesign & Platform Update Changelog

**Release Window:** December 2026  
**Baseline Commit:** `5c0feb50`  
**Alembic Head:** `01a2b3c4d5e9`

This document summarizes all accumulated changes across the LMS student redesign, sidebar architecture, pointing system overhaul, nickname retirement, mascots, SpacePoint Orbit, and code review hardening.

---

## 1. Fair Pointing System Overhaul

Unified scoring rules enforced in `backend/app/services/lms/points.py` with append-only idempotent ledger rows (`point_events`):

| Source | Activity | Points Awarded | Idempotency Key |
| --- | --- | --- | --- |
| `course` | Course completion | **500 pts** | `<course_id>` |
| `mission` | Mission passed (flat, any variant) | **500 pts** | `<mission_id>` |
| `program_item` | Program checklist item completed | **50 pts** | `<item_id>` |
| `book` | SatKit book exercise completed | **15 pts** | `book_exercise_points_key(...)` |
| `orbit` | Track lesson passed (`>= 60%`) | **10 pts** (once/lesson) | `lesson:<lesson_id>` |
| `orbit` | Daily Mission refill (`>= 60%`) | **0 pts** (`+2` fuel only) | Once per `Asia/Dubai` day |
| `orbit` | 7-day Orbit streak bonus | **100 pts** | `week:<YYYY-MM-DD>` |
| `orbit` | 30-day Orbit milestone bonus | **1,000 pts** (once) | `milestone30` |
| `arcade` | Arcade Explorer pass (`>= 70%`) | **10 pts** | `arcade:<game_id>:explorer` |
| `arcade` | Arcade Engineer pass (`>= 70%`) | **5 pts** | `arcade:<game_id>:engineer` |
| `game` | Live Quiz podium finish | **500 / 300 / 100 pts** | `<run_id>:<restart_no>:podium:<rank>` |
| `quiz` | Course quizzes | **0 pts** (`award_quiz_points` is a no-op) | — |

### Key Ledger Changes
- Per-question live quiz scores remain on `GameAnswer.points_awarded` strictly for in-game ranking and **never** enter the LMS ledger. Restarting a live run reverses prior podium events via `:reversal`.
- Added `backend/scripts/lms_recalculate_points.py` (append-only `recalc:v1:*` ledger recalculation) and deprecated `backend/scripts/lms_backfill_points.py`.
- Updated Leaderboard rules copy and scoring expectations across student UI and backend tests.

---

## 2. Nickname Retirement & Real Names

Generated student nicknames have been retired across the platform:

- Removed `POST /auth/me/nickname/reroll` (**now returns `404`**).
- Signup, ops creation, and booth flows no longer assign generated nicknames.
- `/auth/me` and LMS leaderboard APIs omit generated nicknames and display **full real names** (`User.full_name`).
- Live Games keep the JSON wire key `"nickname"` for client compatibility, populated with `User.full_name` (truncated cleanly to 64 characters for `GameParticipant.nickname_snapshot`).
- Legacy database columns `users.nickname` and `users.nickname_rerolled_at` remain in place non-destructively.

---

## 3. Emirati Space Mascots

Introduced cursor-tracking chibi mascot avatars across student profiles and leaderboards:

- **Migration:** `z8d9e0f1a2b3_user_mascot_id.py` adds `users.mascot_id` (`VARCHAR(64)`).
- **Backend Validation:** `UpdateMeRequest.mascot_id` trims whitespace, converts empty strings to `None` (revert to profile photo), enforces `max_length=64`, and validates against `MASCOT_AVATAR_PRESETS` (33 slugs in `backend/app/services/games/avatars.py`).
- **Frontend Assets & Components:**
  - `frontend/src/lib/mascots.ts` (bust & full-body sprite sheet catalog)
  - `frontend/src/components/MascotAvatar.tsx`
  - `frontend/src/components/MascotPickerModal.tsx` (gender tabs, accessible `role="radiogroup"` cards with no nested buttons, synced open state, and **Use profile photo** clear action)
- Displayed on `LearnProfile`, `LearnMyCourses`, `LearnLeaderboard`, `LearnSidebar`, `LearnMobileHeader`, and `OrbitQuestionCard`.

---

## 4. LMS Student Surface Redesign

Redesigned student-facing surfaces using the `--sp-*` token system (`rounded-[10px]`, warm light/deep dark palettes, flat hierarchy):

- **Home (`LearnLanding.tsx`):**
  - Converted Learning Paths and Courses sections into **horizontally scrollable snap-rail shelves** with left/right chevron buttons (`px-0` so borders and backgrounds render cleanly).
  - Removed previous `.slice(0, 4)` and `.slice(0, 6)` caps so learners can browse all paths and courses.
- **My Courses (`LearnMyCourses.tsx`):**
  - Streamlined hero resume card, program checklist cards, course cards, and enrolled paths.
  - Fixed team display to match each program card's own `cohort_id` instead of always showing `teams[0]`.
- **Course Detail (`LearnCourse.tsx`), Catalog (`LearnCatalog.tsx`), Checklists (`LearnChecklists.tsx`), Upcoming Programs (`UpcomingProgramRow.tsx`), Arcade (`LearnArcade.tsx`, `LearnArcadeGame.tsx`), Leaderboard (`LearnLeaderboard.tsx`), Profile (`LearnProfile.tsx`):**
  - Aligned typography, spacing, dark-mode contrast, and card layouts with the redesign wireframes (`docs/wireframes/*.html`).
- **Roadmap Board (`RoadmapBoard.tsx`, `TaskTile.tsx`):**
  - Fixed duplicate mobile locked action line (`hidden md:flex` conflict) and improved dark/light rose contrast on deadline warnings.
- **Ratings (`EmojiRating.tsx`):**
  - Fixed selected rating face visibility in dark mode with explicit inline `#F5B82E` / `#1F2328` styling overriding global button resets.
- **Router (`router.tsx`):**
  - Added `beforeLoad` auth guard on `/learn/orbit`.
  - Preserved `item`, `preview`, and `outline` search params on `learnPlayerRoute.validateSearch`.

---

## 5. Sidebar & Navigation Restructuring

- **Portal Sidebar (`frontend/src/components/layout/Sidebar.tsx`):**
  - Placed **Orbit** (`/lms-authoring/orbit`) directly under the **LMS** group (`LMS_GROUP` / `LMS_OPS_GROUP`) for Operations, Admin, Facilitator, and LMS Author roles.
  - Kept **Orbit** in **Organizations** sidebars (`owner`, `coordinator`, `instructor`).
  - Removed **Orbit** from the standalone SpacePoint **Instructors** sidebar (`buildInstructorNavItems`).
- **Student Sidebar & Mobile Header (`LearnSidebar.tsx`, `LearnNavShared.tsx`, `LearnMobileHeader.tsx`):**
  - Added `"orbit"` to default `visible_items` (`lms_navigation.py` & `studentNavigation.ts`).
  - Excluded `"observer"` and `"applicant"` from staff/portal return-button detection so they never see a broken portal link or orphan divider line.
- **Design System (`docs/DESIGN_SYSTEM.md`):**
  - Documented portal conventions (`rounded-[10px]`, flat surfaces, `tabular-nums`, no gradients/emojis/middle-dots/subtitles).

---

## 6. SpacePoint Orbit (Student + Portal Suite)

See the full standalone specification in [ORBIT_PORTAL_AND_STUDENT_GUIDE.md](./ORBIT_PORTAL_AND_STUDENT_GUIDE.md).

Summary highlights:
- 9-unit zigzag Mission Path, 25 tracks, 142 lessons, 604 DB-seeded questions, 14 guided interactive Games/Labs.
- `+10` LMS pts per unique passed lesson (`>= 60%`), refill-only Daily Mission (`+2` energy, `0` pts, once per `Asia/Dubai` day), local-timezone email reminders (disabled by default).
- Standalone `/lms-authoring/orbit` portal with `Today / This Week / This Month` period switching, Recharts Bar & Composed charts, Hardest Questions + most-picked wrong answer share, Days Active dot strips, struggling-first Lessons, streamlined Question Bank + Excel Import modal (10 MB cap), Quality Audit + formula-safe CSV export, and strict org/cohort isolation.

---

## 7. Security & Code Review Hardening

Issues identified and resolved during the comprehensive pre-release review:

- **Point-farming prevention:** `complete_lesson` now validates an active `OrbitLesson` in PostgreSQL (`404` on unknown IDs) and uses canonical `lesson.track_id`; `0/0` empty submissions always fail with `0` points.
- **Path validation:** Added `min_length=1, max_length=80` on `lesson_id` route param.
- **Org isolation & multi-role safety:** Strictly enforced `X-Active-Role` on both routers; added scoped `/lms/{admin|instructor}/orbit/cohorts` endpoints; fixed zero-cohort org owners dropping org-invited/org-program students.
- **Live Game crash fix:** Truncated `GameParticipant.nickname_snapshot` to 64 characters in `join_run`.
- **HTML injection & worker durability:** Escaped `first_name` with `html.escape` in reminder emails; fixed `reminder_minute == 0` falsy check and whitespace-only `full_name` split crash; switched reminder worker to per-user commit with rollback on error.
- **Excel importer integrity:** Preserved original `A–D` column mapping when dropping blank options so `correctIndex` never shifts; validated `tolerance >= 0` and slider `min <= answer <= max`; preferred `wb["Questions"]`; closed workbook in `try/finally`.
- **Analytics accuracy & SQL performance:** Filtered passed lesson stats by `COALESCE(completed_at, last_attempted_at)`; fixed `_resolve_choice_label` dict extraction and hotspot `parts` support; fixed `unused-option` denominator to total discrete choice picks; pushed date/scope filters into `att_sub` `WHERE`; added `lru_cache` on `load_seed_catalog`; neutralized CSV formula injection.
- **Frontend correctness & accessibility:** Prevented last-fuel spend (`1 → 0`) from unmounting feedback card or dropping final passing submission; added `enabled: !!currentUser` on Orbit state query; added `spendsFuel` prop; cleared stale `dailyOutcomes` and added observer Daily Mission summary; replaced Track Detail gradient with flat accent card; removed GamesLab emoji tiles; replaced hardcoded `#653f84` with `var(--orbit-primary)`; added `Escape` modal close and `lessonId` sync in Orbit Portal modals; fixed `rounded-[10px]` period toggle; fixed `LmsOrbitAdmin`/`LmsStudentDetail` multi-role `activeRole` handling and `"Orbit"` back label.

---

## 8. Alembic Migration Chain

Linear chain ending at `01a2b3c4d5e9 (head)`:

```text
z7c8d9e0f1a2
  -> z8d9e0f1a2b3  (users.mascot_id)
  -> a9b0c1d2e3f4  (orbit_daily_completions)
  -> b1c2d3e4f5a6  (orbit_daily_fuel, orbit_lesson_completions, orbit_review_items, orbit_reminder_prefs)
  -> c2d3e4f5a6b7  (orbit_reminder_prefs.timezone)
  -> d3e4f5a6b7c8  (orbit_tracks, orbit_lessons, orbit_questions, orbit_question_attempts)
  -> 01a2b3c4d5e9  (orbit_question_attempts.choice_index, duration_sec)  [head]
```
