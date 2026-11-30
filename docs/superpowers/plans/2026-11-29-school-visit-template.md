# School Visit Template & School Radar Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A per-team visit questionnaire that shows what was not asked yet, plus a seven-axis (0–10) radar chart per school, comparable over time and between schools.

**Architecture:** All schedule, scoring and form logic lives in pure modules under `frontend/src/lib/` and is tested with `node --test`. One new Supabase table (`school_visits`) stores raw answers; scores are never stored, they are computed "as of date D". Thin React pages and components render the results.

**Tech Stack:** React 19, react-router 7, Tailwind 4, Supabase JS, hand-written SVG, Node's built-in test runner. No new dependencies.

**Spec:** [2026-11-29-school-visit-template-design.md](../specs/2026-11-29-school-visit-template-design.md)

---

## Ground rules

- Work only in the worktree `C:\Users\Avner\teacher-crm\.claude\worktrees\school-visit-template`, branch `feature/school-visit-template`. Do not switch branches in the main checkout.
- Stage specific files. Never `git add -A`.
- **Do not push and do not open a PR.** The user decides when (see `CLAUDE.md`, Netlify credits).
- All UI text is Hebrew, RTL (the `body` is already `direction: rtl`).
- Dates are ISO strings `YYYY-MM-DD` and compare correctly with `<`.
- Modules that tests import must not import `lib/supabase.js` (it needs `import.meta.env`). Pure modules may import only other pure modules: `teams.js`, `teachers.js`, `programSchedule.js`, `visitQuestions.js`, `lmsTeacher.js`.
- Every commit message ends with the line `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.
- Run tests from `frontend/`: `node --test test/*.test.mjs`

## File map

| File | Action | Responsibility |
|---|---|---|
| `frontend/src/lib/programSchedule.js` | create | dates, holidays, stage/unit targets |
| `frontend/src/lib/visitQuestions.js` | create | axes, questions, opening tasks, required teacher courses |
| `frontend/src/lib/lmsTeacher.js` | create | `matchTeacher` and `crmStudentsPerTeam`, moved out of `teamProgress.js` so they are testable |
| `frontend/src/lib/schoolScores.js` | create | all score math |
| `frontend/src/lib/visitForm.js` | create | form state, completeness, form → records |
| `frontend/src/lib/visits.js` | create | Supabase reads/writes |
| `frontend/src/pages/SchoolVisit.jsx` | create | questionnaire |
| `frontend/src/components/RadarChart.jsx` | create | SVG radar |
| `frontend/src/components/SchoolScoreCard.jsx` | create | radar + table on the school page |
| `frontend/src/pages/Compare.jsx` | create | all schools table + overlay |
| `frontend/src/components/ProgramScheduleEditor.jsx` | create | edit target dates |
| `frontend/src/lib/teamProgress.js` | modify | import `matchTeacher` |
| `frontend/src/components/TeamsCard.jsx` | modify | keep a stable `id` per team |
| `frontend/src/App.jsx`, `pages/Schools.jsx`, `pages/Meetings.jsx`, `pages/Settings.jsx` | modify | routes and entry points |
| `supabase-setup.sql` | modify | append migration |

---

### Task 1: Program schedule

**Files:**
- Create: `frontend/src/lib/programSchedule.js`
- Test: `frontend/test/programSchedule.test.mjs`

- [ ] **Step 1: Write the failing test**

```js
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  studyDaysBetween, resolveSchedule, currentChallenge, dueStageChallenge, unitDueDates, shownChallenges, addDays,
} from '../src/lib/programSchedule.js'

const schedule = resolveSchedule()

test('study days skip holidays', () => {
  assert.equal(studyDaysBetween('2026-11-07', '2026-11-29'), 22)
  assert.equal(studyDaysBetween('2026-12-05', '2026-12-20'), 8) // 15 days minus Hanukkah (7)
  assert.equal(studyDaysBetween('2026-11-29', '2026-11-28'), 0)
})

test('addDays crosses months', () => {
  assert.equal(addDays('2026-10-31', 1), '2026-11-01')
  assert.equal(addDays('2026-11-01', -1), '2026-10-31')
})

test('challenge 1 uses the fixed stage dates', () => {
  assert.deepEqual(schedule[0].stages, {
    brief: '2026-10-31', research: '2026-11-07', sketch: '2026-11-14',
    model: '2026-11-28', print: '2026-12-19', present: '2026-12-26',
  })
})

test('challenges 2-4 get six increasing computed dates ending on the group deadline', () => {
  for (const c of schedule.slice(1)) {
    const dates = Object.values(c.stages)
    assert.equal(dates.length, 6)
    assert.deepEqual(dates, [...dates].sort())
    assert.equal(dates[5], c.groupDeadline)
    assert.ok(dates[0] > c.publish)
  }
})

test('overrides replace single dates', () => {
  const s = resolveSchedule({ 1: { stages: { model: '2026-12-01' }, units: { 2: '2026-11-03' } } })
  assert.equal(s[0].stages.model, '2026-12-01')
  assert.equal(s[0].stages.brief, '2026-10-31')
  assert.equal(unitDueDates(s[0], [1, 2, 3])[2], '2026-11-03')
})

test('unit dates end on the student deadline', () => {
  const due = unitDueDates(schedule[0], [1, 2, 3, 4, 5, 6])
  assert.equal(due[6], '2026-12-20')
  assert.ok(due[1] < due[2])
})

test('current and due challenge', () => {
  assert.equal(currentChallenge(schedule, '2026-10-01'), null)
  assert.equal(currentChallenge(schedule, '2026-11-29').number, 1)
  assert.equal(dueStageChallenge(schedule, '2026-10-28'), null)
  // challenge 2 is published but nothing in it is due yet
  assert.equal(dueStageChallenge(schedule, '2026-12-28').number, 1)
  assert.deepEqual(shownChallenges(schedule, '2026-12-28').map(c => c.number), [1, 2])
  assert.deepEqual(shownChallenges(schedule, '2026-11-29').map(c => c.number), [1])
})
```

- [ ] **Step 2: Run it** — `node --test test/programSchedule.test.mjs` → FAIL (`Cannot find module`).

- [ ] **Step 3: Implement**

```js
// The 3D-track yearly program ("סילבוס תלמידים תשפ״ז"): challenges, holidays and target dates.
// Pure module. Dates are ISO 'YYYY-MM-DD'. Edits made in the app are stored as overrides
// (settings.program_schedule) and merged on top of these defaults by resolveSchedule().

export const STAGES = [
  { key: 'brief', label: 'Design Brief' },
  { key: 'research', label: 'מחקר' },
  { key: 'sketch', label: 'שרטוט' },
  { key: 'model', label: 'מידול' },
  { key: 'print', label: 'הדפסה' },
  { key: 'present', label: 'הצגה' },
]

export const HOLIDAYS = [
  ['2026-09-11', '2026-09-13'], ['2026-09-20', '2026-09-21'], ['2026-09-25', '2026-10-03'],
  ['2026-12-06', '2026-12-12'], ['2027-03-23', '2027-03-24'], ['2027-04-13', '2027-04-28'],
  ['2027-06-10', '2027-06-11'],
]

// stages: null = computed by spreading the study days between publish and the group deadline.
const CHALLENGES = [
  {
    number: 1, name: 'הטוטם', publish: '2026-10-25', studentDeadline: '2026-12-20', groupDeadline: '2026-12-27',
    stages: { brief: '2026-10-31', research: '2026-11-07', sketch: '2026-11-14', model: '2026-11-28', print: '2026-12-19', present: '2026-12-26' },
  },
  { number: 2, name: 'הקורנפלקס', publish: '2026-12-27', studentDeadline: '2027-01-31', groupDeadline: '2027-02-14', stages: null },
  { number: 3, name: 'מתחשבים', publish: '2027-02-14', studentDeadline: '2027-03-14', groupDeadline: '2027-03-28', stages: null },
  { number: 4, name: 'Makeathon', publish: '2027-03-28', studentDeadline: '2027-05-23', groupDeadline: '2027-05-31', stages: null },
]

export function addDays(iso, n) {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

/** An instant (or today) as a calendar date in Israel. */
export function israelDate(value = Date.now()) {
  return new Date(value).toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' })
}

export function isHoliday(iso) {
  return HOLIDAYS.some(([from, to]) => iso >= from && iso <= to)
}

function studyDayList(from, to) {
  const days = []
  for (let d = addDays(from, 1); d <= to; d = addDays(d, 1)) if (!isHoliday(d)) days.push(d)
  return days
}

/** Study days after `from` up to and including `to`. */
export function studyDaysBetween(from, to) {
  return studyDayList(from, to).length
}

/** `n` targets spread evenly over the study days after `from`; the last one is the last study day up to `to`. */
export function spreadDates(from, to, n) {
  const days = studyDayList(from, to)
  return Array.from({ length: n }, (_, i) => days[Math.ceil(((i + 1) * days.length) / n) - 1] || to)
}

/** Defaults merged with overrides: { "<challenge>": { stages: {key: date}, units: {position: date} } } */
export function resolveSchedule(overrides) {
  return CHALLENGES.map(c => {
    const o = overrides?.[c.number] || {}
    const computed = c.stages || Object.fromEntries(
      spreadDates(c.publish, c.groupDeadline, STAGES.length).map((date, i) => [STAGES[i].key, date])
    )
    return { ...c, stages: { ...computed, ...(o.stages || {}) }, unitOverrides: o.units || {} }
  })
}

export function currentChallenge(schedule, date) {
  return schedule.filter(c => c.publish <= date).pop() || null
}

/** The latest published challenge that already has a stage whose target passed. */
export function dueStageChallenge(schedule, date) {
  return schedule.filter(c => c.publish <= date && STAGES.some(s => c.stages[s.key] < date)).pop() || null
}

/** Challenges the questionnaire shows: the one scores come from, plus a newer one with nothing due yet. */
export function shownChallenges(schedule, date) {
  return [...new Set([dueStageChallenge(schedule, date), currentChallenge(schedule, date)])].filter(Boolean)
}

/** { position: targetDate } for a challenge's LMS units. `positions` must be sorted. */
export function unitDueDates(challenge, positions) {
  const dates = spreadDates(challenge.publish, challenge.studentDeadline, positions.length)
  return Object.fromEntries(positions.map((p, i) => [p, challenge.unitOverrides?.[p] || dates[i]]))
}
```

- [ ] **Step 4: Run** `node --test test/programSchedule.test.mjs` → 7 tests PASS.

- [ ] **Step 5: Commit** — `git add frontend/src/lib/programSchedule.js frontend/test/programSchedule.test.mjs` / `feat: program schedule with holidays and target dates`

---

### Task 2: Question definitions and `matchTeacher` extraction

**Files:**
- Create: `frontend/src/lib/visitQuestions.js`, `frontend/src/lib/lmsTeacher.js`
- Modify: `frontend/src/lib/teamProgress.js:1-20`

- [ ] **Step 1: Create `visitQuestions.js`**

```js
// What the visit questionnaire asks. Question keys are stored in school_visits.answers:
// wording may change, keys never change and are never reused.

export const AXES = [
  { key: 'schedule', label: 'עמידה בלו"ז התוכנית', short: 'לו"ז' },
  { key: 'studentPace', label: 'קצב תלמידים במערכת למידה', short: 'קצב במערכת' },
  { key: 'studentScope', label: 'היקף שימוש תלמידים במערכת למידה', short: 'היקף במערכת' },
  { key: 'teacherLms', label: 'שימוש המורה במערכת למידה', short: 'מורה במערכת' },
  { key: 'creation', label: 'עשייה ויצירה של התלמידים', short: 'עשייה ויצירה' },
  { key: 'atmosphere', label: 'אווירה בכיתה (ציון המורה)', short: 'אווירה' },
  { key: 'equipment', label: 'תשתית וציוד', short: 'תשתית וציוד' },
]

export const PACE_STATUS = { ahead: '🟢 מקדימה', on_time: '🔵 בזמנים', late: '🔴 מאחרת' }

export const SCALE_HINT = '0 = בכלל לא · 5 = חלק מהתלמידים או חלק מהזמן · 10 = כמעט כולם כמעט תמיד'

