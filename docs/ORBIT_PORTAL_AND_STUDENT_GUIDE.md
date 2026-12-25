# SpacePoint Orbit — Student & Portal Guide

**Version:** December 2026  
**Student Route:** `/learn/orbit`  
**Portal Route:** `/lms-authoring/orbit`  
**Day Rollover Timezone:** `Asia/Dubai` (UTC+4, no DST)  
**Email Reminder Timezone:** Per-user IANA timezone (disabled by default)

---

## 1. Overview

SpacePoint Orbit is the daily space-engineering micro-learning module inside SpacePoint Learn. It combines short teaching cards, interactive quiz questions, spaced-repetition review, hands-on engineering labs, and full portal analytics for Operations and Partner Organizations.

### Curriculum Scale (Database-Backed)
- **9** learning units (zigzag Mission Path)
- **25** tracks (filtered by `All`, `School`, and `University`)
- **142** lessons (teaching cards followed by quiz questions)
- **604** seeded active questions in PostgreSQL (`orbit_tracks`, `orbit_lessons`, `orbit_questions`)
- **14** interactive activities under **Games** (5 missions/tools + 9 SatKit science labs)

---

## 2. Core Rules: Energy, Points, Streaks & Daily Mission

| Mechanic | Rule |
| --- | --- |
| **Energy (Fuel) Tank** | Maximum **5** units per student. Resets automatically to `5/5` every day at **00:00 `Asia/Dubai`**. |
| **Spending Energy** | Each wrong answer inside a **Track Lesson** spends **1** energy unit (`POST /lms/orbit/fuel/spend`). Daily Mission, Games, and Observer preview do **not** spend energy. |
| **Track Lesson Pass** | Passing threshold is **>= 60%** accuracy. Awards **`+10` LMS points once per unique lesson** (`source="orbit"`, `idempotency_key="lesson:<lesson_id>"`). |
| **Daily Streak** | Passing **any 1 Track Lesson** on an `Asia/Dubai` calendar day secures that day (`orbit_daily_completions`). A missed day resets the active streak to `0`. |
| **7-Day Streak Bonus** | Every `7` consecutive completed days awards **`+100` LMS points** (`idempotency_key="week:<YYYY-MM-DD>"`). |
| **30-Day Milestone Bonus** | Reaching `30` consecutive completed days awards **`+1000` LMS points once** (`idempotency_key="milestone30"`). |
| **Daily Mission (Refill Only)** | Available **once per `Asia/Dubai` day** (`orbit_daily_fuel.daily_mission_used`). Awards **`0` LMS points** and does **not** advance streaks. Scoring **>= 60%** restores **`+2` energy** (capped at `5`). Draws due Leitner review items first, then active `in_daily_pool` DB questions. |
| **Spaced Repetition (Leitner)** | Wrong answers enter/reset to Box 1 in `orbit_review_items`. Boxes 1–4 schedule due dates at **1, 3, 7, and 14 days**. Graduating past Box 4 removes the item. |
| **Observer Preview** | Accounts with the `observer` role see **Unlimited Fuel**, never consume energy, and never write attempts or points to the database. |

### Email Reminders
- Controlled per user in `orbit_reminder_prefs` via `PUT /lms/orbit/reminder`.
- **Disabled by default.** Users choose their own local time (`HH:MM`) using their browser's IANA timezone (`reminder.timezone`).
- Background ARQ cron `send_orbit_daily_reminders` runs at `:00` and `:30` of every hour (`backend/app/workers/main.py`).
- Sends at most **1 email per lowercase email address per day**, skipping users who already passed a lesson today or already received a reminder on their local date.

---

## 3. Student Experience (`/learn/orbit`)

The student workspace is organized into four sub-tabs using the warm SpacePoint Orbit design system (`--orbit-*` tokens, light & dark themes, rounded tactile 3D nodes):

1. **Today**
   - Top telemetry strip: total Orbit LMS points, 5-bar energy tank with midnight `Asia/Dubai` countdown, and active day streak.
   - **Your Orbit** streak card with 7-day strip and reset indicator.
   - **Orbit Rewards** progress card (`+10 / lesson`, `+100` 7-day bonus, `+1000` 30-day milestone).
   - **Daily Email Reminder** card with Enabled/Disabled toggle and local timezone time picker.
   - **Daily Mission (Refill)** quick-launch card.
   - **Your next lesson** purple hero card launching straight into teaching cards.
   - **Your Mission Path**: 9 units rendered as a zigzag path of tactile 3D circular lesson nodes (`done`, `active`, `upcoming`).

2. **Tracks (`25`)**
   - Filter by audience (`All`, `School`, `University`) and search tracks/lessons.
   - Selecting a track opens its **flat Track Detail card** (solid surface + track accent border) with sequential lessons showing level, duration, question count, best score, and status.

