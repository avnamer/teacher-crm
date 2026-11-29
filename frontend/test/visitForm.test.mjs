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