export const CREATION_QUESTIONS = [
  { key: 'creation_in_class', text: 'כמה התלמידים עושים בפועל בשיעור?' },
  { key: 'creation_independent', text: 'כמה הם עובדים באופן עצמאי?' },
  { key: 'creation_models', text: 'כמה הם יוצרים מודלים והדפסות?' },
  { key: 'creation_submissions', text: 'כמה הם מגישים תוצרים?' },
]

export const ATMOSPHERE_QUESTION = { key: 'atmosphere', text: 'המורה, איזה ציון מ-0 עד 10 מגיע לאווירה בכיתה?' }

export const SCALE_QUESTIONS = [...CREATION_QUESTIONS, ATMOSPHERE_QUESTION]

export const EQUIPMENT_QUESTIONS = [
  { key: 'equipment_care', text: 'שומרים על הציוד של טק סקול?' },
  { key: 'equipment_computers', text: 'יש מחשבים זמינים לתלמידים?' },
  { key: 'equipment_working', text: 'הציוד תקין?' },
  { key: 'equipment_internet', text: 'האינטרנט יציב ומהיר?' },
]

export const EQUIPMENT_OPTIONS = [
  { value: 'yes', label: 'כן', score: 10 },
  { value: 'partial', label: 'חלקית', score: 5 },
  { value: 'no', label: 'לא', score: 0 },
]

export const STAGE_STATUSES = [
  { value: 'done', label: 'בוצע' },
  { value: 'in_progress', label: 'בתהליך' },
  { value: 'not_started', label: 'לא התחיל' },
]

// Start-of-year checklist (not scored). Set taskColumnKey to a dashboard task column's key to read
// the status from it instead of asking.
export const OPENING_TASKS = [
  { key: 'open_teams', label: 'העמדת נבחרות (יעד 14.9)', taskColumnKey: null },
  { key: 'open_lms_users', label: 'משתמשים במערכת הלמידה', taskColumnKey: null },
  { key: 'open_fusion_users', label: 'רשיונות ומשתמשי Fusion 360 לתלמידים', taskColumnKey: null },
  { key: 'open_install', label: 'התקנת התוכנה', taskColumnKey: null },
]

// LMS courses (besides the current challenge's due units) that count in "teacher LMS usage".
// The other teacher-role courses in the data are reference material and are not counted.
export const TEACHER_REQUIRED_COURSES = ['מערכי שיעור למורה', 'נעים להכיר: Tech School תלת מימד']
```

- [ ] **Step 2: Create `lmsTeacher.js`** (both functions are moved verbatim from `teamProgress.js`)

```js
// Matching the LMS's teams to the CRM: teacher by name, students per team. Pure.

export const plain = s => String(s || '').replace(/['’‘׳`"״”“]/g, '').trim()

/** The single teacher of the school whose first name (else any part of the name) is `name`, or null. */
export function matchTeacher(name, teachers) {
  const wanted = plain(name)
  if (!wanted) return null
  const parts = t => plain(t.name).split(/\s+/)
  const first = teachers.filter(t => parts(t)[0] === wanted)
  if (first.length) return first.length === 1 ? first[0] : null
  const any = teachers.filter(t => parts(t).includes(wanted))
  return any.length === 1 ? any[0] : null
}

/**
 * CRM students for each of a teacher's LMS teams (ascending team numbers). The CRM doesn't number its teams, so
 * when both sides have the same number of teams they are paired by order; one LMS team gets all of the teacher's
 * students. null = no reliable CRM number.
 */
export function crmStudentsPerTeam(crmCounts, lmsTeamCount) {
  if (lmsTeamCount === 1) {
    const sum = crmCounts.reduce((a, b) => a + b, 0)
    return [sum > 0 ? sum : null]
  }
  if (crmCounts.length === lmsTeamCount) return crmCounts.map(n => (n > 0 ? n : null))
  return Array(lmsTeamCount).fill(null)
}
```

- [ ] **Step 3: In `teamProgress.js`** delete the local `plain` constant and the `matchTeacher` and `crmStudentsPerTeam` functions (with their doc comments), and add under the existing imports:

```js
import { plain, matchTeacher, crmStudentsPerTeam } from './lmsTeacher.js'

export { matchTeacher, crmStudentsPerTeam }
```

- [ ] **Step 4: Check** — `npm run build` in `frontend/` succeeds.

- [ ] **Step 5: Commit** the three files — `feat: visit question definitions; move LMS team matching to a pure module`

---

### Task 3: Score calculations

**Files:**
- Create: `frontend/src/lib/schoolScores.js`
- Test: `frontend/test/schoolScores.test.mjs`

- [ ] **Step 1: Write the failing test**

```js
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveSchedule } from '../src/lib/programSchedule.js'
import {
  scheduleScore, weightedAverage, teacherUnits, studentTeamScores, teacherLmsScore, schoolScores,
  previousVisitDate, averageScores, isStale,
} from '../src/lib/schoolScores.js'

const schedule = resolveSchedule()
const done = keys => Object.fromEntries(keys.map(k => [k, 'done']))
const SCHOOL = 'בית ספר א'
const dana = {
  id: 'd', name: 'דנה כהן', school: SCHOOL,
  custom_fields: { teams: [{ id: 't1', students: 10 }, { id: 't2', students: 30 }] },
}
const rec = (extra) => ({ school: SCHOOL, contact_id: 'd', team_id: null, visit_date: '2026-11-29', answers: {}, stages: {}, opening: {}, ...extra })

test('on time: modeling one day late is still 10', () => {
  assert.equal(scheduleScore(schedule, { 1: { ...done(['brief', 'research', 'sketch']), model: 'in_progress' } }, '2026-11-29'), 10)
})

test('still in research on 29.11 is three weeks late = 4', () => {
  assert.equal(scheduleScore(schedule, { 1: { brief: 'done', research: 'in_progress' } }, '2026-11-29'), 4)
})

test('score never drops below 0', () => {
  assert.equal(scheduleScore(schedule, { 1: { brief: 'not_started' } }, '2027-01-02'), 0)
})

test('a due stage that was not asked gives no score', () => {
  assert.equal(scheduleScore(schedule, { 1: { brief: 'done' } }, '2026-11-29'), null)
  assert.equal(scheduleScore(schedule, {}, '2026-11-29'), null)
})

test('a new challenge with nothing due keeps the previous delay', () => {
  const stages = { 1: { ...done(['brief', 'research', 'sketch', 'model', 'print']), present: 'in_progress' } }
  assert.equal(scheduleScore(schedule, stages, '2026-12-28'), 10)
  assert.equal(scheduleScore(schedule, { 1: { brief: 'done', research: 'in_progress' } }, '2026-12-28'), 0)
})

test('before anything is due: 10 only if something was asked', () => {
  assert.equal(scheduleScore(schedule, { 1: { brief: 'in_progress' } }, '2026-10-28'), 10)
  assert.equal(scheduleScore(schedule, {}, '2026-10-28'), null)
  assert.equal(scheduleScore(schedule, {}, '2026-10-01'), null)
})

test('weights: unknown weight gets the average of the known ones', () => {
  assert.equal(weightedAverage([{ value: 10, weight: 30 }, { value: 0, weight: 10 }]), 7.5)
  assert.equal(weightedAverage([{ value: 10, weight: 20 }, { value: 4, weight: 0 }]), 7)
  assert.equal(weightedAverage([{ value: 8, weight: 0 }, { value: 4, weight: 0 }]), 6)
  assert.equal(weightedAverage([]), null)
})

test('teacher units: one per team, or one for a teacher without teams', () => {
  assert.deepEqual(teacherUnits(dana, SCHOOL).map(u => [u.teamId, u.students]), [['t1', 10], ['t2', 30]])
  assert.deepEqual(teacherUnits({ id: 'x', school: SCHOOL }, SCHOOL).map(u => [u.teamId, u.students]), [[null, 0]])
})

test('school score weights teams by students; separate team records', () => {
  const visits = [
    rec({ team_id: 't1', answers: { atmosphere: 2 } }),
    rec({ team_id: 't2', answers: { atmosphere: 10, creation_models: 6 } }),
  ]
  const s = schoolScores({ school: SCHOOL, teachers: [dana], visits, teamRows: [], schedule, date: '2026-11-29' })
  assert.equal(s.atmosphere.value, 8)
  assert.equal(s.creation.value, 6)
  assert.equal(s.equipment.value, null)
  assert.equal(s.studentPace.value, null)
  assert.equal(s.studentScope.value, null)
})

test('a combined record applies to all teams, and older data fills axes the newer one lacks', () => {
  const visits = [
    rec({ visit_date: '2026-11-01', answers: { creation_models: 4, atmosphere: 4 } }),
    rec({ answers: { atmosphere: 9 } }),
    rec({ contact_id: null, answers: { equipment_care: 'yes', equipment_internet: 'partial' } }),
  ]
  const s = schoolScores({ school: SCHOOL, teachers: [dana], visits, teamRows: [], schedule, date: '2026-11-29' })
  assert.equal(s.atmosphere.value, 9)
  assert.deepEqual(s.creation, { value: 4, date: '2026-11-01' })
  assert.equal(s.equipment.value, 7.5)
  assert.equal(previousVisitDate(visits, SCHOOL, '2026-11-29'), '2026-11-28')
})

const lmsRow = (role, challenge, unit, position, entered, extra = {}) =>
  ({ school: SCHOOL, role, challenge, unit, position, entered, as_of: '2026-11-25T15:59:00+00:00', ...extra })
const CH1 = 'אתגר 01 | הטוטם שלנו | מבוא'

// At the 25.11 snapshot only units 1 and 2 are due.
const unitDates = resolveSchedule({ 1: { units: { 1: '2026-11-01', 2: '2026-11-10', 3: '2026-12-01', 4: '2026-12-02', 5: '2026-12-03', 6: '2026-12-20' } } })
const studentRows = (team, entered) => entered.map((n, i) =>
  lmsRow('students', CH1, `יחידה ${i + 1}`, i + 1, n, { team, teacher_name: 'דנה', registered: 99 }))

test('student teams: pace needs 30% in a unit, scope is full at 80%', () => {
  const rows = [...studentRows(1, [8, 2, 0, 0, 0, 0]), ...studentRows(2, [12, 12, 9, 0, 0, 0])]
  const r = studentTeamScores(rows, [dana], SCHOOL, unitDates, '2026-11-29')
  assert.equal(r.date, '2026-11-25')
  assert.deepEqual(r.teams.map(t => [t.number, t.students, t.pace, t.scope, t.status, t.unitsBehind]), [
    [1, 10, 6, 6.3, 'late', 1], // unit 2 (due 10.11) only 20%: two full weeks late
    [2, 30, 10, 5, 'ahead', 0], // exactly 30% in unit 3, which is not due yet
  ])
  const s = schoolScores({ school: SCHOOL, teachers: [dana], visits: [], teamRows: rows, schedule: unitDates, date: '2026-11-29' })
  assert.equal(s.studentPace.value, 9)
  assert.equal(s.studentScope.value, 5.3)
})

test('student teams: a skipped unit lowers scope, not pace; LMS count when the CRM has none', () => {
  const noTeams = { id: 'd', name: 'דנה כהן', school: SCHOOL }
  const rows = studentRows(1, [0, 40, 0, 0, 0, 0]).map(r => ({ ...r, registered: 50 }))
  const [team] = studentTeamScores(rows, [noTeams], SCHOOL, unitDates, '2026-11-29').teams
  assert.deepEqual([team.students, team.pace, team.scope, team.status], [50, 10, 5, 'on_time'])
})

test('student teams: nothing before the first unit target', () => {
  assert.deepEqual(studentTeamScores(studentRows(1, [8]), [dana], SCHOOL, schedule, '2026-10-26').teams, [])
})

test('teacher LMS: due challenge units plus required courses', () => {
  const s = resolveSchedule({ 1: { units: { 1: '2026-11-01', 2: '2026-12-10' } } })
  const t = { team: 1, teacher_name: 'דנה' }
  const rows = [
    lmsRow('teachers', CH1, 'יחידה 1', 1, 1, t),
    lmsRow('teachers', CH1, 'יחידה 2', 2, 0, t),
    lmsRow('teachers', 'מערכי שיעור למורה', 'מערכי שיעור למורה', 0, 1, t),
    lmsRow('teachers', 'מערכי שיעור למורה', 'מערך שיעור פתיחה', 1, 0, t),
    lmsRow('teachers', 'תכנים כלליים (ללא קורס)', 'Newsletter', 0, 0, t),
  ]
  assert.equal(teacherLmsScore(dana, rows, [dana], s, '2026-11-29').value, 5)
  assert.equal(teacherLmsScore({ id: 'z', name: 'רון' }, rows, [dana], s, '2026-11-29').value, null)
})

test('averages skip missing values; stale after 42 days', () => {
  const a = { schedule: { value: 10 } }
  const b = { schedule: { value: null } }
  assert.equal(averageScores([a, b]).schedule.value, 10)
  assert.equal(averageScores([b]).schedule.value, null)
  assert.equal(isStale('2026-10-18', '2026-11-29'), false)
  assert.equal(isStale('2026-10-17', '2026-11-29'), true)
})
```

- [ ] **Step 2: Run** `node --test test/schoolScores.test.mjs` → FAIL (`Cannot find module`).

- [ ] **Step 3: Implement**

```js
// All school-score math. Pure: every score is computed "as of date D" from raw visit records and LMS
// snapshots; nothing is stored. A score is { value: 0..10 | null, date: 'YYYY-MM-DD' | null };
// null means "no data" and is never shown as 0.
import { teamsInSchool, studentCount, formatTeam } from './teams.js'
import { matchTeacher, crmStudentsPerTeam, plain } from './lmsTeacher.js'
import {
  STAGES, addDays, israelDate, studyDaysBetween, currentChallenge, dueStageChallenge, unitDueDates,
} from './programSchedule.js'
import { AXES, CREATION_QUESTIONS, EQUIPMENT_QUESTIONS, EQUIPMENT_OPTIONS, TEACHER_REQUIRED_COURSES } from './visitQuestions.js'

export const STALE_DAYS = 42
export const PACE_RATIO = 0.3 // a team reached a unit when this share of its students entered it
export const SCOPE_RATIO = 0.8 // a unit gets the full scope score at this share
const NONE = { value: null, date: null }

export const round1 = n => (n === null ? null : Math.round(n * 10) / 10)
const mean = values => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : null)
const oldest = dates => dates.filter(Boolean).sort()[0] || null