3. **Daily Mission**
   - Runs up to 5 review / daily-pool questions without spending energy.
   - Locks after the single daily run (passed or failed) until midnight `Asia/Dubai`.
   - Shows a dedicated completion card in Observer preview mode.

4. **Games**
   - Grid of **14 interactive labs & tools** filterable by `All`, `Missions & Tools (5)`, and `Science Labs (9)`.
   - Clicking any card opens the guided presentation (`The idea` → `Thinking skills` → `Try an example` → `Your activity`, plus a `Guide` drawer):
     - **Missions & Tools:** Circuit Lab, Build Sprint (CubeSat mass/volume/power/ESD checklist), Ground Control (telemetry anomaly ops), Mission of the Day (6-try calculation puzzle), and Adaptive Question Bank.
     - **Science Labs:** Orbit Lab, Power Lab, Radio Link Lab, Rocket Lab, Earth Observation Lab, Thermal Lab, Attitude Lab, Data Lab, and Circuit Lab 2.

### Supported Question Types
- `mcq` (Multiple choice)
- `tf` (True / False)
- `numeric` (Calculated value with unit & tolerance)
- `slider` (Range estimate with min/max/step/tolerance)
- `order` (Sequence ordering)
- `match` (Pair matching)
- `hotspot` (Interactive SVG diagram selection)
- `sim` (Live interactive simulator goal check)

### Lesson Runner Safety
- Wrong answer spending the last energy unit (`1 → 0`) keeps the current feedback card mounted so students always see the explanation and can submit a passing final answer before the out-of-energy screen appears.
- `/learn/orbit` is protected by an auth guard redirecting unauthenticated visitors to `/learn/login`.

---

## 4. Portal Experience (`/lms-authoring/orbit`)

### Navigation & Role Access

| Role / Active Workspace | Sidebar Location | Scope & Tabs |
| --- | --- | --- |
| **Admin / Operations / Facilitator / LMS Author** | Under **LMS → Orbit** | Global (or filtered by cohort). Tabs: **Analysis**, **Students**, **Lessons**, **Question Bank**, **Quality Audit**. |
| **Partner Organization (`owner`, `coordinator`, `instructor`)** | Under **Organizations → Orbit** | Strictly scoped to partner organization students & cohorts. Tabs: **Analysis**, **Students**, **Lessons**. Blocked (`403`) from Question Bank, Quality Audit, Excel import, and global admin endpoints. |
| **Standalone SpacePoint Instructor** | Hidden from main sidebar | Scoped only via assigned session/editor cohorts on `/lms/instructor/orbit/*`. |

Multi-role accounts switching via `X-Active-Role` are strictly enforced server-side: switching to `organization` or `instructor` returns `403 Forbidden` on `/lms/admin/orbit/*` and scopes `/lms/instructor/orbit/*` to the active workspace.

### Portal Features by Tab

#### Analysis
- Period toggle: **Today**, **This Week** (7 days), **This Month** (30 days) in `Asia/Dubai` calendar days.
- Cohort filter dropdown backed by `/lms/{admin|instructor}/orbit/cohorts` (scoped per role).
- 4 KPI cards: **Active Learners**, **Lessons Passed** (with accuracy & avg minutes/learner), **Daily Mission Refills**, and **Active Question Bank**.
- Two responsive Recharts visualizations (`xl:grid-cols-2`):
  - **Learners & Completions** (`BarChart`: Active Learners, Lessons Passed, Daily Refills)
  - **Attempts & Accuracy** (`ComposedChart`: Attempts, Study Time, Accuracy % line)
  - Short readable X-axis labels (`"Dec 25"`), `interval="preserveStartEnd"`, `minTickGap={22}`, explicit Y-axis widths.
- **Hardest Questions** table (minimum 3 attempts in period): sorted by lowest accuracy with **most-picked wrong answer** and its share of wrong answers.

#### Students
- Paginated table (`20/page`) with search and status filter (`All students`, `With Orbit activity`, `Passed a lesson today`, `Out of energy (0/5)`).
- Columns: Student (links to `/lms-authoring/students/$userId` with `Orbit` back label), Orbit Pts, Streak, **Days Active** dot strip (or `X/30d`), Time (`minutes`), Today (`Done`/`Pending`), Energy (`X/5`), Daily Refill (`Used`/`Unused`), Lessons Passed, Accuracy, Last Active.
- Zero-cohort partner organizations still see students directly invited into or assigned to the organization's programs.

#### Lessons
- Sorted struggling-first (attempted lessons ordered by lowest average best score first).
- Displays inline progress bars color-coded by performance (`<50%` rose, `50–74%` purple, `>=75%` green).

