import { test } from 'node:test'
import assert from 'node:assert/strict'
import { teamNames } from '../src/lib/teams.js'
import { lmsAssignments } from '../src/lib/lmsTeacher.js'
import { teacherUnits, studentTeamScores, teamStarScores, schoolScores } from '../src/lib/schoolScores.js'
import { resolveSchedule } from '../src/lib/programSchedule.js'

const SCHOOL = 'בית ספר'
const schedule = resolveSchedule({})
const teacher = (id, name, teams) => ({ id, name, school: SCHOOL, custom_fields: { teams } })

test('a team is named by class and study day', () => {
  assert.deepEqual(teamNames([{ grades: ["ז'"], schedule: { 1: [7, 8], 3: [7] } }]), ["כיתה ז' · יום שני, רביעי"])
  assert.deepEqual(teamNames([{ grades: [] }]), ['ללא כיתה · ללא יום לימוד'])
})

test('teams that would get the same name are numbered', () => {
  assert.deepEqual(teamNames([{ students: 5 }, { students: 4 }]),
    ['ללא כיתה · ללא יום לימוד · נבחרת 1', 'ללא כיתה · ללא יום לימוד · נבחרת 2'])
})

test('one CRM team gets all of the teacher LMS teams', () => {
  assert.deepEqual(lmsAssignments([{ students: 10 }], [4, 5]), [0, 0])
  assert.deepEqual(lmsAssignments([], [1]), [null])
})

test('several CRM teams are linked only by the chosen LMS number, never by order', () => {
  assert.deepEqual(lmsAssignments([{}, {}], [1, 2]), [null, null])
  assert.deepEqual(lmsAssignments([{ lmsTeam: 2 }, { lmsTeam: 1 }], [1, 2]), [1, 0])
  assert.deepEqual(lmsAssignments([{ lmsTeam: 2 }, {}], [1, 2]), [null, 0])
})

test('a number chosen for two teams links neither', () => {
  assert.deepEqual(lmsAssignments([{ lmsTeam: 1 }, { lmsTeam: 1 }], [1]), [null])
})

test('questionnaire units are labelled with the team name', () => {
  const t = teacher('a', 'סמא', [{ id: 't1', grades: ["ח'"], schedule: { 0: [1] } }])
  assert.deepEqual(teacherUnits(t, SCHOOL).map(u => u.label), ["כיתה ח' · יום ראשון"])
})

// Challenge 1: two unit rows per LMS team. Team 1 entered everything, team 2 nothing.
const rows = [1, 2].flatMap(team => [1, 2].map(position => ({
  school: SCHOOL, team, teacher_name: 'סמא', role: 'students', challenge: 'אתגר 01 | הטוטם | מבוא',
  unit: `יחידה ${position}`, position, entered: team === 1 ? 10 : 0, registered: 10, as_of: '2026-11-25T12:00:00Z',
})))
// The usage figures: 10 students of team 1 logged in, none of team 2.
const teamMetrics = [1, 2].map(team => ({
  school: SCHOOL, team, challenge: 1, as_of: '2026-11-25T12:00:00Z', logged_14d: team === 1 ? 10 : 0, completed: {},
}))

test('each team star has its own pace and scope, by the chosen LMS number', () => {
  const t = teacher('a', 'סמא', [
    { id: 't1', grades: ["ז'"], students: 10, lmsTeam: 2 },
    { id: 't2', grades: ["ח'"], students: 20, lmsTeam: 1 },
  ])
  const stars = teamStarScores({ school: SCHOOL, teachers: [t], visits: [], teamRows: rows, teamMetrics, schedule, date: '2026-11-29' })
  assert.deepEqual(stars.map(s => s.name), ["סמא · כיתה ז' · ללא יום לימוד", "סמא · כיתה ח' · ללא יום לימוד"])
  assert.equal(stars[0].scores.studentScope.value, 0)
  assert.equal(stars[1].scores.studentScope.value, 6.3) // 10 of 20 CRM students, full score at 80%
  const lms = studentTeamScores(rows, [t], SCHOOL, schedule, '2026-11-29')
  assert.deepEqual(lms.teams.map(x => [x.number, x.students]), [[1, 20], [2, 10]])
})

test('without a chosen number the team star shows the school pace and scope, and says so', () => {
  const t = teacher('a', 'סמא', [{ id: 't1', students: 10 }, { id: 't2', students: 20 }])
  const input = { school: SCHOOL, teachers: [t], visits: [], teamRows: rows, teamMetrics, schedule, date: '2026-11-29' }
  const school = schoolScores(input)
  assert.notEqual(school.studentScope.value, null)
  for (const star of teamStarScores(input)) {
    assert.equal(star.schoolAverage, true)
    assert.deepEqual(star.scores.studentPace, school.studentPace)
    assert.deepEqual(star.scores.studentScope, school.studentScope)
  }
})

test('a team with a chosen number keeps its own scores while the others show the school average', () => {
  const t = teacher('a', 'סמא', [{ id: 't1', students: 10, lmsTeam: 2 }, { id: 't2', students: 10 }])
  const input = { school: SCHOOL, teachers: [t], visits: [], teamRows: rows, teamMetrics, schedule, date: '2026-11-29' }
  const [linked, unlinked] = teamStarScores(input)
  assert.deepEqual([linked.schoolAverage, linked.scores.studentScope.value], [false, 0])
  assert.deepEqual([unlinked.schoolAverage, unlinked.scores.studentScope], [true, schoolScores(input).studentScope])
})

test('with no LMS data there is nothing to average and no warning', () => {
  const t = teacher('a', 'סמא', [{ id: 't1' }, { id: 't2' }])
  const stars = teamStarScores({ school: SCHOOL, teachers: [t], visits: [], teamRows: [], schedule, date: '2026-11-29' })
  assert.deepEqual(stars.map(s => [s.schoolAverage, s.scores.studentPace.value]), [[false, null], [false, null]])
})

test('visit answers go to their team; shared answers and school equipment go to every team', () => {
  const t = teacher('a', 'סמא', [{ id: 't1' }, { id: 't2' }])
  const record = over => ({ school: SCHOOL, contact_id: 'a', team_id: null, visit_date: '2026-11-10', answers: {}, stages: {}, ...over })
  const visits = [
    record({ team_id: 't1', answers: { atmosphere: 9 } }),
    record({ team_id: 't2', answers: { atmosphere: 4 } }),
  ]
  const input = { school: SCHOOL, teachers: [t], teamRows: [], schedule, date: '2026-11-29' }
  assert.deepEqual(teamStarScores({ ...input, visits }).map(s => s.scores.atmosphere.value), [9, 4])
  assert.deepEqual(teamStarScores({ ...input, visits: [record({ answers: { atmosphere: 7 } })] }).map(s => s.scores.atmosphere.value), [7, 7])
})