export const isStale = (date, today) => Boolean(date) && date < addDays(today, -STALE_DAYS)

/** `stages` = { "<challenge>": { stageKey: status } } as asked on `date`. */
export function scheduleScore(schedule, stages, date) {
  const challenge = dueStageChallenge(schedule, date)
  if (!challenge) {
    const asked = Object.values(stages || {}).some(s => Object.keys(s).length > 0)
    return currentChallenge(schedule, date) && asked ? 10 : null
  }
  const statuses = stages?.[challenge.number] || {}
  for (const { key } of STAGES) {
    const target = challenge.stages[key]
    if (target >= date) break
    if (statuses[key] === 'done') continue
    if (!statuses[key]) return null
    return Math.max(0, 10 - 2 * Math.floor(studyDaysBetween(target, date) / 7))
  }
  return 10
}

/** items: [{ value, weight }] — weight 0 = unknown, gets the average known weight. */
export function weightedAverage(items) {
  if (!items.length) return null
  const known = items.filter(i => i.weight > 0).map(i => i.weight)
  const fallback = mean(known) || 1
  const total = items.reduce((n, i) => n + (i.weight || fallback), 0)
  return items.reduce((n, i) => n + i.value * (i.weight || fallback), 0) / total
}

/** The units the questionnaire is filled for: each of the teacher's teams in the school, else the teacher. */
export function teacherUnits(teacher, school) {
  const teams = teamsInSchool(teacher, school)
  if (!teams.length) return [{ contactId: teacher.id, teamId: null, students: 0, label: '' }]
  return teams.map(t => ({ contactId: teacher.id, teamId: t.id || null, students: studentCount(t), label: formatTeam(t) }))
}

export const appliesTo = (record, contactId, teamId) =>
  record.contact_id === contactId && (record.team_id === null || record.team_id === teamId)

export const newestFirst = records => [...records].sort((a, b) => b.visit_date.localeCompare(a.visit_date))

function visitAxis(visits, units, date, valueOf) {
  const items = []
  const sorted = newestFirst(visits.filter(v => v.visit_date <= date))
  for (const unit of units) {
    for (const record of sorted) {
      if (!appliesTo(record, unit.contactId, unit.teamId)) continue
      const value = valueOf(record)
      if (value === null) continue
      items.push({ value, weight: unit.students, date: record.visit_date })
      break
    }
  }
  return { value: round1(weightedAverage(items)), date: oldest(items.map(i => i.date)) }
}

const creationValue = r => mean(CREATION_QUESTIONS.map(q => r.answers?.[q.key]).filter(Number.isFinite))
const atmosphereValue = r => (Number.isFinite(r.answers?.atmosphere) ? r.answers.atmosphere : null)

function equipmentValue(record) {
  return mean(EQUIPMENT_QUESTIONS
    .map(q => EQUIPMENT_OPTIONS.find(o => o.value === record.answers?.[q.key])?.score)
    .filter(s => s !== undefined))
}

function equipmentScore(visits, date) {
  for (const record of newestFirst(visits.filter(v => v.contact_id === null && v.visit_date <= date))) {
    const value = equipmentValue(record)
    if (value !== null) return { value: round1(value), date: record.visit_date }
  }
  return NONE
}

function latestSnapshot(rows, date) {
  const upTo = rows.filter(r => israelDate(r.as_of) <= date)
  const asOf = upTo.map(r => r.as_of).sort().pop()
  return { asOf, rows: upTo.filter(r => r.as_of === asOf) }
}

export const challengeNumber = name => {
  const m = /אתגר\s*0*(\d+)/.exec(name)
  return m ? Number(m[1]) : -1
}

/** A challenge's unit rows (without the course summary row). */
export const challengeUnitRows = (rows, number) =>
  rows.filter(r => challengeNumber(r.challenge) === number && r.unit !== r.challenge)

const sortedPositions = rows => [...new Set(rows.map(r => r.position))].sort((a, b) => a - b)

/** The newest published challenge that has LMS units whose target passed: { number, positions } or null. */
function dueUnits(schedule, rows, date) {
  for (const challenge of schedule.filter(c => c.publish <= date).reverse()) {
    const positions = sortedPositions(challengeUnitRows(rows, challenge.number))
    const targets = unitDueDates(challenge, positions)
    const passed = positions.filter(p => targets[p] < date)
    if (passed.length) return { number: challenge.number, positions: passed }
  }
  return null
}

/** The LMS teams of a snapshot with their teacher and student count (CRM first, else LMS "registered"). */
function lmsTeams(rows, teachers, school) {
  const teams = [...new Set(rows.map(r => r.team))].sort((a, b) => a - b).map(number => {
    const own = rows.filter(r => r.team === number)
    const teacherName = own.find(r => r.teacher_name)?.teacher_name || ''
    const teacher = matchTeacher(teacherName, teachers)
    return {
      number, rows: own, teacher,
      owner: teacher ? `id:${teacher.id}` : teacherName ? `name:${plain(teacherName)}` : `team:${number}`,
      label: teacher?.name || teacherName || 'מורה לא ידוע',
      registered: own.reduce((n, r) => Math.max(n, r.registered || 0), 0),
    }
  })
  return teams.map(team => {
    const siblings = teams.filter(t => t.owner === team.owner)
    const crmCounts = team.teacher ? teamsInSchool(team.teacher, school).map(studentCount) : []
    const crm = crmStudentsPerTeam(crmCounts, siblings.length)[siblings.indexOf(team)]
    return { ...team, students: crm ?? team.registered }
  })
}

/**
 * Pace and scope of every LMS team of one school: { date, teams: [{ number, teacherId, label, students,
 * pace, scope, status: 'ahead'|'on_time'|'late', unitsBehind }] }. `rows` = the school's school_team_progress
 * rows (any snapshots). Targets are measured on the snapshot's day, so an old sync doesn't make a team late.
 */
export function studentTeamScores(rows, teachers, school, schedule, date) {
  const empty = { date: null, teams: [] }
  const snapshot = latestSnapshot(rows.filter(r => r.role === 'students'), date)
  if (!snapshot.asOf) return empty
  const day = israelDate(snapshot.asOf)
  const due = dueUnits(schedule, snapshot.rows, day)
  if (!due) return empty
  const challenge = schedule.find(c => c.number === due.number)
  const targets = unitDueDates(challenge, sortedPositions(challengeUnitRows(snapshot.rows, due.number)))

  const teams = lmsTeams(snapshot.rows, teachers, school).filter(t => t.students > 0).map(team => {
    const shares = {}
    for (const r of challengeUnitRows(team.rows, due.number)) shares[r.position] = Math.min(1, r.entered / team.students)
    // The furthest unit reached decides the pace; a skipped earlier unit only lowers the scope.
    const reached = Math.max(0, ...Object.keys(shares).map(Number).filter(p => shares[p] >= PACE_RATIO))
    const behind = due.positions.filter(p => p > reached)
    const weeks = behind.length ? Math.floor(studyDaysBetween(targets[behind[0]], day) / 7) : 0
    return {
      number: team.number,
      teacherId: team.teacher?.id || null,
      label: team.label,
      students: team.students,
      pace: Math.max(0, 10 - 2 * weeks),
      scope: round1(10 * mean(due.positions.map(p => Math.min(1, (shares[p] || 0) / SCOPE_RATIO)))),
      status: behind.length ? 'late' : reached > 0 && targets[reached] >= day ? 'ahead' : 'on_time',
      unitsBehind: behind.length,
    }
  })
  return teams.length ? { date: day, teams } : empty
}

/** `rows` = school_team_progress rows of this school (any snapshots). */
export function teacherLmsScore(teacher, rows, teachers, schedule, date) {
  const snapshot = latestSnapshot(rows.filter(r => r.role === 'teachers'), date)
  if (!snapshot.asOf) return NONE
  const day = israelDate(snapshot.asOf)
  const myTeams = new Set(snapshot.rows.filter(r => matchTeacher(r.teacher_name, teachers)?.id === teacher.id).map(r => r.team))
  if (!myTeams.size) return NONE

  const key = r => `${r.challenge}|${r.unit}`
  const required = new Set()
  const due = dueUnits(schedule, snapshot.rows, day)
  if (due) for (const r of challengeUnitRows(snapshot.rows, due.number)) if (due.positions.includes(r.position)) required.add(key(r))
  for (const course of TEACHER_REQUIRED_COURSES) {
    const all = snapshot.rows.filter(r => r.challenge === course)
    const units = all.filter(r => r.unit !== course)
    for (const r of units.length ? units : all) required.add(key(r))
  }
  if (!required.size) return NONE

  const opened = new Set(snapshot.rows.filter(r => myTeams.has(r.team) && r.entered > 0).map(key))
  const count = [...required].filter(k => opened.has(k)).length
  return { value: round1((10 * count) / required.size), date: day }
}

/** `teachers` = the school's teachers; visits/rows may include other schools. */
export function schoolScores({ school, teachers, visits, teamRows, schedule, date }) {
  const own = visits.filter(v => v.school === school)
  const units = teachers.flatMap(t => teacherUnits(t, school))
  const myTeamRows = teamRows.filter(r => r.school === school)

  const teacherItems = []
  for (const teacher of teachers) {
    const score = teacherLmsScore(teacher, myTeamRows, teachers, schedule, date)
    if (score.value === null) continue
    const weight = teamsInSchool(teacher, school).reduce((n, team) => n + studentCount(team), 0)
    teacherItems.push({ value: score.value, weight, date: score.date })
  }

  const students = studentTeamScores(myTeamRows, teachers, school, schedule, date)
  const studentAxis = key => ({
    value: round1(weightedAverage(students.teams.map(t => ({ value: t[key], weight: t.students })))),
    date: students.date,
  })

  return {
    schedule: visitAxis(own, units, date, r => scheduleScore(schedule, r.stages, r.visit_date)),
    studentPace: studentAxis('pace'),
    studentScope: studentAxis('scope'),
    teacherLms: { value: round1(weightedAverage(teacherItems)), date: oldest(teacherItems.map(i => i.date)) },
    creation: visitAxis(own, units, date, creationValue),
    atmosphere: visitAxis(own, units, date, atmosphereValue),
    equipment: equipmentScore(own, date),
  }
}

/** The day before the school's latest visit, or null when there is no earlier visit to compare with. */
export function previousVisitDate(visits, school, date) {
  const dates = [...new Set(visits.filter(v => v.school === school && v.visit_date <= date).map(v => v.visit_date))].sort()
  return dates.length > 1 ? addDays(dates[dates.length - 1], -1) : null
}

