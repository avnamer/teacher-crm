---
name: slack-school-sync
description: Use when the user wants to sync school learning-platform progress from the Slack bot Gaya (monday agent, channel tech-school-lms) into the Teacher CRM — phrases like "סנכרן בתי ספר מ-Slack", "תבקש מגאיה עדכון", "עדכן התקדמות בתי ספר", "sync school progress", "refresh from Gaya". Asks Gaya for the CSV in Slack via Chrome, downloads it, dry-runs the import, and applies it after the user's OK.
---

# Sync school progress: Gaya (Slack) → CRM

Gaya is a **monday agent bot**, not an MCP. She answers only when tagged (`@Gaya`) in the channel
`tech-school-lms` or inside one of its threads. Her data refreshes **about once a week**, so
asking more often returns the same "נכון ל" timestamp — that is expected, not a failure.

- Channel: https://app.slack.com/client/T0CK48SJB3Q/C0CGYPS2EAZ
- Existing thread with the CSV conversation: the 12:08 message "אני רוצה לדעת בבתי הספר השונים שלי להיכן הם הגיעו…" (open its replies).
- Import script: `scripts/import-school-progress.mjs` (dry run by default; `--apply` saves the file as a snapshot keyed by its "נכון ל" date and KEEPS older snapshots, so the Schools page can draw trend ticks; re-importing the same date replaces only that snapshot). Name mapping: `scripts/school-progress-aliases.json` (unknown names abort).
- Reply in Hebrew, short, no jargon.

