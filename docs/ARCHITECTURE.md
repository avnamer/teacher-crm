# Architecture

Current-state reference. Update this file when a feature changes the schema, an API
endpoint, an env var, a shared module, or deployment. For *why* a feature was built the
way it was, follow the spec/PR links in [docs/README.md](README.md).

## Overview

```
Phone / browser
   │
   ├── frontend (React + Vite, Netlify) ──── Supabase (Postgres, anon key, no login)
   │        │
   │        └── VITE_BACKEND_URL
   │
   └── backend (Node/Express, Render) ────── Supabase (service key)
            ├── Anthropic API   (voice-log analysis)
            └── Google Calendar (meeting sync, event creation)
```

**Frontend auth (single-user).** The whole app is behind a Google login restricted to
the owner: `AuthGate` requires a Supabase session whose email is the owner's before
rendering anything (`frontend/src/components/AuthGate.jsx`, `pages/Login.jsx`,
`lib/auth.js`). Every table's RLS is locked to that user
(`"Owner full access"`: `auth.jwt() ->> 'email' = 'avnamer@gmail.com'`), so the public
anon key can neither read nor write — verified live. The frontend email check is UX only;
RLS is the authoritative gate. Policies must wrap the JWT call as `(select auth.jwt())` so it is evaluated once per query, not per row (Disk IO; migration 2026-12-19 at the end of `supabase-setup.sql`) — keep that form in new policies. Google OAuth *Calendar* tokens live in the private
`app_private` table (RLS on, no policy), reachable only by the backend's service key —
never put secrets in a frontend-readable table.