export function averageScores(list) {
  return Object.fromEntries(AXES.map(({ key }) => {
    const values = list.map(s => s[key]?.value).filter(v => v !== null && v !== undefined)
    return [key, { value: round1(mean(values)), date: null }]
  }))
}
```

Note on the second `weightedAverage` assertion: weights 20 and 0 → the unknown one gets 20, so (10+4)/2 = 7.

Note on `previousVisitDate` in the test: the visit dates are 1.11 and 29.11, so the result is 28.11.

- [ ] **Step 4: Run** `node --test test/*.test.mjs` → all PASS.

- [ ] **Step 5: Commit** both files — `feat: school score calculations`

---

### Task 4: Form state logic

**Files:**
- Create: `frontend/src/lib/visitForm.js`
- Test: `frontend/test/visitForm.test.mjs`

- [ ] **Step 1: Write the failing test**

```js
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveSchedule } from '../src/lib/programSchedule.js'
import { teacherUnits } from '../src/lib/schoolScores.js'
import {
  initialModel, setDiffer, closedStages, previousAnswers, completeness, toRecords,
} from '../src/lib/visitForm.js'

const schedule = resolveSchedule()
const SCHOOL = 'א'
const dana = { id: 'd', name: 'דנה', school: SCHOOL, custom_fields: { teams: [{ id: 't1', students: 10 }, { id: 't2', students: 30 }] } }
const ron = { id: 'r', name: 'רון', school: SCHOOL, custom_fields: {} }
const list = [dana, ron].map(t => ({ id: t.id, name: t.name, units: teacherUnits(t, SCHOOL) }))
const date = '2026-11-29'
const rec = extra => ({ school: SCHOOL, contact_id: 'd', team_id: null, visit_date: '2026-11-01', answers: {}, stages: {}, opening: {}, note: null, ...extra })

test('multi-team teacher starts undecided; single starts combined', () => {
  const m = initialModel(list, [])
  assert.equal(m.teachers.d.differ, null)
  assert.equal(m.teachers.r.differ, false)
  assert.ok(m.teachers.r.forms.all)
})

test('combined -> separate copies; separate -> combined keeps the first team', () => {
  let s = setDiffer(initialModel(list, []).teachers.d, list[0].units, false)
  s.forms.all.answers.atmosphere = 7
  s = setDiffer(s, list[0].units, true)
  assert.equal(s.forms.t1.answers.atmosphere, 7)
  assert.equal(s.forms.t2.answers.atmosphere, 7)
  s.forms.t2.answers.atmosphere = 2
  assert.equal(s.forms.t1.answers.atmosphere, 7)
  s = setDiffer(s, list[0].units, false)
  assert.deepEqual(Object.keys(s.forms), ['all'])
  assert.equal(s.forms.all.answers.atmosphere, 7)
})

test('a stage is closed for the combined form only when done in all teams', () => {
  const prior = [rec({ team_id: 't1', stages: { 1: { brief: 'done', research: 'done' } } }), rec({ team_id: 't2', stages: { 1: { brief: 'done' } } })]
  assert.deepEqual(closedStages(prior, 'd', ['t1', 't2']), { 1: { brief: true } })
  assert.deepEqual(closedStages(prior, 'd', ['t1']), { 1: { brief: true, research: true } })
  const reopened = [...prior, rec({ visit_date: '2026-11-08', stages: { 1: { brief: 'in_progress' } } })]
  assert.deepEqual(closedStages(reopened, 'd', ['t1', 't2']), {})
})

test('previous answers: one value when equal, labelled when they differ', () => {
  const same = [rec({ answers: { atmosphere: 6 } })]
  assert.deepEqual(previousAnswers(same, list[0].units, r => r.answers.atmosphere), [{ label: '', value: 6 }])
  const split = [rec({ team_id: 't1', answers: { atmosphere: 6 } }), rec({ team_id: 't2', answers: { atmosphere: 3 } })]
  assert.deepEqual(previousAnswers(split, list[0].units, r => r.answers.atmosphere).map(p => p.value), [6, 3])
})

test('completeness: everything counts until a teacher is touched', () => {
  const m = initialModel(list, [])
  const c = completeness({ model: m, teachers: list, prior: [], schedule, date })
  // dana: differ question only; ron: 5 scales + 4 due stages; equipment: 4
  assert.equal(c.total, 14)
  assert.equal(c.answered, 0)
  m.teachers.r.forms.all.answers.atmosphere = 8
  const c2 = completeness({ model: m, teachers: list, prior: [], schedule, date })
  assert.equal(c2.total, 13)
  assert.equal(c2.answered, 1)
})

test('stages closed earlier are not asked again', () => {
  const m = initialModel(list, [])
  m.teachers.r.forms.all.answers.atmosphere = 8
  const prior = [rec({ contact_id: 'r', stages: { 1: { brief: 'done' } } })]
  assert.equal(completeness({ model: m, teachers: list, prior, schedule, date }).total, 12)
})

test('records: untouched teachers are skipped, closed stages carried, opening once', () => {
  const m = initialModel(list, [])
  m.teachers.d = setDiffer(m.teachers.d, list[0].units, true)
  m.teachers.d.opening.open_install = true
  m.teachers.d.forms.t1.stages = { 1: { research: 'in_progress' } }
  m.equipment.equipment_care = 'yes'
  const rows = toRecords({ model: m, teachers: list, prior: [rec({ stages: { 1: { brief: 'done' } } })], school: SCHOOL, date })
  assert.deepEqual(rows.map(r => [r.contact_id, r.team_id]), [['d', 't1'], ['d', 't2'], [null, null]])
  assert.deepEqual(rows[0].stages, { 1: { brief: 'done', research: 'in_progress' } })
  assert.deepEqual(rows[0].opening, { open_install: true })
  assert.deepEqual(rows[1].opening, {})
})

test('editing: a saved day loads back into the same shape', () => {
  const day = [rec({ team_id: 't1', answers: { atmosphere: 1 } }), rec({ team_id: 't2', answers: { atmosphere: 2 } }), rec({ contact_id: null, answers: { equipment_care: 'no' } })]
  const m = initialModel(list, day)
  assert.equal(m.teachers.d.differ, true)
  assert.equal(m.teachers.d.forms.t2.answers.atmosphere, 2)
  assert.deepEqual(m.equipment, { equipment_care: 'no' })
})
```

- [ ] **Step 2: Run** `node --test test/visitForm.test.mjs` → FAIL.

- [ ] **Step 3: Implement**

```js
// State of the visit questionnaire, and how it becomes school_visits records. Pure.
// model = { teachers: { [contactId]: { differ: null|bool, forms: { [formKey]: form }, opening } }, equipment }
// formKey is 'all' (one questionnaire for all the teacher's teams) or a team id.
// differ === null: a multi-team teacher who was not yet asked whether the teams differ.
// teachers argument = [{ id, name, units: teacherUnits(...) }]
import { STAGES, dueStageChallenge } from './programSchedule.js'
import { SCALE_QUESTIONS, EQUIPMENT_QUESTIONS } from './visitQuestions.js'
import { appliesTo, newestFirst } from './schoolScores.js'

export const ALL = 'all'
export const emptyForm = () => ({ answers: {}, stages: {}, note: '' })
export const isMulti = units => units.length > 1

const copy = value => JSON.parse(JSON.stringify(value))
const formFrom = record => ({ answers: { ...record.answers }, stages: copy(record.stages || {}), note: record.note || '' })

function teacherState(teacher, dayRecords) {
  const mine = dayRecords.filter(r => r.contact_id === teacher.id)
  const multi = isMulti(teacher.units)
  if (!mine.length) return { differ: multi ? null : false, forms: multi ? {} : { [ALL]: emptyForm() }, opening: {} }
  const opening = Object.assign({}, ...mine.map(r => r.opening || {}))
  const combined = mine.find(r => r.team_id === null)
  if (combined || !multi) return { differ: false, forms: { [ALL]: formFrom(combined || mine[0]) }, opening }
  const forms = Object.fromEntries(teacher.units.map(u => {
    const record = mine.find(r => r.team_id === u.teamId)
    return [u.teamId, record ? formFrom(record) : emptyForm()]
  }))
  return { differ: true, forms, opening }
}

/** `dayRecords` = records already saved for this school on the visit date (empty for a new visit). */
export function initialModel(teachers, dayRecords) {
  return {
    teachers: Object.fromEntries(teachers.map(t => [t.id, teacherState(t, dayRecords)])),
    equipment: { ...(dayRecords.find(r => r.contact_id === null)?.answers || {}) },
  }
}

/** Answers "are the teams materially different?". true -> false keeps only the first team's form. */
export function setDiffer(state, units, differ) {
  if (state.differ === differ) return state
  if (differ) {
    const base = state.forms[ALL] || emptyForm()
    return { ...state, differ, forms: Object.fromEntries(units.map(u => [u.teamId, copy(base)])) }
  }
  const base = state.forms[units[0].teamId] || state.forms[ALL] || emptyForm()
  return { ...state, differ, forms: { [ALL]: copy(base) } }
}

/** { challenge: { stageKey: true } } for stages whose latest known status is done in all the given teams. */
export function closedStages(prior, contactId, teamIds) {
  const maps = teamIds.map(teamId => {
    const status = {}
    for (const record of newestFirst(prior.filter(r => appliesTo(r, contactId, teamId))).reverse()) {
      for (const [challenge, stages] of Object.entries(record.stages || {})) {
        for (const [key, value] of Object.entries(stages)) status[`${challenge}|${key}`] = value
      }
    }
    return status
  })
  const closed = {}
  for (const id of Object.keys(maps[0] || {})) {
    if (!maps.every(m => m[id] === 'done')) continue
    const [challenge, key] = id.split('|')
    ;(closed[challenge] ??= {})[key] = true
  }
  return closed
}

/** The last answer of each unit, collapsed to one entry when they are all equal. */
export function previousAnswers(prior, units, get) {
  const found = []
  for (const unit of units) {
    const record = newestFirst(prior.filter(r => appliesTo(r, unit.contactId, unit.teamId))).find(r => get(r) !== undefined)
    if (record) found.push({ label: unit.label, value: get(record) })
  }
  if (found.length && found.every(f => f.value === found[0].value)) return [{ label: '', value: found[0].value }]
  return found
}

export const formUnits = (units, formKey) => (formKey === ALL ? units : units.filter(u => u.teamId === formKey))
const teamIdsOf = (units, formKey) => formUnits(units, formKey).map(u => u.teamId)

const hasContent = form =>
  Object.keys(form.answers).length > 0 || Object.values(form.stages).some(s => Object.keys(s).length > 0) || form.note.trim() !== ''

export function isTouched(state, units) {
  return (isMulti(units) && state.differ !== null) ||
    Object.values(state.forms).some(hasContent) || Object.values(state.opening).some(Boolean)
}

/** { answered, total, missing: [{ id, label }] }; `id` is also the DOM id of the question. */
export function completeness({ model, teachers, prior, schedule, date }) {
  const touched = teachers.filter(t => isTouched(model.teachers[t.id], t.units))
  const counted = touched.length ? touched : teachers
  const due = dueStageChallenge(schedule, date)
  let total = 0
  const missing = []
  const check = (ok, id, label) => { total++; if (!ok) missing.push({ id, label }) }

  for (const t of counted) {
    const state = model.teachers[t.id]
    if (isMulti(t.units)) check(state.differ !== null, `q-${t.id}-differ`, `${t.name}: יש הבדלים בין הנבחרות?`)
    for (const [formKey, form] of Object.entries(state.forms)) {
      const who = formKey === ALL ? t.name : `${t.name} · ${formUnits(t.units, formKey)[0]?.label}`
      if (due) {
        const closed = closedStages(prior, t.id, teamIdsOf(t.units, formKey))
        for (const stage of STAGES) {
          if (due.stages[stage.key] >= date || closed[due.number]?.[stage.key]) continue
          check(Boolean(form.stages[due.number]?.[stage.key]), `q-${t.id}-${formKey}-${due.number}-${stage.key}`, `${who}: ${stage.label}`)
        }
      }
      for (const q of SCALE_QUESTIONS) {
        check(Number.isFinite(form.answers[q.key]), `q-${t.id}-${formKey}-${q.key}`, `${who}: ${q.text}`)
      }
    }
  }
  for (const q of EQUIPMENT_QUESTIONS) check(Boolean(model.equipment[q.key]), `q-${q.key}`, q.text)
  return { answered: total - missing.length, total, missing }
}