#### Question Bank (Staff / Author Only)
- Single-row toolbar: **Search** input, **Import Excel** button, and **Add Question** button (no filter dropdowns).
- Inline toggles for **Daily Pool** (`Included` / `Excluded`) and **Status** (`Active` / `Archived`).
- **Create / Edit Modal** supports `mcq`, `tf`, `numeric`, `slider`, `order`, and `match` with `Escape` key closing and automatic lesson selection sync.
- **Import Excel Modal** contains both **Download Template (.xlsx)** (styled two-sheet workbook with `Questions` examples and `Instructions`) and the file upload area with **Preview** (`?dry_run=true`) and **Import Questions**.
  - Enforces a **10 MB** upload cap (`413` if exceeded).
  - Deduplicates by `(lesson_id, lower(prompt))` inside the file and against PostgreSQL.
  - Preserves original `A–D` column letters even when middle options are blank, validates `tolerance >= 0`, validates slider `min <= answer <= max`, and closes workbooks cleanly.

#### Quality Audit (Staff / Author Only)
- Audits active questions against real student answers:
  - **`too-hard`**: accuracy `< 25%` (min 20 answers)
  - **`too-easy`**: accuracy `> 95%` (min 20 answers)
  - **`unused-option`**: distractor picked `< 3%` of discrete choice picks (min 30 discrete choice answers)
- **Export CSV** downloads `orbit-question-quality.csv` (UTF-8 BOM, spreadsheet formula-injection neutralized).

---

## 5. Database Schema & API Reference

### Migrations (Linear Chain)
1. `a9b0c1d2e3f4_orbit_daily_completions.py` — `orbit_daily_completions`
2. `b1c2d3e4f5a6_orbit_full_persistence.py` — `orbit_daily_fuel`, `orbit_lesson_completions`, `orbit_review_items`, `orbit_reminder_prefs`
3. `c2d3e4f5a6b7_orbit_reminder_timezone.py` — `orbit_reminder_prefs.timezone`
4. `d3e4f5a6b7c8_orbit_db_catalog_and_attempts.py` — `orbit_tracks`, `orbit_lessons`, `orbit_questions`, `orbit_question_attempts`
5. `01a2b3c4d5e9_orbit_rich_telemetry.py` — `choice_index` & `duration_sec` on `orbit_question_attempts`

### Student Endpoints (`/lms/orbit/*`)
| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/lms/orbit/catalog` | Active DB-backed tracks, units, lessons, questions, and hotspot diagram metadata |
| `GET` | `/lms/orbit/state` | Fuel, streak, 7-day strip, completed lessons, due reviews, points, reminder pref |
| `POST` | `/lms/orbit/fuel/spend` | Decrements today's energy tank by 1 (min 0) |
| `POST` | `/lms/orbit/lessons/{lesson_id}/complete` | Validates active DB lesson (`404` if unknown), grades (`0/0` always fails), records attempts/reviews, awards `+10` pts & streak bonuses |
| `POST` | `/lms/orbit/reviews` | Applies Leitner review outcomes |
| `POST` | `/lms/orbit/daily-mission/complete` | Once-per-day refill-only run (`>= 60%` → `+2` fuel, `0` LMS pts) |
| `PUT` | `/lms/orbit/reminder` | Updates email reminder enabled state, minute, and IANA timezone |

### Admin / Staff Endpoints (`/lms/admin/orbit/*`)
| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/lms/admin/orbit/cohorts` | List all cohorts for filtering |
| `GET` | `/lms/admin/orbit/overview` | Period KPIs, daily breakdown series, hardest questions |
| `GET` | `/lms/admin/orbit/students/paged` | Paginated student activity table |
| `GET` | `/lms/admin/orbit/students/{user_id}` | Single-student Orbit detail |
| `GET` | `/lms/admin/orbit/lessons/paged` | Struggling-first lesson stats |
| `GET` | `/lms/admin/orbit/lessons/lookup` | Compact track/lesson list for question editor |
| `GET` | `/lms/admin/orbit/questions/paged` | Paginated question bank |
| `POST` | `/lms/admin/orbit/questions` | Create question |
| `PATCH` | `/lms/admin/orbit/questions/{question_id}` | Edit/toggle/archive question |
| `GET` | `/lms/admin/orbit/questions/quality` | Quality audit report |
| `GET` | `/lms/admin/orbit/questions/quality.csv` | Formula-safe CSV export |
| `GET` | `/lms/admin/orbit/questions/template.xlsx` | Download styled Excel import template |
| `POST` | `/lms/admin/orbit/questions/import-xlsx` | Preview (`?dry_run=true`) or bulk import (10 MB max) |

### Scoped Instructor / Organization Endpoints (`/lms/instructor/orbit/*`)
| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/lms/instructor/orbit/cohorts` | List accessible cohorts for filtering |
| `GET` | `/lms/instructor/orbit/overview` | Scoped period KPIs, daily breakdown, hardest questions |
| `GET` | `/lms/instructor/orbit/students/paged` | Scoped student activity table |
| `GET` | `/lms/instructor/orbit/lessons/paged` | Scoped lesson stats |
| `GET` | `/lms/instructor/orbit/students/{user_id}` | Scoped single-student Orbit detail (`404` if outside scope) |