**Backend** routes require the owner's Supabase access token (`Authorization: Bearer`,
added by `backendFetch`; checked by `backend/src/middleware/ownerAuth.js`). A new route
group needs `requireOwner` in `server.js`. Open without it: `/api/health`;
`/api/google/auth` and `/callback` (browser navigations — the callback saves tokens only
for the owner's calendar, `GOOGLE_CALENDAR_EMAIL`); and `/api/whatsapp-sync/*`, which has
its own `X-Extension-Token`. Backend tests: `cd backend && node --test test/*.test.mjs`. Don't add new
tables or policies without an owner policy, and don't make any table publicly readable.

## Frontend (`frontend/`)

| Route | Page | Purpose |
|---|---|---|
| `/contacts` | `Contacts.jsx` | Main dashboard: teacher table, column manager, recency stats, task counters, pending voice-log approvals, overdue scheduled meetings |
| `/contacts/:id` | `ContactDetail.jsx` | Teacher detail, interaction/journal history |
| `/meetings` | `Meetings.jsx` | Scheduled + past meetings (from `interactions`, `type='meeting'`), one row per real-world meeting (grouped by `meeting_group_id`), school recency, a section for meetings held at monday's office, video meetings (`metadata.location='video'`: no trip, excluded from the trips report), edit (date/content/attendees/school)/delete |
| `/schools` | `Schools.jsx` | One school on one screen (`?school=` in the URL): its teachers and their teams in that school (total teams/students), dashboard task columns each teacher hasn't done, open small tasks (teachers' action items + the admin's tasks tied to the school, closable in place), a sticky-notes board "על מה דיברנו לאחרונה" above the history (one 1-2 sentence AI note per private WhatsApp day / call / correspondence / journal entry with the school's teachers since the school's last held meeting, or all if none; cached in `metadata.note_summary`; teacher + date on hover/tap), and a meeting history (held `meeting` interactions only, merged per meeting — 10 at a time, AI short summary cached on the record). The first card on the page, "מצב בית הספר" (`components/SchoolScoreCard.jsx`), shows the radar chart (now / previous visit / average), the scores with their dates and links to past visits; the team stars and LMS teams open from a "מצב הנבחרות" header button (closed by default). The challenge-progress card under it ("התקדמות במערכת למידה") is also collapsed by default; in its students view the unit the program schedule expects now is highlighted (`currentUnit` in `lib/schoolScores.js`: the first unit whose target date has not passed). Read-only apart from closing tasks and caching summaries; logic in `lib/schools.js` |
| `/schools/visit` | `SchoolVisit.jsx` | Visit questionnaire ("בדיקת דופק", `?school=&date=`; a missing date is written into the URL; `&teacher=<contact id>` scrolls to that teacher, used by the button on the teacher's page): my teachers of the school (all its contacts if none is mine, plus anyone with a record on that date), one questionnaire per teacher or per team, school-level equipment questions, "what's missing" counter, and per teacher a "משימות פתוחות" list: the dashboard task columns that are shown there and not done yet, each with a checkbox that marks the task done at once (`setTaskDone` in `lib/teachers.js`, the same write as the contact page). The old start-of-year checklist is gone from the form; `school_visits.opening` is still stored and loaded but nothing writes new values. Opened from the school page and from meeting rows. Unsaved answers are kept as a browser draft; saving is refused if the day was saved elsewhere since the form was loaded |
| `/compare` | `Compare.jsx` | All schools of my teachers with the seven scores (sortable, old data in orange), up to 3 on one radar chart |
| `/whatsapp` | `WhatsApp.jsx` | Templates, bulk send via send queue, task-based recipient filter |
| `/whatsapp-groups` | `WhatsAppGroups.jsx` | Which WhatsApp groups the extension syncs (`whatsapp_groups.sync_enabled`), which are "קבוצת הנהלה" (`is_management`), and the task-givers' / own names (`management_settings`). The dashboard's `ManagementTasksPanel` shows `management_tasks` |
| `/voice-log` | `VoiceLog.jsx` | PWA voice dictation → AI analysis → `pending_voice_logs`; a recording opening with "משימה לעצמי" / "משימה למנהל המערכת" skips approval and goes straight to "המשימות שלי", split into tasks |
| `/mentors` | `Mentors.jsx` | Mentor directory |
| `/settings` | `Settings.jsx` | Monday board, working hours, CSV import modal, program target dates (`components/ProgramScheduleEditor.jsx`, saves by itself) |
| `/book/:contactId` | `BookMeeting.jsx` | Public booking page (outside the layout; uses legacy `meetings` table) |

Shared modules in `frontend/src/lib/`. Put new cross-page definitions here instead of
copying them into pages:

- `teachers.js`: `MENTOR` constant, "my teachers" and task-done predicates
- `interactions.js`: interaction types, icons, labels
- `whatsapp.js`: phone → E.164, template resolution, click-to-chat URL, send driver
- `adminTasks.js`: the admin's personal tasks ("המשימות שלי" panel on the dashboard) — reads/edits `metadata.action_items` on the `is_admin_row` contact's `interactions` rows; monthly recurring tasks spawn the next occurrence as a new row on mark-done
- `teams.js`: a teacher's teams ("נבחרות", `custom_fields.teams`) — which school each team belongs to (`teamSchool`), every school a teacher is linked to, grade options, teaching days/hours (`planOf`, `formatPlan`), team names for the stars and the questionnaire (`teamNames`: class + study days) and each team's optional LMS number (`lmsTeam`, `lmsTeamOf`). Edited only in `components/TeamsCard.jsx` on the teacher page
- `schoolLocations.js`: a school's pinned location (`school_locations` row; the pasted Google Maps link is resolved to coordinates by the backend) — used by the monday-trips-sync skill to price drives; the Google Maps and Waze links are built from the saved coordinates
- `schools.js`: the Schools page's derivations — school teachers, open teacher tasks (meeting copies merged), which admin tasks concern a school (linked teacher, else school/teacher name in the text as whole words; the `monday_trips_log` review task is never listed), which records count as meeting history, short-summary caching
- `programSchedule.js`: the 3D-track yearly program — challenges, holidays, stage and LMS-unit target dates (defaults + `settings.program_schedule` overrides), study-day math, Israel calendar date
- `visitQuestions.js`: the seven axes, the questions (keys are stored in `school_visits.answers`: wording may change, keys never change), opening tasks, required teacher courses
- `schoolScores.js`: all score math, computed "as of date D" from visit records and LMS snapshots; `null` = no data, never 0
- `visitForm.js`: the questionnaire's state — who it covers (`visitContacts`), completeness, form → records, which rows a save may delete, stale-form and draft checks
- `visits.js`: Supabase reads/writes for visits, LMS rows and schedule overrides; `saveVisit` (stale-form check, upsert, then delete leftovers), `ensureTeamIds`
- `scoreViews.js`: shared by the score card and `/compare` — scores of all my schools, radar series styles (the chart is `components/RadarChart.jsx`, hand-written SVG)
- `csvImport.js`: saving one imported CSV row — an existing contact (matched by phone) keeps its saved `custom_fields` and gender. The backend counterpart is `backend/src/services/whatsappCursor.js`: the sync cursor is written into `custom_fields` only after a successful read
- `lmsTeacher.js`: matching the LMS's teams to CRM teachers (by name) and students per team. A teacher with several teams is linked only by the `lmsTeam` number chosen on the teacher page (`lmsAssignments`), never by list order; without it those team stars show the school's average pace and scope, with a warning

`programSchedule.js`, `visitQuestions.js`, `schoolScores.js`, `visitForm.js`, `lmsTeacher.js`, `teams.js` and `teachers.js` are pure and tested with Node's test runner. From `frontend/`: `node --test test/*.test.mjs`. Modules the tests import must not import `lib/supabase.js`.

Any write of `contacts.custom_fields` must re-read it right before writing and change only its own keys: a page's older copy would drop newer values, including the team ids that visit answers are tied to.

- `voiceLogActions.js`: save/approve logic for voice-log routes; `mergeOrCreateMeeting` folds an approved meeting voice-log into a same-day pre-scheduled meeting's `interactions` rows (or creates a fresh group) instead of writing a disconnected row

## Backend (`backend/`)

| Endpoint | Purpose |
|---|---|
| `GET /api/health` | Health check |
| `GET /api/google/auth`, `/callback`, `/status` | Google OAuth; tokens stored in the private `app_private` table (only the owner's calendar can be connected) |
| `POST /api/google/sync-meetings` | Pull Google Calendar events into the legacy `meetings` table |
| `POST /api/google/create-event` | Create an event in the user's calendar (voice-log action items) |
| `POST /api/voice-log/analyze` | Send a transcript to Claude and get back route/teacher/summary/action items/dates, plus meeting_date/destination/distance_km/future_meetings (relative dates resolved against today, Israel time) |
| `POST /api/voice-log/admin-tasks` | Split a dictated "task for myself" into separate tasks `[{ text, due_date, monthly }]` (relative dates resolved against today, Israel time) |
| `POST /api/meetings/analyze` | Send manually typed meeting notes + meeting date to Claude; returns summary/action items/dates (frontend `lib/meetingAnalysis.js` writes them to every group row's `metadata`) |
| `POST /api/meetings/merge` | Send several records of the same meeting (`notes[]`, oldest first) + date to Claude; returns one consolidated `content` + summary/action items/dates, later notes winning on conflict. Also returns `sources` (what was taken from each record). Used by `lib/meetingAnalysis.js`: `findDuplicateMeetingClusters()` finds held meetings on the same day sharing a school or attendee, `previewMeetingMerge()` calls this endpoint, and nothing is saved until the admin approves in `MeetingMergeProposal` (dashboard banner / Meetings page) → `applyMeetingMerge()`, or rejects → `declineMeetingMerge()` |
| `POST /api/meetings/short-summary` | `{ text, brief? }` → `{ summary }`: 2-3 line summary of one history record, for the Schools page (`brief: true` = 1-2 sentences, for the sticky notes) (stored by the frontend in the record's `metadata.history_summary`) |
| `POST /api/school-location/resolve` | `{ url }` → `{ lat, lng, label, url }` from a pasted Google Maps link (share link `maps.app.goo.gl/…` or full URL). Redirects are followed by hand and only to Google hosts |
| `POST /api/whatsapp-sync/management-messages` | Extension → backend for a management group: `services/managementTasks.js` keeps only task-givers' messages, Claude extracts tasks for all mentors (`audience: all`) or Avner by name (`me`) into `management_tasks`; the group's `last_message_at` cursor advances only after success |
| `POST /api/whatsapp-sync/management-private` | Extension → backend for a private chat with a task-giver (`management_settings.private_chats`, listed in `/targets`): same extraction as management groups, the chat name stands in as sender; the cursor is stored on that `private_chats` entry |
| `GET /api/whatsapp/status` | Active send driver + capabilities |
| `POST /api/whatsapp/bulk-send` | Slot for a future `cloud_api` driver (manual click-to-chat needs no server) |
| `/api/whatsapp-sync/*` | Used only by the Chrome extension (`whatsapp-extension/`), authenticated by the `X-Extension-Token` header (`middleware/extensionAuth.js`), not a Supabase session. `GET /targets` (teachers with `custom_fields.whatsappSync` + enabled groups), `POST /messages` (`services/whatsappMerge.js`: one `whatsapp` interaction per contact per Israel day per source, dedup by `messageId` then text similarity — including same-day CRM-sent `message_sent`/`mailing_list` rows; advances the contact's sync cursor but never past an unresolved voice message; for DM batches it then runs `services/whatsappTasks.js` in the background — Claude task extraction, see `interactions` below), `POST /voice-transcribe` (Whisper + Claude summary; audio is never stored), `GET /retry-candidates`, `POST /groups`, `/sync/begin`/`progress`/`finish`, `/heartbeat` (extension sends it every 3 min, only while a WhatsApp Web tab is open; the CRM treats the extension as connected for 5 min), `/unmatched`, `/failed`, `GET /pending-request` + `POST /request-done` (manual sync requests from the CRM) |

Backend scripts (run from `backend/`, against the database in `backend/.env`):
`scripts/whatsapp-tasks-dry-run.mjs <contact-id>…` prints the tasks Claude finds in a contact's stored WhatsApp DMs (no writes); `scripts/action-items-assignee-backfill.mjs` tags open call/meeting action items saved before `assignee` existed — preview (plan file) then `--save`; `scripts/whatsapp-tasks-backfill.mjs` runs task extraction on DM rows without `tasks_analyzed_at` — preview first (writes a plan file), then `--save` saves exactly that plan.

## Database (Supabase, `supabase-setup.sql`)

`supabase-setup.sql` is the schema **plus appended migrations**, in the order they were
applied. Add new changes at the end; don't edit earlier statements.

| Table | Holds |
|---|---|
| `contacts` | Teachers (plus an admin pseudo-row, `custom_fields.is_admin_row`). `custom_fields` JSONB holds Monday data, task checkbox values, `mentor_name`, `_manual_edit`, `teams` (up to 3 `{ grades, students, school?, schedule?, prep? }` — `schedule`/`prep` = `{ [day 0=Sun..5=Fri]: [hours 1..8] }` for lessons / prep lessons; `grades` is one or more of ז'/ח'/ט' (a mixed-age class has several); each team has a stable `id`, which `school_visits.team_id` refers to (kept by `TeamsCard`; the visit form gives one to a multi-team teacher's teams that lack it); `lib/teams.js` also reads an older single `grade` string — `school` only counts when `teaches_other_school` is true; otherwise every team belongs to `contacts.school`; see `lib/teams.js`) |
| `interactions` | Every touchpoint: `type` ∈ `message_sent`, `mailing_list`, `correspondence`, `meeting`, `phone_call`, `journal`, `whatsapp` (synced chat: `metadata.source` `dm`/`group`, `group_id`/`group_name`, `messages[]` with `messageId`/`timestamp`/`sender`/`kind` and, for voice, `transcript`/`summary`/`transcriptionStatus`/`transcriptionRetries`; tasks Claude found in the chat go in `action_items` with `source: 'whatsapp'` + `message_date`, and `tasks_analyzed_at` marks an analyzed day row). Admin-contact rows created from WhatsApp tasks: `type: 'journal'`, `metadata.source: 'whatsapp'`, `whatsapp_contact_id` / `whatsapp_contact_name` / `message_date`, one task each. `metadata` JSONB keys include `column_label` (journal), `action_items` / `transcript` / `mentioned_dates` (voice log; on call/meeting rows each action item carries `assignee` `admin`/`teacher`/`both` — `admin` and `both` are also listed in the dashboard's "המשימות שלי", meeting copies shown once and updated together, see `lib/adminTasks.js`), `admin_meeting` / `destination` / `distance_km` / `cost` (₪ ticket price for public transport, optional) (פגישה מנהלית — a trip with no school/teacher: a `meeting` row on the `is_admin_row` contact, `content` = purpose; see `lib/adminMeetings.js`), `meeting_status` / `meeting_group_id` / `attendees` / `school` / `location` (meetings — `location: 'monday_office'` = held at monday's office instead of the school; shown in its own section on the Meetings page and as "במשרד" in the trip report, see `isOfficeMeeting()` in `lib/meetings.js`; `school` = school picked by hand on the edit form for a teacher who teaches in two schools; overrides the automatic school on the Meetings and Schools pages; one row per attendee per real-world meeting, all sharing one `meeting_group_id`; `attendees` lists the *other* attendees' names on each row; `summary` / `ai_analyzed_content` from AI analysis; `merged_sources` = the original notes of same-day records merged into this meeting; `not_duplicate_of` = group ids the admin said are separate meetings; `saved_at` = when the meeting was last saved, used to order same-day records), `sent_via` / `recipient_count` (bulk WhatsApp), admin tasks on the `is_admin_row` contact: per action item `recurrence` (`{type:'monthly', day}`) / `done_at` / `next_row_id`, per row `source` (`voice_pwa` / `admin_panel` / `recurring` / `voice_task` — dictated straight from the voice log, one task per row, full `transcript` kept) `monday_trips_log` (the trips review task added by the `monday-trips-sync` skill — not shown on the Schools page) and `tasks_cleared` (all tasks of a recording removed — the row is kept), `history_summary` / `history_summary_of` (Schools page: AI short summary of a record that had no `summary`, and a fingerprint of the text it was made from — regenerated when the text changes), `responded` (message/mailing rows only — whether the teacher actually replied; see `countsTowardRecency()` in `lib/interactions.js`, gates the dashboard's "last contact" recency) |
| `pending_voice_logs` | Unapproved voice-log analyses, scoped by `mentor_name`. Routes: teacher_call, admin_task, teacher_task, management_task, new_task_column, future_meeting, admin_trip. `extra` JSONB: { meeting_date, destination, distance_km, future_meetings } |
| `settings` | Single row, **frontend-readable**: Monday board, working hours, `contacts_columns` (column config JSONB), `program_schedule` (changed program target dates only, over the defaults in `lib/programSchedule.js`). Never store secrets here |
| `app_private` | Secrets reachable only by the backend service key (RLS on, no policy): `google_calendar_tokens` |
| `mentors` | Mentor directory |
| `message_templates` | WhatsApp templates |
| `meetings` | **Legacy**: Google Calendar sync only. Still read by `ContactDetail.jsx` and `/book`, but not by the Meetings page |
| `scheduled_messages` | Written by `WhatsApp.jsx` but not consumed by anything |
| `whatsapp_auth` | Unused since the move to click-to-chat |
| `whatsapp_groups` | Groups the extension has seen; `sync_enabled` set from `/whatsapp-groups` |
| `whatsapp_sync_state` | Single row (`id='global'`): last run status/error, progress, failed teachers, unmatched group senders, extension heartbeat |
| `management_settings` | Single row: `task_givers` (WhatsApp names of Benny/Mika), `my_names`, `private_chats` (`[{name, phone, last_message_at}]` — private chats with them that are scanned too), `new_tasks_seen` (`{management, admin}` ISO timestamps — "משימה חדשה" marker, see `lib/newTasks.js`) |
| `management_tasks` | Management tasks: text, `audience`, sender, group, original message, `due_date`, `done`. Found by the sync (groups and private chats), or added by hand via the "משימה מהנהלת טק סקול" checkbox on a new task / an approved "משימה אישית לי" voice log (`sender_name` = "הוספה ידנית" / "הקלטה קולית", no group or message) |
| `school_locations` | One row per school name: `maps_url`, `lat`, `lng`, `label`. Set from the "📍 מיקום בית הספר" card on the Schools page (migration at the end of `supabase-setup.sql`, owner-only RLS) |
| `school_monday_days` | One row per school name: `day_date`, `status` (`approved`/`pending`/`problem`/`text`), `note`. **One-way sync from the monday Mentor Hub board** — written only by `scripts/sync-monday-days.mjs` (service key); RLS is select-only, the app just displays it (Schools page card + two read-only teacher columns in Contacts) |
| `school_team_progress` | Same as `school_challenge_progress` plus `team` (the LMS team number inside the school) and `teacher_name` (first name as in the CSV); all courses, incl. teacher-only ones. Written only by the import script from a **by-team** CSV (which also writes the per-school sum of the אתגר courses to `school_challenge_progress`). RLS select-only. Schools page "לפי נבחרת" view (`lib/teamProgress.js`, `components/TeamProgress.jsx`): matches each LMS team to a CRM teacher of the school by name; students denominator = the teacher's CRM team size (paired by order for multi-team teachers), falling back to the LMS `registered` |
| `school_challenge_progress` | (dashboard `ProgressSyncBanner` shows the age of `as_of`, red after 7 days) One row per (school, role `students`/`teachers`, challenge, unit, `as_of`): `entered`, `registered`. Each import is a **snapshot** keyed by `as_of`; older snapshots are kept (needs the PK migration at the end of `supabase-setup.sql`). **Imported from the 3D-center CSV** by `scripts/import-school-progress.mjs <csv> [--apply]` (service key; school names mapped to CRM names via `scripts/school-progress-aliases.json`; re-importing the same `as_of` replaces only that snapshot). RLS select-only. The Schools page's progress banner (`lib/schoolProgress.js`) recomputes percentages from the school's real headcount (students = sum of team students, teachers = CRM teachers), not from `registered`; ≥33% = passed. Each bar also shows black ticks (with the date) for the values at the previous up to 4 syncs; ticks equal to the current value are dropped, a drop is red |
| `whatsapp_sync_requests` | Manual "sync now" requests from the CRM, polled by the extension once a minute (only while a WhatsApp Web tab is open) |
| `school_team_metrics` | One row per (school, LMS team, challenge, `as_of`): `logged_14d`, `completed` (JSON: `"0"` intro, `"1"`..`"6"` units), `submitted`, `dropped`, `avg_videos`, `avg_seconds`, `total_videos`. NULL = the source didn't give it. Written by the import script from Gaya's **usage** CSV (`--as-of` on the command line); since 2026-12-26 `submitted` is instead counted by hand on the LMS submissions page (il-lms.techschool.org → הגשות וציונים → הנבחרות שלי, one row per student) and written directly, replacing Gaya's figure. RLS select-only. `submitted` also replaces the entered count of challenge 1 unit 06 in the Schools progress card (`withSubmissions` in `lib/schoolProgress.js`) and feeds the all-schools list with teachers to call (`components/SubmissionsCard.jsx`, shown when no school is picked; the per-teacher and per-team figures are in `lib/submissionCalls.js`). Feeds the star axes (`lib/schoolScores.js`): `studentScope` (logged in last 14 days, 80% of the team = 10), `completion` (due units completed, 80% = 10), `submission` (75% of the team = 10), `depth` (videos watched / videos in the challenge; page time is shown, not scored). No row = "no data" |
| `school_visits` | Visit questionnaire records, raw answers only (`answers`, `stages`, `opening`, `note`) — scores are never stored, `lib/schoolScores.js` computes them. One row per (`school`, `contact_id`, `team_id`, `visit_date`). `team_id` null = all of the teacher's teams; `contact_id` null = the school-level equipment row. Owner full access; the SQL block also grants `authenticated` and `service_role` (new tables are not exposed without a GRANT) |

Per-teacher WhatsApp sync config lives in `contacts.custom_fields`: `whatsappSync`, `whatsappGroupAliases`, and the cursors `whatsappLastMessageAt` / `whatsappLastGroupMessageAt` (written by the backend; `ContactDetail.jsx` re-reads `custom_fields` before saving so it can't clobber them).

## Deployment

| Part | Host | Details |
|---|---|---|
| Frontend | Netlify, site `comforting-pegasus-780af0` | Base `frontend`, build `npm run build`, publish `dist`. **Production branch: `main`**. Every production deploy costs credits (see [CLAUDE.md](../CLAUDE.md)) |
| Backend | Render, service `teacher-crm-backend` (free) | `https://teacher-crm-backend.onrender.com`, root `backend`, start `npm start`. Spins down when idle (~30–50s cold start). Auto-deploy branch was originally `feature/mentors-page`; confirm in the Render dashboard that it now tracks `main`. CORS also allows this site's Netlify Deploy Previews (`deploy-preview-<n>--…`), which work against the real data; signing in there also needs the preview URL pattern in Supabase Redirect URLs |
| Database | Supabase project `teacher-crm` (ref `ltfguyjrwrcghllvrixu`) | Free tier auto-pauses; see the `run-teacher-crm` skill for resuming. Auth → URL Configuration → Redirect URLs must include the exact local dev URL (`http://localhost:5173/**`) or Google login silently redirects to the production Netlify site instead |
| Google OAuth | Google Cloud client "Teacher-CRM" | Redirect URIs for localhost and Render. The consent screen shows "Onshape Academy" (cosmetic) |

## Environment variables

**`frontend/.env.local`** (Netlify env vars in production)
`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_BACKEND_URL`,
`VITE_ALLOWED_EMAIL` (optional; the login-allowed owner email, defaults to
`avnamer@gmail.com` — UX only, RLS is the real gate)

**`backend/.env`** (Render env vars in production)
`SUPABASE_URL`, `SUPABASE_SERVICE_KEY`, `ANTHROPIC_API_KEY`, `OPENAI_API_KEY` (Whisper,
WhatsApp voice messages), `WHATSAPP_EXTENSION_TOKEN` (shared secret with the extension), `GOOGLE_CLIENT_ID`,
`GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, `WHATSAPP_DRIVER` (optional, default
manual), `PORT` (optional)

### Handling secrets: lessons learned

- Don't copy a secret out of a rendered chat message. The chat app masks key-like
  strings, and copying the masked text has produced corrupted values more than once.
  Write the value to a local file and copy it from there.
- In Render's bulk env-var editor, reveal (👁) every secret field before saving. A field
  left in its masked state can be silently overwritten.
