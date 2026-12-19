import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveSchedule, unitDueDates, addDays } from '../src/lib/programSchedule.js'
import {
  scheduleScore, weightedAverage, teacherUnits, studentTeamScores, teacherLmsScore, schoolScores,
  previousVisitDate, averageScores, isStale, currentUnit,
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

test('each full week of delay takes 6 points (three rings): one week = 4, two or more = 0', () => {
  const research = { 1: { brief: 'done', research: 'in_progress' } }
  assert.equal(scheduleScore(schedule, research, '2026-11-15'), 4)
  assert.equal(scheduleScore(schedule, research, '2026-11-22'), 0)
})

test('still in research on 29.11 is three weeks late = 0', () => {
  assert.equal(scheduleScore(schedule, { 1: { brief: 'done', research: 'in_progress' } }, '2026-11-29'), 0)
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
    rec({ team_id: 't2', answers: { atmosphere: 10, creation_in_class: 6 } }),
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
    rec({ visit_date: '2026-11-01', answers: { creation_in_class: 4, atmosphere: 4 } }),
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

test('student teams: pace needs 30% in a unit', () => {
  const rows = [...studentRows(1, [8, 2, 0, 0, 0, 0]), ...studentRows(2, [12, 12, 9, 0, 0, 0])]
  const r = studentTeamScores(rows, [dana], SCHOOL, unitDates, '2026-11-29')
  assert.equal(r.date, '2026-11-25')
  assert.deepEqual(r.teams.map(t => [t.number, t.students, t.pace, t.scope, t.status, t.unitsBehind]), [
    [1, 10, 0, null, 'late', 1], // unit 2 (due 10.11) only 20%: two full weeks late
    [2, 30, 10, null, 'ahead', 0], // exactly 30% in unit 3, which is not due yet
  ])
  const s = schoolScores({ school: SCHOOL, teachers: [dana], visits: [], teamRows: rows, schedule: unitDates, date: '2026-11-29' })
  assert.equal(s.studentPace.value, 7.5)
  assert.deepEqual(s.studentScope, { value: null, date: null }) // usage comes only from the usage figures
})

test('student teams: a skipped unit does not lower pace; LMS count when the CRM has none', () => {
  const noTeams = { id: 'd', name: 'דנה כהן', school: SCHOOL }
  const rows = studentRows(1, [0, 40, 0, 0, 0, 0]).map(r => ({ ...r, registered: 50 }))
  const [team] = studentTeamScores(rows, [noTeams], SCHOOL, unitDates, '2026-11-29').teams
  assert.deepEqual([team.students, team.pace, team.status], [50, 10, 'on_time'])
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

test('a future target in the middle of the stages does not hide a later late stage', () => {
  const outOfOrder = resolveSchedule({ 1: { stages: { brief: '2026-12-10' } } })
  assert.equal(scheduleScore(outOfOrder, { 1: { research: 'in_progress' } }, '2026-11-29'), 0)
})

test('student teams: a unit at position 0 counts as behind when nothing was reached', () => {
  const s = resolveSchedule({ 1: { units: { 0: '2026-11-01', 1: '2026-12-01' } } })
  const rows = [0, 1].map(position =>
    lmsRow('students', CH1, `יחידה ${position}`, position, 0, { team: 1, teacher_name: 'דנה' }))
  const [team] = studentTeamScores(rows, [dana], SCHOOL, s, '2026-11-29').teams
  assert.deepEqual([team.pace, team.status, team.unitsBehind], [0, 'late', 1])
})

test('a holiday inside a delay is not counted', () => {
  const stages = { 1: { ...done(['brief', 'research', 'sketch']), model: 'in_progress' } }
  assert.equal(scheduleScore(schedule, stages, '2026-12-14'), 4) // 16 days late, 7 of them Hanukkah
})

test('teacher LMS of a school weights teachers by their students', () => {
  const ron = { id: 'r', name: 'רון לוי', school: SCHOOL, custom_fields: { teams: [{ id: 'r1', students: 10 }] } }
  const COURSE = 'מערכי שיעור למורה'
  const rows = [['דנה', 1, [1, 1]], ['רון', 2, [1, 0]]].flatMap(([teacher_name, team, entered]) =>
    entered.map((n, i) => lmsRow('teachers', COURSE, `מערך ${i + 1}`, i + 1, n, { team, teacher_name })))
  const s = schoolScores({ school: SCHOOL, teachers: [dana, ron], visits: [], teamRows: rows, schedule, date: '2026-11-29' })
  assert.deepEqual(s.teacherLms, { value: 9, date: '2026-11-25' }) // (10 * 40 + 5 * 10) / 50
})

test('student delay is measured on the snapshot day, not on D', () => {
  const rows = studentRows(1, [40, 0, 0, 0, 0, 0])
  const r = studentTeamScores(rows, [dana], SCHOOL, unitDates, '2027-01-10')
  // on 25.11 unit 2 (due 10.11) is two weeks late; measured on 10.1 it would score 0 with five units behind
  assert.deepEqual([r.date, r.teams[0].pace, r.teams[0].unitsBehind], ['2026-11-25', 0, 1])
})

test('a snapshot time is converted to a date once, not once per row', () => {
  const stamps = ['2026-11-23T10:00:00+00:00', '2026-11-24T10:00:00+00:00']
  const rows = stamps.flatMap(as_of => Array.from({ length: 50 }, (_, i) =>
    lmsRow(i % 2 ? 'teachers' : 'students', CH1, `יחידה ${i}`, i, 1, { team: 1, teacher_name: 'דנה', registered: 40, as_of })))
  const original = Date.prototype.toLocaleDateString
  let calls = 0
  Date.prototype.toLocaleDateString = function (...args) { calls++; return original.apply(this, args) }
  try {
    schoolScores({ school: SCHOOL, teachers: [dana], visits: [], teamRows: rows, schedule, date: '2026-11-29' })
  } finally {
    Date.prototype.toLocaleDateString = original
  }
  assert.ok(calls <= stamps.length, `${calls} conversions for ${stamps.length} snapshot times`)
})

test('a team that never reached any unit scores 0 as soon as a target passed, even by a day', () => {
  const [team] = studentTeamScores(
    studentRows(1, [2, 0, 0, 0, 0, 0]).map(r => ({ ...r, as_of: '2026-11-02T10:00:00+00:00' })),
    [dana], SCHOOL, unitDates, '2026-11-29').teams
  assert.deepEqual([team.pace, team.status], [0, 'late'])
})

test('a team that reached an earlier challenge is not "never started" in the next one', () => {
  const s = resolveSchedule({ 2: { units: { 1: '2026-12-28', 2: '2027-01-30' } } })
  const rows = [
    ...studentRows(1, [20]), // 20 of the 40 CRM students
    ...[1, 2].map(position => lmsRow('students', 'אתגר 02 | המשך | מבוא', `יחידה ${position}`, position, 0,
      { team: 1, teacher_name: 'דנה', registered: 10 })),
  ].map(r => ({ ...r, as_of: '2026-12-29T10:00:00+00:00' }))
  const [team] = studentTeamScores(rows, [dana], SCHOOL, s, '2026-12-30').teams
  assert.deepEqual([team.pace, team.status], [10, 'late']) // one day late: no full week yet
})

test('current unit: the first one whose target has not passed, only inside the challenge window', () => {
  const name = 'אתגר 01 | הטוטם'
  const rows = [0, 1, 2, 3].map(p => ({ role: 'students', as_of: '2026-10-26T10:00:00Z', challenge: name, unit: 'יחידה ' + p, position: p }))
  rows.push({ role: 'students', as_of: '2026-10-26T10:00:00Z', challenge: name, unit: name, position: -1 })
  const targets = unitDueDates(schedule[0], [0, 1, 2, 3])
  assert.deepEqual(currentUnit(rows, schedule, name, targets[1]), { label: 'יחידה 1', target: targets[1] })
  assert.equal(currentUnit(rows, schedule, name, addDays(targets[1], 1)).label, 'יחידה 2')
  assert.equal(currentUnit(rows, schedule, name, '2026-10-24'), null) // not published yet
  assert.equal(currentUnit(rows, schedule, name, addDays(targets[3], 1)), null) // all targets passed
  assert.equal(currentUnit(rows, schedule, 'קורס למורים', targets[1]), null)
})

const usage = (team, extra = {}) => ({
  school: SCHOOL, team, challenge: 1, as_of: '2026-11-25T15:59:00+00:00', students_registered: 99,
  logged_14d: 4, completed: { 0: 9, 1: 8, 2: 4 }, submitted: 5, avg_videos: '2.00', avg_seconds: '30.0', total_videos: 5, ...extra,
})

test('usage figures: 80% for usage and completion, the whole team for submissions, videos out of all', () => {
  const rows = [...studentRows(1, [8, 2, 0, 0, 0, 0]), ...studentRows(2, [12, 12, 9, 0, 0, 0])]
  const metrics = [usage(1), usage(2, { logged_14d: 30, completed: { 1: 24, 2: 24 }, submitted: 30, avg_videos: 5 })]
  const r = studentTeamScores(rows, [dana], SCHOOL, unitDates, '2026-11-29', metrics)
  assert.equal(r.usageDate, '2026-11-25')
  assert.deepEqual(r.teams.map(t => [t.students, t.scope, t.completion, t.submission, t.depth, t.seconds]), [
    [10, 5, 7.5, 5, 4, 30], // 4 of 10 logged in; units 1 and 2 due: 8/10 = full, 4/10 = half
    [30, 10, 10, 10, 10, 30], // the intro (unit 0) is not one of the due units
  ])
  const s = schoolScores({ school: SCHOOL, teachers: [dana], visits: [], teamRows: rows, teamMetrics: metrics, schedule: unitDates, date: '2026-11-29' })
  assert.deepEqual(s.studentScope, { value: 8.8, date: '2026-11-25' })
  assert.equal(s.submission.value, 8.8)
})

test('usage figures: more logins than the CRM team is capped, a missing figure is no data and not 0', () => {
  const rows = studentRows(1, [8, 2, 0, 0, 0, 0])
  const metrics = [usage(1, { logged_14d: 40, submitted: null, avg_videos: null })]
  const [team] = studentTeamScores(rows, [dana], SCHOOL, unitDates, '2026-11-29', metrics).teams
  assert.deepEqual([team.scope, team.submission, team.depth], [10, null, null])
})

test('usage figures from after the asked date are not used', () => {
  const rows = studentRows(1, [8, 2, 0, 0, 0, 0])
  const metrics = [usage(1, { as_of: '2026-12-06T12:33:00+00:00' })]
  const [team] = studentTeamScores(rows, [dana], SCHOOL, unitDates, '2026-11-29', metrics).teams
  assert.deepEqual([team.scope, team.completion, team.submission, team.depth], [null, null, null, null])
})