function mergeStages(closed, own) {
  const out = {}
  for (const [challenge, keys] of Object.entries(closed)) {
    out[challenge] = Object.fromEntries(Object.keys(keys).map(k => [k, 'done']))
  }
  for (const [challenge, stages] of Object.entries(own)) {
    if (Object.keys(stages).length) out[challenge] = { ...(out[challenge] || {}), ...stages }
  }
  return out
}

/** Rows to save for this day. `prior` = the school's records from before `date`. */
export function toRecords({ model, teachers, prior, school, date }) {
  const rows = []
  for (const t of teachers) {
    const state = model.teachers[t.id]
    if (state.differ === null || !isTouched(state, t.units)) continue
    Object.entries(state.forms).forEach(([formKey, form], i) => {
      rows.push({
        school, contact_id: t.id, team_id: formKey === ALL ? null : formKey, visit_date: date,
        answers: form.answers,
        stages: mergeStages(closedStages(prior, t.id, teamIdsOf(t.units, formKey)), form.stages),
        opening: i === 0 ? state.opening : {},
        note: form.note.trim() || null,
      })
    })
  }
  if (Object.keys(model.equipment).length) {
    rows.push({ school, contact_id: null, team_id: null, visit_date: date, answers: model.equipment, stages: {}, opening: {}, note: null })
  }
  return rows
}
```

- [ ] **Step 4: Run** `node --test test/*.test.mjs` → all PASS.

- [ ] **Step 5: Commit** both files — `feat: visit questionnaire state logic`

---

### Task 5: Database, data access, stable team ids

**Files:**
- Modify: `supabase-setup.sql` (append at the end), `frontend/src/components/TeamsCard.jsx`, `frontend/src/lib/teams.js`
- Create: `frontend/src/lib/visits.js`

- [ ] **Step 1: Append to `supabase-setup.sql`**

```sql

-- ─────────────────────────────────────────────────────────────
-- שבלונת ביקור: תשובות גולמיות לכל נבחרת (team_id ריק = כל הנבחרות של המורה; contact_id ריק = רשומת בית הספר,
-- תשתית וציוד). הציונים לא נשמרים — האפליקציה מחשבת אותם (frontend/src/lib/schoolScores.js).
-- (להרצה חד-פעמית ב-SQL Editor)
-- ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS school_visits (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school TEXT NOT NULL,
  contact_id UUID REFERENCES contacts(id) ON DELETE CASCADE,
  team_id TEXT,
  visit_date DATE NOT NULL,
  answers JSONB NOT NULL DEFAULT '{}'::jsonb,
  stages JSONB NOT NULL DEFAULT '{}'::jsonb,
  opening JSONB NOT NULL DEFAULT '{}'::jsonb,
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT school_visits_key UNIQUE NULLS NOT DISTINCT (school, contact_id, team_id, visit_date)
);
-- Supabase לא חושף יותר טבלאות חדשות אוטומטית: בלי ה-GRANT האפליקציה מקבלת שגיאת הרשאה (42501).
GRANT SELECT, INSERT, UPDATE, DELETE ON public.school_visits TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.school_visits TO service_role; -- סקריפטים עם service key
ALTER TABLE school_visits ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Owner full access" ON school_visits;
CREATE POLICY "Owner full access" ON school_visits FOR ALL
  USING (auth.jwt() ->> 'email' = 'avnamer@gmail.com')
  WITH CHECK (auth.jwt() ->> 'email' = 'avnamer@gmail.com');
ALTER TABLE settings ADD COLUMN IF NOT EXISTS program_schedule JSONB;
```

Do **not** run it yourself. Task 10 asks the user to run it in the Supabase SQL editor.

- [ ] **Step 2: Add to `teams.js`** below `MAX_TEAMS`:

```js
/** A stable team id (visit answers are tied to it; list position changes when a team is deleted). */
export const newTeamId = () => Math.random().toString(36).slice(2, 10)
```

- [ ] **Step 3: Keep ids in `TeamsCard.jsx`.** Add `newTeamId` to the import from `../lib/teams.js`. In `startEdit`, add `id: t.id,` as the first property of the object returned by `teams.map`. In `save`, add `id: r.id || newTeamId(),` as the first property of the object returned by `rows.map` inside `nextTeams`.

- [ ] **Step 4: Create `visits.js`**

```js
// Supabase reads and writes for the visit questionnaire and the school scores.
import { supabase } from './supabase.js'
import { resolveSchedule } from './programSchedule.js'
import { teamsOf, teamsInSchool, newTeamId } from './teams.js'
import { staleRecordIds } from './visitForm.js'

const PAGE = 1000
const isMissing = error => ['42P01', '42703', 'PGRST204', 'PGRST205'].includes(error?.code)
const MIGRATION_HINT = 'הטבלה school_visits עדיין לא קיימת — הרץ את בלוק ה-SQL האחרון מ-supabase-setup.sql'

/** Reads a whole table in pages. `build` returns a fresh ordered query. */
async function fetchAll(build) {
  const all = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await build().range(from, from + PAGE - 1)
    if (error) throw error
    all.push(...data)
    if (data.length < PAGE) return all
  }
}

export async function loadVisits(school) {
  try {
    return await fetchAll(() => {
      const query = supabase.from('school_visits').select('*').order('visit_date', { ascending: false }).order('id')
      return school ? query.eq('school', school) : query
    })
  } catch (error) {
    if (isMissing(error)) throw new Error(MIGRATION_HINT, { cause: error })
    throw error
  }
}

export async function loadScheduleOverrides() {
  const { data, error } = await supabase.from('settings').select('program_schedule').eq('id', 'global').single()
  if (error) {
    if (isMissing(error)) return {}
    throw error
  }
  return data?.program_schedule || {}
}

export async function saveScheduleOverrides(overrides) {
  const { error } = await supabase.from('settings').update({ program_schedule: overrides }).eq('id', 'global')
  if (error) throw error
}

// A table that was never imported into is "no data", not an error.
async function optional(promise) {
  try { return await promise } catch (error) { if (isMissing(error)) return []; throw error }
}

export const loadSchoolRows = () => optional(fetchAll(() => supabase.from('school_challenge_progress').select('*')
  .order('as_of', { ascending: false }).order('school').order('role').order('challenge').order('unit')))

export const loadTeamRows = () => optional(fetchAll(() => supabase.from('school_team_progress').select('*')
  .order('as_of', { ascending: false }).order('school').order('team').order('role').order('challenge').order('unit')))

/** Everything schoolScores() needs except the teachers. */
export async function loadScoreData() {
  const [visits, teamRows, overrides] = await Promise.all([loadVisits(), loadTeamRows(), loadScheduleOverrides()])
  return { visits, teamRows, schedule: resolveSchedule(overrides) }
}

/** Gives ids to a multi-team teacher's teams that have none. Returns the up-to-date contact. */
export async function ensureTeamIds(contact, school) {
  const inSchool = teamsInSchool(contact, school)
  if (inSchool.length < 2 || inSchool.every(t => t.id)) return contact
  // Fresh read: the WhatsApp sync writes into the same custom_fields.
  const { data, error } = await supabase.from('contacts').select('custom_fields').eq('id', contact.id).single()
  if (error) throw error
  const teams = teamsOf(data).map(t => (t.id ? t : { ...t, id: newTeamId() }))
  const custom_fields = { ...(data.custom_fields || {}), teams }
  const saved = await supabase.from('contacts').update({ custom_fields }).eq('id', contact.id)
  if (saved.error) throw saved.error
  return { ...contact, custom_fields }
}

/**
 * Saves one visit day. Upserts first and only then removes the day's rows that are no longer part of it
 * (e.g. after switching between one questionnaire and one per team), so a failure never loses answers.
 * `teachers` = the teachers the form covered, with their units; rows of deleted teams are kept (staleRecordIds).
 */
export async function saveVisit({ school, date, rows, teachers }) {
  let savedIds = []
  if (rows.length) {
    const now = new Date().toISOString()
    const { data, error } = await supabase.from('school_visits')
      .upsert(rows.map(r => ({ ...r, updated_at: now })), { onConflict: 'school,contact_id,team_id,visit_date' })
      .select('id')
    if (error) throw isMissing(error) ? new Error(MIGRATION_HINT) : error
    savedIds = data.map(r => r.id)
  }
  const { data: day, error } = await supabase.from('school_visits').select('id, contact_id, team_id')
    .eq('school', school).eq('visit_date', date)
  if (error) throw error
  const stale = staleRecordIds(day, savedIds, teachers)
  if (stale.length) {
    const removed = await supabase.from('school_visits').delete().in('id', stale)
    if (removed.error) throw removed.error
  }
}
```

- [ ] **Step 5: Check** — `npm run build` succeeds; `node --test test/*.test.mjs` passes.

- [ ] **Step 6: Commit** the four files — `feat: school_visits table, data access, stable team ids`

---

### Task 6: Questionnaire page

**Files:**
- Create: `frontend/src/pages/SchoolVisit.jsx`
- Modify: `frontend/src/App.jsx`, `frontend/src/pages/Meetings.jsx`

- [ ] **Step 1: Create `SchoolVisit.jsx`**

```jsx
import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { supabase } from '../lib/supabase.js'
import { isTaskDone } from '../lib/teachers.js'
import { schoolTeachers } from '../lib/schools.js'
import { STAGES, shownChallenges, resolveSchedule, israelDate } from '../lib/programSchedule.js'
import {
  CREATION_QUESTIONS, ATMOSPHERE_QUESTION, SCALE_HINT, EQUIPMENT_QUESTIONS, EQUIPMENT_OPTIONS,
  STAGE_STATUSES, OPENING_TASKS, PACE_STATUS,
} from '../lib/visitQuestions.js'
import { teacherUnits, newestFirst, studentTeamScores } from '../lib/schoolScores.js'
import {
  ALL, isMulti, initialModel, setDiffer, closedStages, previousAnswers, formUnits, completeness, toRecords,
} from '../lib/visitForm.js'
import { loadVisits, loadScheduleOverrides, loadTeamRows, ensureTeamIds, saveVisit } from '../lib/visits.js'

// The visit questionnaire ("שבלונת ביקור") of one school on one date. Nothing is pre-selected, so it is
// clear what was asked this time; the previous answer is shown next to each question.

const draftKey = (school, date) => `visitDraft:${school}:${date}`
const readDraft = (school, date) => {
  try { return JSON.parse(localStorage.getItem(draftKey(school, date))) } catch { return null }
}
const writeDraft = (school, date, model) => {
  try {
    if (model) localStorage.setItem(draftKey(school, date), JSON.stringify(model))
    else localStorage.removeItem(draftKey(school, date))
  } catch { /* private mode */ }
}
const shortDate = iso => `${Number(iso.slice(8))}.${Number(iso.slice(5, 7))}`

export default function SchoolVisit() {
  const [params, setParams] = useSearchParams()
  const school = params.get('school') || ''
  const date = params.get('date') || israelDate()
  return (
    <div className="max-w-2xl mx-auto space-y-4">
      <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-4 space-y-2">
        <Link to={`/schools?school=${encodeURIComponent(school)}`} className="text-sm text-blue-600 hover:underline">→ חזרה לבית הספר</Link>
        <h1 className="text-2xl font-bold text-gray-800">📝 שבלונת ביקור · {school}</h1>
        <label className="flex items-center gap-2 text-sm text-gray-600">
          תאריך הביקור
          <input type="date" value={date} onChange={e => e.target.value && setParams({ school, date: e.target.value })}
            className="px-2 py-1 border rounded-lg" />
        </label>
      </div>
      {school ? <VisitForm key={`${school}|${date}`} school={school} date={date} /> : <p className="text-center text-gray-500">לא נבחר בית ספר.</p>}
    </div>
  )
}