## Status (2026-12-26)
- `#tech-school-lms` is disconnected since 2026-12-19 (the workspace's Slack Pro trial ended). Check it is back before trying a sync.
- Submissions no longer come from Gaya: count them on https://il-lms.techschool.org/ ("הגשות וציונים" → "הנבחרות שלי", one row per student: school, team) and write `school_team_metrics.submitted` (one row per LMS team, 0 where none). Replace, never add to Gaya's figure.

## Permissions (user approved the *flow* on 2026-11-19; keep these rules)
- Sending the request to Gaya = a message on the user's behalf. The user authorized sending
  the standard prompt below when they ask for this sync. Don't send anything else/different without asking.
- Downloading the CSV from Gaya's link = authorized for this flow; say file name + size afterwards.
- `--apply` only after showing the dry-run summary and getting a yes **in this chat** (unless the
  user's request already said "ייבא"/"תעדכן את המערכת").
- Send in the **thread only** — leave "Also send to tech-school-lms" unchecked.

## Steps
1. Load the Chrome tools in ONE ToolSearch call (`tabs_context_mcp`, `tabs_create_mcp`/`navigate`,
   `computer`, `find`, `read_page`, `get_page_text`, `browser_batch`). Open the channel in a new tab
   (it is already signed in). If Slack asks for sign-in, stop and ask the user.
2. Open the thread (click "N replies" under the 12:08 school-progress message).
3. In the thread reply box type `@Gaya`, wait for autocomplete, press Enter to pick **Gaya (APP)**,
   then type the rest of the prompt. Use `shift+Return` for line breaks (plain Enter sends).
   Send with Enter. Prompt (after the mention):

   > צרי לי קובץ CSV עם נתוני ההתקדמות של התלמידים והמורים בבתי הספר שלי **לפי נבחרת**, עם עמודות "נבחרת" ו"שם המורה" (לכל בית ספר, נבחרת, תפקיד ויחידה). תוכנית: תלת מימד, ליגת מרכז. בתי הספר: אולפנית מבשרת ברוך, אל-בירוני גת, בית ספר למחוננים בקה, התיכון ב' טירה, אבן אל-הית'ם בקה, עמל טייבה, אל-אנדלוס בקה, אל-נג'אח טייבה, תיכון חטיבה חדרה, אמית נתיבות דרור. קורסים: אתגר 00, אתגר 01. בנוסף אם אתגר 2 או 3 או 4 גם נפתחו אז שלחי לי גם את המידע עליהם. בנוסף, כללי את כל הקורסים והתכנים האחרים שבנתונים, כולל הקורסים למורים. כל היחידות. לכל בית ספר, תפקיד (תלמידים ומורים) ויחידה: כמה רשומים, כמה נכנסו ליחידה, אחוז מהרשומים, והאם עברו 33%. תוסיפי עמודה "נכון ל" עם תאריך ושעת הנתונים. תשלחי קישור להורדה שעובד ישירות מסלאק, ולצידו שתי טבלאות סיכום: אחת לתלמידים ואחת למורים, עם היחידה הרחוקה ביותר שעברה 33% בכל בית ספר.
   >
   > אם הקישור לא נפתח, כתוב "הקישור לא נפתח" ואשלח חדש.

4. Wait for her reply (~1–3 min; poll with `wait` 10s ×N + screenshot). Find her newest message with
   `find`/`read_page` and take the CSV download link ("הורדת הקובץ (CSV)" or "להורדת …csv"; `href` on
   files.monday.com, a presigned URL valid ~1 hour). If the link fails, reply in the thread
   "הקישור לא נפתח" and wait for a new one.
5. Download into a **new empty folder in the scratchpad** with `curl -sS --fail -o <dir>/school_progress_3d_center.csv "<url>"`.
   Check size / `wc -l` / header (columns are read by name): `בית ספר,נבחרת,שם המורה (שם פרטי),תפקיד,קורס,יחידה,רשומים,נכנסו ליחידה,אחוז מהרשומים,הגיעו ל-33%,נכון ל`.
   Without a `נבחרת` column the script treats it as the old school-level file — the per-team view won't update.
6. Dry run: `node scripts/import-school-progress.mjs <csv>`. Report rows, school count, team count (21 on 2026-11-25) and the "נכון ל" date.
   - If "נכון ל" equals the date of the last import → tell the user nothing is new (Gaya refreshes weekly) and stop. If her reply already says the data did not change, don't even download.
     Importing the same date REPLACES that snapshot: never apply a smaller file over it (one limited to the אתגר courses, ~407 rows, would delete the teacher-only courses; the full file was 1,924 rows on 2026-11-25).
   - If the file has only אתגר courses despite the prompt, tell the user before applying: the "קורסים למורה" section will be empty for that sync.
   - Unknown school name → script aborts; add the alias to `scripts/school-progress-aliases.json` (CRM name is the target) after confirming the match with the user, then re-run.
   - Note Gaya has hallucinated a school name before ("התיכון הטכנולוגי חדרה" instead of "תיכון חטיבה חדרה"); the CRM name is the source of truth.
7. After approval: `node scripts/import-school-progress.mjs <csv> --apply` → expect "הסנכרון נשמר".
8. Close the Chrome tab you opened. Tell the user: rows imported, "נכון ל" date, and that the app
   (Schools page) reads the table — nothing to deploy (data only, no code change, no Netlify credits).

## Every sync: ask what else she has (user's standing request, 2026-12-10)
After sending the CSV prompt, send this in the thread of the user's 29.11 question
"איזה עוד מידע את יכולה לתת לי…" (the user authorized it for every sync):

> עודכנת מאז. פרטי בבקשה את רשימת סוגי המידע העדכנית שאת יכולה לתת לי על בתי הספר שלי (תלת מימד, ליגת מרכז), ולכל סוג: באיזו רמה (בית ספר, נבחרת, מורה, יחידה), נכון לאיזה תאריך, ואם אפשר לקבל אותו בקובץ CSV. צייני מה חדש לעומת התשובה הקודמת שלך. בנוסף תני לי: כמה תלמידים בכל בית ספר ונבחרת הגישו כל אחד מחלקי האתגר. בלי שמות או פרטים אישיים של תלמידים.

Compare her answer with [gaya-capabilities.md](gaya-capabilities.md). Tell the user what is **new**, then
**consult before storing anything new**: is it relevant, and if so how and where on the site. Don't build
or import new kinds of data without that decision. Record it in the list. Do this even when the CSV data
did not change.

## Usage figures (star axes) — ask at every sync (user decision 2026-12-10)
After the progress CSV, send in the same thread as the "what else do you have" question:

> אני צריך בקובץ CSV, לבתי הספר שלי לפי נבחרת (תלת מימד, ליגת מרכז): (1) כמה תלמידים נכנסו למערכת ב-14 הימים האחרונים. (2) לכל יחידה באתגר: כמה תלמידים השלימו אותה. (3) כמה תלמידים הגישו (מספר, לא אחוז). (4) ממוצע לנבחרת של מספר הסרטונים שנצפו לתלמיד ושל הזמן בדף לתלמיד, אחרי הורדת שליש התלמידים עם השימוש הנמוך ביותר, וכמה סרטונים יש בסך הכל. אם משהו לא אפשרי, כתבי מה, למה, ומה גיא צריך להוסיף. בלי שמות או פרטים אישיים של תלמידים.

She usually can't attach it: her link needs a monday login. Reply "הקישור לא נפתח" and she pastes the CSV as text
in the message; save it to the scratchpad. Header: `school_number,school,team,students_registered,students_logged_in_last_14_days,completed_intro,completed_u01..u06,students_submitted,students_dropped_lowest_third,avg_videos_watched_per_student,avg_seconds_on_page_per_student,total_videos_in_challenge`.
It has no date column — take "נכון ל" from her message:
`node scripts/import-school-progress.mjs <file.csv> --as-of "dd.mm.yyyy hh:mm" [--apply]` -> table `school_team_metrics`.
Check that the sum of the 14-day column matches the total she states. Challenge 1 only for now (`challenge: 1` in the script).

## Notes
- By-team files write two tables: `school_team_progress` (everything) and `school_challenge_progress` (school sum, אתגר courses only). Teacher first names come from the LMS and are matched to CRM teachers in the app; if the Schools page shows "לא נמצא מורה מתאים ב-CRM", the CRM name differs from the file.
- Since about 2026-11-26 Gaya may append "The files could not be attached" — the link in her message still works.
- Needs `backend/.env` with `SUPABASE_SERVICE_KEY`; the script bypasses RLS and adds a snapshot (needs the PK-with-`as_of` migration from the end of `supabase-setup.sql`, run once in the Supabase SQL editor).
- Gaya cannot be scheduled from here; a fully automatic sync would need her owner (גיא מזרחי) to
  grant API/MCP access, or a Slack app token — out of scope for this skill.
- Slack's MCP connector (plugin:finance:slack) needs `/mcp` authorization; until then this skill uses Chrome.
- Don't commit the downloaded CSV (contains school data); it lives in the scratchpad only.