async function loadForm(school, date) {
  const [contactsRes, visits, overrides, teamRows] = await Promise.all([
    supabase.from('contacts').select('*').order('name'), loadVisits(school), loadScheduleOverrides(), loadTeamRows(),
  ])
  if (contactsRes.error) throw contactsRes.error
  const contacts = []
  for (const c of schoolTeachers(contactsRes.data, school)) contacts.push(await ensureTeamIds(c, school))
  const teachers = contacts.map(c => ({ id: c.id, name: c.name, contact: c, units: teacherUnits(c, school) }))
  const schedule = resolveSchedule(overrides)
  return {
    teachers,
    schedule,
    lms: studentTeamScores(teamRows.filter(r => r.school === school), contacts, school, schedule, date),
    prior: visits.filter(v => v.visit_date < date),
    day: visits.filter(v => v.visit_date === date),
  }
}

function VisitForm({ school, date }) {
  const [data, setData] = useState(null)
  const [model, setModel] = useState(null)
  const [restored, setRestored] = useState(false)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [showMissing, setShowMissing] = useState(false)

  useEffect(() => {
    let cancelled = false
    loadForm(school, date).then(loaded => {
      if (cancelled) return
      const fresh = initialModel(loaded.teachers, loaded.day, loaded.prior)
      const draft = readDraft(school, date)
      // A draft made for a different list of teachers or teams is ignored.
      const usable = draft && loaded.teachers.every(t => draft.teachers?.[t.id] &&
        Object.keys(draft.teachers[t.id].forms).every(key => key === ALL || t.units.some(u => u.teamId === key)))
      setData(loaded)
      setModel(usable ? draft : fresh)
      setRestored(Boolean(usable))
    }).catch(err => { console.error('Error loading visit form:', err); if (!cancelled) setError(err.message) })
    return () => { cancelled = true }
  }, [school, date])

  const progress = useMemo(
    () => (data && model ? completeness({ model, teachers: data.teachers, prior: data.prior, schedule: data.schedule, date }) : null),
    [data, model, date]
  )

  function change(next) {
    setModel(next)
    setSaved(false)
    writeDraft(school, date, next)
  }
  const changeTeacher = (id, state) => change({ ...model, teachers: { ...model.teachers, [id]: state } })

  async function save() {
    setSaving(true)
    setError('')
    try {
      const rows = toRecords({ model, teachers: data.teachers, prior: data.prior, school, date })
      await saveVisit({ school, date, rows, teachers: data.teachers })
      writeDraft(school, date, null)
      setRestored(false)
      setSaved(true)
    } catch (err) {
      console.error('Error saving visit:', err)
      setError('שגיאה בשמירה: ' + err.message + ' (התשובות נשארו בטופס)')
    } finally {
      setSaving(false)
    }
  }

  if (!data || !model) return error ? <p className="text-red-600 text-center">{error}</p> : <p className="text-gray-500 text-center">טוען...</p>
  if (!data.teachers.length) return <p className="text-gray-500 text-center">לא נמצאו מורים בבית הספר הזה.</p>
  const lastEquipment = newestFirst(data.prior.filter(v => v.contact_id === null))

  return (
    <div className="space-y-4">
      <div className="sticky top-0 z-10 bg-white rounded-xl shadow border border-blue-200 p-3">
        <button type="button" onClick={() => setShowMissing(v => !v)} className="w-full flex justify-between text-sm font-medium text-gray-800">
          <span>ענית על {progress.answered} מתוך {progress.total}</span>
          <span className="text-blue-600">{progress.missing.length ? `${showMissing ? '▲' : '▼'} מה חסר (${progress.missing.length})` : '✓ הכל נשאל'}</span>
        </button>
        <div className="h-1.5 bg-gray-100 rounded mt-2">
          <div className="h-1.5 bg-blue-600 rounded" style={{ width: `${progress.total ? (100 * progress.answered) / progress.total : 0}%` }} />
        </div>
        {showMissing && progress.missing.length > 0 && (
          <ul className="mt-2 max-h-48 overflow-y-auto text-sm space-y-1">
            {progress.missing.map(m => (
              <li key={m.id}>
                <button type="button" className="text-right text-gray-700 hover:text-blue-600"
                  onClick={() => { setShowMissing(false); document.getElementById(m.id)?.scrollIntoView({ block: 'center' }) }}>
                  • {m.label}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {restored && (
        <p className="text-sm bg-amber-50 border border-amber-200 rounded-lg p-2 text-amber-800">
          שוחזרה טיוטה שלא נשמרה.{' '}
          <button type="button" className="underline"
            onClick={() => { writeDraft(school, date, null); setModel(initialModel(data.teachers, data.day, data.prior)); setRestored(false) }}>
            בטל את הטיוטה
          </button>
        </p>
      )}

      {data.teachers.map(t => (
        <TeacherSection key={t.id} teacher={t} state={model.teachers[t.id]} data={data} date={date}
          onChange={state => changeTeacher(t.id, state)} />
      ))}

      <Section title="🖨️ תשתית וציוד (פעם אחת לבית הספר)">
        {EQUIPMENT_QUESTIONS.map(q => {
          const last = lastEquipment.find(v => v.answers[q.key])
          return (
            <Question key={q.key} id={`q-${q.key}`} text={q.text}
              previous={last ? [{ label: '', value: EQUIPMENT_OPTIONS.find(o => o.value === last.answers[q.key])?.label }] : []}>
              <Choices options={EQUIPMENT_OPTIONS} value={model.equipment[q.key]}
                onPick={value => change({ ...model, equipment: withKey(model.equipment, q.key, value) })} />
            </Question>
          )
        })}
      </Section>

      <div className="flex items-center gap-3 flex-wrap pb-6">
        <button type="button" onClick={save} disabled={saving}
          className="px-6 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50">
          {saving ? 'שומר...' : 'שמור ביקור'}
        </button>
        {saved && <span className="text-green-600 text-sm">נשמר בהצלחה!</span>}
        {error && <span className="text-red-600 text-sm">{error}</span>}
      </div>
    </div>
  )
}

// Tapping the selected value again clears it, so a wrong tap can go back to "not asked".
function withKey(object, key, value) {
  const next = { ...object }
  if (value === undefined) delete next[key]
  else next[key] = value
  return next
}

function TeacherSection({ teacher, state, data, date, onChange }) {
  const multi = isMulti(teacher.units)
  const prior = data.prior.filter(v => v.contact_id === teacher.id)

  function pickDiffer(differ) {
    if (differ === undefined) return
    if (state.differ === true && differ === false && !confirm('לעבור לשאלון אחד? התשובות הנפרדות של שאר הנבחרות יימחקו.')) return
    onChange(setDiffer(state, teacher.units, differ))
  }

  const openTasks = OPENING_TASKS.filter(task =>
    !prior.some(v => v.opening?.[task.key]) &&
    !(task.taskColumnKey && isTaskDone(teacher.contact, { key: task.taskColumnKey })))

  return (
    <Section title={`👩‍🏫 ${teacher.name}`}>
      <PaceList teams={data.lms.teams.filter(t => t.teacherId === teacher.id)} date={data.lms.date} />
      {multi && (
        <Question id={`q-${teacher.id}-differ`} text="יש הבדלים מהותיים בין הנבחרות?" previous={previousDiffer(prior)}>
          <Choices options={[{ value: false, label: 'לא, שאלון אחד' }, { value: true, label: 'כן, לכל נבחרת' }]}
            value={state.differ ?? undefined} onPick={pickDiffer} />
        </Question>
      )}
      {Object.entries(state.forms).map(([formKey, form]) => (
        <TeamForm key={formKey} teacher={teacher} formKey={formKey} form={form} data={data} date={date}
          title={formKey === ALL
            ? (multi ? 'כל הנבחרות' : teacher.units[0].label)
            : formUnits(teacher.units, formKey)[0]?.label}
          onChange={next => onChange({ ...state, forms: { ...state.forms, [formKey]: next } })} />
      ))}
      {state.differ !== null && openTasks.length > 0 && (
        <div>
          <h4 className="text-sm font-semibold text-gray-700 mb-1">משימות פתיחת השנה שעוד לא נסגרו</h4>
          {openTasks.map(task => (
            <label key={task.key} className="flex items-center gap-2 text-sm text-gray-700 py-1">
              <input type="checkbox" className="w-4 h-4" checked={Boolean(state.opening[task.key])}
                onChange={e => onChange({ ...state, opening: withKey(state.opening, task.key, e.target.checked || undefined) })} />
              {task.label}
            </label>
          ))}
        </div>
      )}
    </Section>
  )
}

// What the LMS says about this teacher's teams, to discuss during the visit. LMS team numbers are not CRM teams.
function PaceList({ teams, date }) {
  if (!teams.length) return null
  return (
    <ul className="text-sm bg-blue-50 border border-blue-100 rounded-lg p-2 space-y-1">
      <li className="text-xs text-gray-500">מערכת הלמידה, נכון ל-{shortDate(date)}</li>
      {teams.map(t => (
        <li key={t.number} className="text-gray-700">
          נבחרת {t.number} במערכת: {PACE_STATUS[t.status]}
          {t.unitsBehind > 0 && ` (${t.unitsBehind} יח׳)`} · קצב {t.pace} · היקף {t.scope}
        </li>
      ))}
    </ul>
  )
}

function previousDiffer(prior) {
  const last = newestFirst(prior)[0]
  if (!last) return []
  const split = prior.some(v => v.visit_date === last.visit_date && v.team_id !== null)
  return [{ label: '', value: split ? 'כן' : 'לא' }]
}

function TeamForm({ teacher, formKey, form, title, data, date, onChange }) {
  const units = formUnits(teacher.units, formKey)
  const closed = closedStages(data.prior, teacher.id, units.map(u => u.teamId))
  const previous = get => previousAnswers(data.prior, units, get)
  const id = suffix => `q-${teacher.id}-${formKey}-${suffix}`

  function setStage(challenge, key, value) {
    onChange({ ...form, stages: { ...form.stages, [challenge]: withKey(form.stages[challenge] || {}, key, value) } })
  }
  const setAnswer = (key, value) => onChange({ ...form, answers: withKey(form.answers, key, value) })
  const scale = q => (
    <Question key={q.key} id={id(q.key)} text={q.text} previous={previous(r => r.answers[q.key])}>
      <Scale value={form.answers[q.key]} onPick={value => setAnswer(q.key, value)} />
    </Question>
  )

  return (
    <div className="border border-gray-200 rounded-lg p-3 space-y-4">
      {title && <h3 className="font-semibold text-amber-800">🏆 {title}</h3>}

      {shownChallenges(data.schedule, date).map(challenge => (
        <div key={challenge.number} className="space-y-2">
          <h4 className="text-sm font-semibold text-gray-700">איפה אתם בשלבי אתגר {challenge.number} · {challenge.name}?</h4>
          {STAGES.map(stage => {
            const own = form.stages[challenge.number]?.[stage.key]
            const isClosed = closed[challenge.number]?.[stage.key] && !own
            const target = challenge.stages[stage.key]
            return (
              <Question key={stage.key} id={id(`${challenge.number}-${stage.key}`)}
                text={`${stage.label} · עד ${shortDate(target)}${target < date ? '' : ' (עוד לא הגיע)'}`}
                previous={isClosed ? [] : previous(r => STAGE_STATUSES.find(s => s.value === r.stages?.[challenge.number]?.[stage.key])?.label)}>
                {isClosed ? (
                  <p className="text-sm text-green-700">
                    ✓ בוצע (מביקור קודם){' '}
                    <button type="button" className="text-blue-600 underline"
                      onClick={() => setStage(challenge.number, stage.key, 'in_progress')}>פתח מחדש</button>
                  </p>
                ) : (
                  <Choices options={STAGE_STATUSES} value={own} onPick={value => setStage(challenge.number, stage.key, value)} />
                )}
              </Question>
            )
          })}
        </div>
      ))}

      <div className="space-y-3">
        <h4 className="text-sm font-semibold text-gray-700">עשייה ויצירה של התלמידים</h4>
        <p className="text-xs text-gray-500">{SCALE_HINT}</p>
        {CREATION_QUESTIONS.map(scale)}
      </div>

      <div className="space-y-3">
        <h4 className="text-sm font-semibold text-gray-700">אווירה בכיתה</h4>
        {scale(ATMOSPHERE_QUESTION)}
      </div>

      <label className="block text-sm text-gray-600">
        הערה
        <textarea value={form.note} onChange={e => onChange({ ...form, note: e.target.value })} rows={2}
          className="w-full mt-1 px-2 py-1 border rounded-lg" />
      </label>
    </div>
  )
}

function Section({ title, children }) {
  return (
    <section className="bg-white rounded-xl shadow-sm border border-gray-200 p-4 space-y-4">
      <h2 className="text-lg font-semibold text-gray-800">{title}</h2>
      {children}
    </section>
  )
}

function Question({ id, text, previous, children }) {
  const shown = previous.filter(p => p.value !== undefined)
  return (
    <div id={id} className="space-y-1">
      <p className="text-sm text-gray-800">{text}</p>
      {shown.length > 0 && (
        <p className="text-xs text-gray-400">
          בביקור הקודם: {shown.map(p => (p.label ? `${p.label}: ${p.value}` : p.value)).join(' · ')}
        </p>
      )}
      {children}
    </div>
  )
}

const choiceClass = on => `rounded-lg border text-sm py-2 ${on ? 'bg-blue-600 border-blue-600 text-white' : 'bg-white border-gray-300 text-gray-700'}`

function Choices({ options, value, onPick }) {
  return (
    <div className="flex flex-wrap gap-2">
      {options.map(o => (
        <button key={String(o.value)} type="button" aria-pressed={value === o.value}
          onClick={() => onPick(value === o.value ? undefined : o.value)}
          className={`px-4 ${choiceClass(value === o.value)}`}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

function Scale({ value, onPick }) {
  return (
    <div dir="ltr" className="grid grid-cols-11 gap-1">
      {Array.from({ length: 11 }, (_, n) => (
        <button key={n} type="button" aria-pressed={value === n} onClick={() => onPick(value === n ? undefined : n)}
          className={choiceClass(value === n)}>
          {n}
        </button>
      ))}
    </div>
  )
}
```

- [ ] **Step 2: Route** — in `App.jsx` add `import SchoolVisit from './pages/SchoolVisit.jsx'` and, after the `/schools` route:

```jsx
<Route path="/schools/visit" element={<SchoolVisit />} />
```

- [ ] **Step 3: Link from a meeting row** — in `Meetings.jsx` add `import { Link } from 'react-router-dom'`. In the past-meetings list under a school, insert immediately before the `<span className="text-xs text-gray-400">` that shows `new Date(meetingGroup.date).toLocaleDateString('he-IL')`:

```jsx
{schoolEntry.school !== 'ללא בית ספר' && (
  <Link
    to={`/schools/visit?school=${encodeURIComponent(schoolEntry.school)}&date=${dateInputValue(meetingGroup.date)}`}
    onClick={e => e.stopPropagation()}
    className="text-xs px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 hover:bg-blue-100"
  >
    📝 שבלונה
  </Link>
)}
```

Read `dateInputValue` (top of the file) first and confirm it returns `YYYY-MM-DD`; if it returns a different format, use `israelDate(meetingGroup.date)` from `../lib/programSchedule.js`.

- [ ] **Step 4: Check** — `npm run build` and `npx eslint src/pages/SchoolVisit.jsx src/lib` succeed.

- [ ] **Step 5: Commit** the three files — `feat: school visit questionnaire page`

---

### Task 7: Radar chart and school page card

**Files:**
- Create: `frontend/src/components/RadarChart.jsx`, `frontend/src/components/SchoolScoreCard.jsx`
- Modify: `frontend/src/pages/Schools.jsx`

- [ ] **Step 1: Create `RadarChart.jsx`**

```jsx
import { AXES } from '../lib/visitQuestions.js'

// Seven-axis radar, 0..10. series: [{ label, scores: { axisKey: { value } }, color, dash }] — each series also
// differs by line style, not only color. An axis with no data gets no point (never drawn as 0): the outline
// is broken there and the shape is not filled.

const CENTER = { x: 260, y: 190 }
const RADIUS = 120

export const SERIES_STYLES = [
  { color: '#2563eb', dash: undefined },
  { color: '#6b7280', dash: '6 4' },
  { color: '#ea580c', dash: '2 3' },
]

function point(index, value) {
  const angle = (Math.PI * 2 * index) / AXES.length - Math.PI / 2
  const r = (RADIUS * value) / 10
  return [CENTER.x + r * Math.cos(angle), CENTER.y + r * Math.sin(angle)]
}

const ring = value => AXES.map((_, i) => point(i, value).join(',')).join(' ')

export default function RadarChart({ series }) {
  return (
    <div>
      <ul className="flex flex-wrap justify-center gap-4 text-xs text-gray-600">
        {series.map(s => (
          <li key={s.label} className="flex items-center gap-1">
            <svg width="22" height="6" aria-hidden="true"><line x1="0" y1="3" x2="22" y2="3" stroke={s.color} strokeWidth="2.5" strokeDasharray={s.dash} /></svg>
            {s.label}
          </li>
        ))}
      </ul>
      <svg viewBox="0 0 520 380" className="w-full max-w-xl mx-auto" role="img"
        aria-label={`כוכב: ${series.map(s => s.label).join(', ')}`}>
        <g fill="none" stroke="#e5e7eb">
          {[2, 4, 6, 8, 10].map(v => <polygon key={v} points={ring(v)} />)}
          {AXES.map((a, i) => <line key={a.key} x1={CENTER.x} y1={CENTER.y} x2={point(i, 10)[0]} y2={point(i, 10)[1]} />)}
        </g>
        {series.map(s => {
          const points = AXES.map((a, i) => {
            const value = s.scores[a.key]?.value
            return value === null || value === undefined ? null : point(i, value)
          })
          const complete = points.every(Boolean)
          return (
            <g key={s.label} stroke={s.color} strokeWidth="2">
              {complete && <polygon points={points.join(' ')} fill={s.color} fillOpacity="0.08" strokeDasharray={s.dash} />}
              {!complete && points.map((p, i) => {
                const next = points[(i + 1) % points.length]
                return p && next ? <line key={i} x1={p[0]} y1={p[1]} x2={next[0]} y2={next[1]} strokeDasharray={s.dash} /> : null
              })}
              {points.map((p, i) => (p ? <circle key={AXES[i].key} cx={p[0]} cy={p[1]} r="3.5" fill={s.color} /> : null))}
            </g>
          )
        })}
        {AXES.map((a, i) => {
          const [x, y] = point(i, 13)
          // Under RTL, "start" is the right edge, so labels are simply centred on their anchor point.
          return <text key={a.key} x={x} y={y} textAnchor="middle" dominantBaseline="middle" fontSize="13" fill="#374151">{a.short}</text>
        })}
      </svg>
    </div>
  )
}
```

- [ ] **Step 2: Create `SchoolScoreCard.jsx`**

```jsx
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import RadarChart, { SERIES_STYLES } from './RadarChart.jsx'
import { AXES, PACE_STATUS } from '../lib/visitQuestions.js'
import { israelDate } from '../lib/programSchedule.js'
import { schoolScores, studentTeamScores, previousVisitDate, averageScores, isStale } from '../lib/schoolScores.js'
import { loadScoreData } from '../lib/visits.js'
import { schoolTeachers } from '../lib/schools.js'
import { allSchools } from '../lib/teams.js'
import { isMyTeacher, isAdminRow } from '../lib/teachers.js'

export const formatDay = iso => (iso ? `${Number(iso.slice(8))}.${Number(iso.slice(5, 7))}.${iso.slice(2, 4)}` : '')

/** Scores of every school of "my teachers": [{ school, teachers, scores }]. */
export function mySchoolScores(data, contacts, date) {
  const pool = contacts.filter(c => !isAdminRow(c) && isMyTeacher(c))
  return allSchools(pool).map(school => {
    const teachers = schoolTeachers(pool, school)
    return { school, teachers, scores: schoolScores({ ...data, school, teachers, date }) }
  })
}

export default function SchoolScoreCard({ school, teachers, contacts }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const today = israelDate()

  useEffect(() => {
    let cancelled = false
    loadScoreData()
      .then(d => { if (!cancelled) setData(d) })
      .catch(err => { console.error('Error loading school scores:', err); if (!cancelled) setError(err.message) })
    return () => { cancelled = true }
  }, [])

  const view = useMemo(() => {
    if (!data) return null
    const input = { ...data, school, teachers }
    const previousDate = previousVisitDate(data.visits, school, today)
    return {
      now: schoolScores({ ...input, date: today }),
      before: previousDate ? schoolScores({ ...input, date: previousDate }) : null,
      lms: studentTeamScores(data.teamRows.filter(r => r.school === school), teachers, school, data.schedule, today),
      average: averageScores(mySchoolScores(data, contacts, today).map(s => s.scores)),
      days: [...new Set(data.visits.filter(v => v.school === school).map(v => v.visit_date))].sort().reverse(),
    }
  }, [data, school, teachers, contacts, today])

  const visitUrl = date => `/schools/visit?school=${encodeURIComponent(school)}${date ? `&date=${date}` : ''}`

  return (
    <section className="bg-white rounded-xl shadow-sm border border-gray-200 p-4 sm:p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold text-gray-800">⭐ מצב בית הספר</h2>
        <div className="flex gap-2">
          <Link to="/compare" className="px-3 py-1.5 border rounded-lg text-sm text-gray-700 hover:bg-gray-50">השוואה בין בתי ספר</Link>
          <Link to={visitUrl()} className="px-3 py-1.5 bg-blue-600 text-white rounded-lg text-sm hover:bg-blue-700">📝 שבלונת ביקור</Link>
        </div>
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}
      {!error && !view && <p className="text-sm text-gray-500">טוען ציונים…</p>}
      {view && (
        <>
          <RadarChart series={[
            { label: 'עכשיו', scores: view.now, ...SERIES_STYLES[0] },
            ...(view.before ? [{ label: 'הביקור הקודם', scores: view.before, ...SERIES_STYLES[1] }] : []),
            { label: 'ממוצע בתי הספר שלי', scores: view.average, ...SERIES_STYLES[2] },
          ]} />
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-gray-500 border-b">
                  <th className="text-right font-normal py-1">פינה</th>
                  <th className="font-normal">עכשיו</th>
                  <th className="font-normal">קודם</th>
                  <th className="font-normal">ממוצע</th>
                  <th className="text-right font-normal">נכון ל</th>
                </tr>
              </thead>
              <tbody>
                {AXES.map(a => {
                  const score = view.now[a.key]
                  return (
                    <tr key={a.key} className="border-b border-gray-100">
                      <td className="py-1.5 text-gray-800">{a.label}</td>
                      <td className="text-center font-semibold">{score.value ?? <span className="font-normal text-gray-400">אין נתון</span>}</td>
                      <td className="text-center text-gray-500">{view.before?.[a.key].value ?? '—'}</td>
                      <td className="text-center text-gray-500">{view.average[a.key].value ?? '—'}</td>
                      <td className="text-gray-500 whitespace-nowrap">
                        {formatDay(score.date)}
                        {isStale(score.date, today) && <span className="mr-1 text-xs px-1.5 rounded bg-amber-100 text-amber-800">ישן</span>}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          {view.lms.teams.length > 0 && (
            <div>
              <h3 className="text-sm font-semibold text-gray-700 mb-1">נבחרות במערכת הלמידה · נכון ל-{formatDay(view.lms.date)}</h3>
              <ul className="text-sm divide-y divide-gray-100">
                {view.lms.teams.map(t => (
                  <li key={t.number} className="py-1 flex flex-wrap gap-x-3 text-gray-700">
                    <span className="font-medium">נבחרת {t.number} · {t.label}</span>
                    <span>{PACE_STATUS[t.status]}{t.unitsBehind > 0 && ` (${t.unitsBehind} יח׳)`}</span>
                    <span className="text-gray-500">קצב {t.pace} · היקף {t.scope} · {t.students} תלמידים</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {view.days.length > 0 && (
            <p className="text-sm text-gray-600">
              ביקורים (לחיצה לעריכה):{' '}
              {view.days.map(d => <Link key={d} to={visitUrl(d)} className="text-blue-600 hover:underline ml-3">{formatDay(d)}</Link>)}
            </p>
          )}
        </>
      )}
    </section>
  )
}
```

- [ ] **Step 3: Add to `Schools.jsx`** — import `SchoolScoreCard from '../components/SchoolScoreCard.jsx'`, and insert after the `<ProgressBanner .../>` line:

```jsx
<SchoolScoreCard key={`score-${school}`} school={school} teachers={teachers} contacts={contacts} />
```

- [ ] **Step 4: Check** — `npm run build` succeeds.

- [ ] **Step 5: Commit** the three files — `feat: school radar chart on the school page`

---

### Task 8: Comparison page

**Files:**
- Create: `frontend/src/pages/Compare.jsx`
- Modify: `frontend/src/App.jsx`

- [ ] **Step 1: Create `Compare.jsx`**

```jsx
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase.js'
import RadarChart, { SERIES_STYLES } from '../components/RadarChart.jsx'
import { mySchoolScores, formatDay } from '../components/SchoolScoreCard.jsx'
import { AXES } from '../lib/visitQuestions.js'
import { israelDate } from '../lib/programSchedule.js'
import { isStale } from '../lib/schoolScores.js'
import { loadScoreData } from '../lib/visits.js'

const MAX_SELECTED = SERIES_STYLES.length

export default function Compare() {
  const [rows, setRows] = useState(null)
  const [error, setError] = useState('')
  const [sort, setSort] = useState({ key: 'school', ascending: true })
  const [selected, setSelected] = useState([])
  const today = israelDate()

  useEffect(() => {
    let cancelled = false
    Promise.all([supabase.from('contacts').select('*').order('name'), loadScoreData()])
      .then(([contacts, data]) => {
        if (contacts.error) throw contacts.error
        if (!cancelled) setRows(mySchoolScores(data, contacts.data, israelDate()))
      })
      .catch(err => { console.error('Error loading comparison:', err); if (!cancelled) setError(err.message) })
    return () => { cancelled = true }
  }, [])

  // Schools without data on the sorted axis stay at the bottom in both directions.
  const sorted = useMemo(() => [...(rows || [])].sort((a, b) => {
    const direction = sort.ascending ? 1 : -1
    if (sort.key === 'school') return direction * a.school.localeCompare(b.school, 'he')
    const x = a.scores[sort.key].value
    const y = b.scores[sort.key].value
    if (x === null || y === null) return (x === null) - (y === null)
    return direction * (x - y)
  }), [rows, sort])

  const toggle = school => setSelected(list =>
    list.includes(school) ? list.filter(s => s !== school) : list.length < MAX_SELECTED ? [...list, school] : list)
  const sortBy = key => setSort(s => ({ key, ascending: s.key === key ? !s.ascending : true }))
  const arrow = key => (sort.key === key ? (sort.ascending ? ' ▲' : ' ▼') : '')

  if (error) return <p className="text-center py-12 text-red-600">{error}</p>
  if (!rows) return <p className="text-center py-12 text-gray-500">טוען...</p>

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-4">
        <h1 className="text-2xl font-bold text-gray-800">⭐ השוואה בין בתי ספר</h1>
        <p className="text-sm text-gray-500">סמן עד {MAX_SELECTED} בתי ספר כדי להציג אותם על כוכב אחד. לחיצה על כותרת ממיינת. ציון בכתום = נתון ישן.</p>
      </div>

      {selected.length > 0 && (
        <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-4">
          <RadarChart series={selected.map((school, i) => ({
            label: school, scores: rows.find(r => r.school === school).scores, ...SERIES_STYLES[i],
          }))} />
        </div>
      )}

      <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-gray-600 border-b">
              <th className="p-2" />
              <th className="text-right p-2"><button onClick={() => sortBy('school')}>בית ספר{arrow('school')}</button></th>
              {AXES.map(a => <th key={a.key} className="p-2"><button onClick={() => sortBy(a.key)} title={a.label}>{a.short}{arrow(a.key)}</button></th>)}
            </tr>
          </thead>
          <tbody>
            {sorted.map(r => (
              <tr key={r.school} className="border-b border-gray-100">
                <td className="p-2 text-center">
                  <input type="checkbox" className="w-4 h-4" aria-label={`הצג את ${r.school} בכוכב`}
                    checked={selected.includes(r.school)} disabled={!selected.includes(r.school) && selected.length >= MAX_SELECTED}
                    onChange={() => toggle(r.school)} />
                </td>
                <td className="p-2 whitespace-nowrap">
                  <Link to={`/schools?school=${encodeURIComponent(r.school)}`} className="text-blue-700 hover:underline">{r.school}</Link>
                </td>
                {AXES.map(a => {
                  const score = r.scores[a.key]
                  return (
                    <td key={a.key} className={`p-2 text-center ${isStale(score.date, today) ? 'text-amber-700' : 'text-gray-800'}`}
                      title={score.date ? `נכון ל-${formatDay(score.date)}` : 'אין נתון'}>
                      {score.value ?? <span className="text-gray-300">—</span>}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
```

- [ ] **Step 2: Route** — in `App.jsx` add `import Compare from './pages/Compare.jsx'` and `<Route path="/compare" element={<Compare />} />`.

- [ ] **Step 3: Check** — `npm run build` succeeds.

- [ ] **Step 4: Commit** both files — `feat: school comparison page`

---

### Task 9: Edit target dates in Settings

**Files:**
- Create: `frontend/src/components/ProgramScheduleEditor.jsx`
- Modify: `frontend/src/pages/Settings.jsx`

- [ ] **Step 1: Create `ProgramScheduleEditor.jsx`**

```jsx
import { useEffect, useState } from 'react'
import { STAGES, resolveSchedule, unitDueDates } from '../lib/programSchedule.js'
import { challengeUnitRows } from '../lib/schoolScores.js'
import { loadScheduleOverrides, saveScheduleOverrides, loadSchoolRows } from '../lib/visits.js'

// Target dates of the process stages and the LMS units. Only changed dates are stored (as overrides);
// it saves itself, separately from the rest of the settings page.

export default function ProgramScheduleEditor() {
  const [overrides, setOverrides] = useState(null)
  const [unitRows, setUnitRows] = useState([])
  const [number, setNumber] = useState(1)
  const [status, setStatus] = useState('')

  useEffect(() => {
    Promise.all([loadScheduleOverrides(), loadSchoolRows()])
      .then(([o, rows]) => { setOverrides(o); setUnitRows(rows.filter(r => r.role === 'students')) })
      .catch(err => setStatus('שגיאה בטעינה: ' + err.message))
  }, [])

  if (!overrides) return <p className="text-sm text-gray-500">{status || 'טוען...'}</p>

  const schedule = resolveSchedule(overrides)
  const challenge = schedule.find(c => c.number === number)
  // Unit names by position, from the imported LMS data.
  const names = new Map(challengeUnitRows(unitRows, number).map(r => [r.position, r.unit]))
  const positions = [...names.keys()].sort((a, b) => a - b)
  const unitDates = unitDueDates(challenge, positions)

  function setDate(kind, key, value) {
    if (!value) return
    setStatus('')
    setOverrides(o => ({ ...o, [number]: { ...o[number], [kind]: { ...o[number]?.[kind], [key]: value } } }))
  }

  async function save(next) {
    setStatus('שומר...')
    try {
      await saveScheduleOverrides(next)
      setOverrides(next)
      setStatus('נשמר')
    } catch (err) {
      setStatus('שגיאה בשמירה: ' + err.message)
    }
  }

  function reset() {
    if (!confirm(`להחזיר את כל תאריכי אתגר ${number} לברירת המחדל?`)) return
    const next = { ...overrides }
    delete next[number]
    save(next)
  }

  const dateRow = (kind, key, label, value) => (
    <label key={`${kind}-${key}`} className="flex items-center justify-between gap-3 text-sm text-gray-700">
      <span>{label}</span>
      <input type="date" value={value} onChange={e => setDate(kind, key, e.target.value)} className="px-2 py-1 border rounded-lg" />
    </label>
  )

  return (
    <div className="space-y-3">
      <select value={number} onChange={e => setNumber(Number(e.target.value))} className="px-3 py-2 border rounded-lg bg-white text-sm">
        {schedule.map(c => <option key={c.number} value={c.number}>אתגר {c.number} · {c.name}</option>)}
      </select>
      <h3 className="text-sm font-semibold text-gray-700">שלבי התהליך (להשלים עד)</h3>
      {STAGES.map(s => dateRow('stages', s.key, s.label, challenge.stages[s.key]))}
      <h3 className="text-sm font-semibold text-gray-700">יחידות במערכת הלמידה</h3>
      {positions.length === 0
        ? <p className="text-sm text-gray-500">עדיין אין נתוני יחידות לאתגר הזה.</p>
        : positions.map(p => dateRow('units', p, names.get(p), unitDates[p]))}
      <div className="flex items-center gap-3">
        <button type="button" onClick={() => save(overrides)} className="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm">שמור תאריכים</button>
        <button type="button" onClick={reset} className="px-4 py-2 border rounded-lg text-sm">חזרה לברירת מחדל</button>
        <span className="text-sm text-gray-600">{status}</span>
      </div>
    </div>
  )
}
```

- [ ] **Step 2: Wire into `Settings.jsx`.** Add `import ProgramScheduleEditor from '../components/ProgramScheduleEditor.jsx'`. Insert before the `{/* Import contacts */}` block:

```jsx
<div className="bg-white rounded-xl shadow-sm border border-gray-200 p-6">
  <h2 className="text-lg font-semibold text-gray-800 mb-4">לוח זמנים של התוכנית</h2>
  <ProgramScheduleEditor />
</div>
```

- [ ] **Step 3: Stop the page's save from overwriting it.** `saveSettings` writes the whole row that was loaded earlier. Replace `.update(settings)` with `.update(rest)` and add as the first line inside its `try`:

```js
// program_schedule is saved by ProgramScheduleEditor; sending the loaded copy back would undo it.
const { program_schedule: _ownedByEditor, ...rest } = settings
```

- [ ] **Step 4: Check** — `npm run build` succeeds.

- [ ] **Step 5: Commit** both files — `feat: edit program target dates in settings`

---

### Task 10: Verify in the browser and update docs

**Files:**
- Modify: `docs/ARCHITECTURE.md`, `docs/README.md`

- [ ] **Step 1: Ask the user to run the SQL.** Show the Task 5 SQL block and ask them to run it once in the Supabase SQL editor (project `teacher-crm`). Wait for confirmation.

- [ ] **Step 2: Run locally** with the `run-teacher-crm` skill, from the worktree. `frontend/.env.local` and `backend/.env` are gitignored: copy them from the main checkout, and run `npm install` in both folders. If port 5173 is taken, report which process holds it; do not kill it.

- [ ] **Step 3: Manual checks.** The local app writes to the **real** database, so test with a visit date of `2026-10-26` on one school and delete those rows afterwards from the Supabase table editor (ask the user before deleting).
  1. School page shows the card; the LMS axes have values without any visit (pace, scope, teacher LMS); the rest say "אין נתון".
  2. Questionnaire at phone width (375px): no horizontal scroll, the 0–10 buttons are tappable.
  3. Multi-team teacher: the "differences" question appears; yes → one form per team; no → confirm dialog.
  4. Counter and "what's missing" update; tapping a missing item scrolls to it.
  5. Reload before saving → draft restored. Save → reopen the same date → same answers.
  6. Switch separate → combined, save, reopen: one record, no leftover team records.
  7. Radar, comparison page sort and 3-school overlay, schedule editor save + reset.
  8. Settings "שמור הגדרות" after editing a date does not revert the date.
  9. Teacher page: edit teams and save; ids are preserved (previous answers still show per team).

- [ ] **Step 4: Check one school's teacher-LMS score and each team's pace and scope by hand** against the progress banner's "לפי נבחרת" view for that school, and report the numbers to the user.

- [ ] **Step 5: Update docs.** In `docs/ARCHITECTURE.md` add: routes `/schools/visit` and `/compare`; a `school_visits` table row (owner full access; raw answers only, scores computed in `lib/schoolScores.js`; `team_id` null = all of the teacher's teams, `contact_id` null = school-level equipment row); `settings.program_schedule`; the team `id` inside `custom_fields.teams`; the new shared modules; and `node --test test/*.test.mjs`. Add one row to the feature log in `docs/README.md`.

- [ ] **Step 6: Commit** both docs — `docs: school visit template and radar`. Then send the user the local link and a short Hebrew checklist. Do not push.

---

## Spec coverage

| Spec section | Tasks |
|---|---|
| Axes and questions | 2 |
| Filling unit: team | 3 (`teacherUnits`), 4, 5 (team ids), 6 |
| Schedule, holidays, stage and unit dates | 1, 9 |
| Calculations and school score | 3 |
| Data | 5 |
| Questionnaire screen | 4, 6 |
| School page, comparison, settings | 7, 8, 9 |
| Tests and manual checks | 1, 3, 4, 10 |
