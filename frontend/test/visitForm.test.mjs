import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveSchedule } from '../src/lib/programSchedule.js'
import { teacherUnits, schoolScores } from '../src/lib/schoolScores.js'
import {
  initialModel, setDiffer, closedStages, previousAnswers, completeness, toRecords, staleRecordIds,
  baselineOf, dayChanged, idsToDelete, dayAfterSave, visitContacts, teamsSignature, draftStatus,
} from '../src/lib/visitForm.js'
import { assignTeamIds } from '../src/lib/teams.js'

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
  // dana: differ question only; ron: 3 scales + 4 due stages; equipment: 4
  assert.equal(c.total, 12)
  assert.equal(c.answered, 0)
  m.teachers.r.forms.all.answers.atmosphere = 8
  const c2 = completeness({ model: m, teachers: list, prior: [], schedule, date })
  assert.equal(c2.total, 11)
  assert.equal(c2.answered, 1)
})

test('stages closed earlier are not asked again', () => {
  const m = initialModel(list, [])
  m.teachers.r.forms.all.answers.atmosphere = 8
  const prior = [rec({ contact_id: 'r', stages: { 1: { brief: 'done' } } })]
  assert.equal(completeness({ model: m, teachers: list, prior, schedule, date }).total, 10)
})

test('records: untouched teachers are skipped, closed stages carried, opening once', () => {
  const m = initialModel(list, [])
  m.teachers.d = setDiffer(m.teachers.d, list[0].units, true)
  m.teachers.d.opening.open_install = true
  m.teachers.d.forms.t1.stages = { 1: { research: 'in_progress' } }
  m.teachers.d.forms.t2.answers.atmosphere = 5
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

test('records of deleted teams are ignored when a saved day is loaded', () => {
  const gone = rec({ team_id: 'old', answers: { atmosphere: 1 }, opening: { open_install: true } })
  const m = initialModel(list, [gone])
  assert.deepEqual(m.teachers.d, initialModel(list, []).teachers.d)
  const single = [{ id: 'd', name: 'דנה', units: [list[0].units[1]] }]
  const day = [gone, rec({ team_id: 't2', answers: { atmosphere: 8 } })]
  assert.equal(initialModel(single, day).teachers.d.forms.all.answers.atmosphere, 8)
  assert.deepEqual(initialModel(single, [gone]).teachers.d, { differ: false, forms: { all: { answers: {}, stages: {}, note: '' } }, opening: {} })
})

test('stale rows: replaced rows are deleted, history of deleted teams and other teachers is kept', () => {
  const row = (id, contact_id, team_id) => ({ id, contact_id, team_id })
  const day = [
    row(1, 'd', null), row(2, 'd', 't1'), row(3, 'd', 't2'), row(4, 'd', 'old'),
    row(5, 'r', null), row(6, 'other', null), row(7, null, null), row(8, 'r', 'old'),
  ]
  assert.deepEqual(staleRecordIds(day, [2], list), [1, 3, 5, 7])
  assert.deepEqual(staleRecordIds(day, [1, 2, 3, 5, 7], list), [])
})

test('loading a saved day: carried done stages show as closed and are merged again on save', () => {
  const prior = [rec({ stages: { 1: { brief: 'done' }, 2: { brief: 'done' } } })]
  const day = [rec({ visit_date: date, answers: { atmosphere: 5 }, stages: { 1: { brief: 'done', research: 'done' }, 2: { brief: 'done' } } })]
  const m = initialModel(list, day, prior)
  assert.deepEqual(m.teachers.d.forms.all.stages, { 1: { research: 'done' } })
  const [row] = toRecords({ model: m, teachers: list, prior, school: SCHOOL, date })
  assert.deepEqual(row.stages, day[0].stages)
  // without the earlier visit the same stage is the day's own answer
  assert.deepEqual(initialModel(list, day, []).teachers.d.forms.all.stages, day[0].stages)
  const reopened = [rec({ visit_date: date, stages: { 1: { brief: 'in_progress' } } })]
  assert.deepEqual(initialModel(list, reopened, prior).teachers.d.forms.all.stages, { 1: { brief: 'in_progress' } })
})

test('loading separate forms: a stage is stripped only if closed for that team', () => {
  const prior = [rec({ team_id: 't1', stages: { 1: { brief: 'done' } } })]
  const day = ['t1', 't2'].map(team_id => rec({ team_id, visit_date: date, answers: { atmosphere: 5 }, stages: { 1: { brief: 'done' } } }))
  const m = initialModel(list, day, prior)
  assert.deepEqual(m.teachers.d.forms.t1.stages, {})
  assert.deepEqual(m.teachers.d.forms.t2.stages, { 1: { brief: 'done' } })
})

test('records: answering only the differ question saves nothing', () => {
  const save = m => toRecords({ model: m, teachers: list, prior: [], school: SCHOOL, date })
  for (const differ of [true, false]) {
    const m = initialModel(list, [])
    m.teachers.d = setDiffer(m.teachers.d, list[0].units, differ)
    assert.deepEqual(save(m), [])
  }
})

test('records: empty team forms are skipped and opening goes on the first written row', () => {
  const m = initialModel(list, [])
  m.teachers.d = setDiffer(m.teachers.d, list[0].units, true)
  m.teachers.d.opening.open_install = true
  const save = () => toRecords({ model: m, teachers: list, prior: [], school: SCHOOL, date })
  assert.deepEqual(save().map(r => [r.team_id, r.opening]), [['t1', { open_install: true }]])
  m.teachers.d.forms.t2.note = 'הערה'
  assert.deepEqual(save().map(r => [r.team_id, r.opening]), [['t2', { open_install: true }]])
})

test('previous answers: stay labelled when only some teams have an answer', () => {
  const partial = [rec({ team_id: 't1', answers: { atmosphere: 6 } })]
  assert.deepEqual(previousAnswers(partial, list[0].units, r => r.answers.atmosphere), [{ label: list[0].units[0].label, value: 6 }])
})

test('separate -> combined keeps the first team form that has content', () => {
  const s = setDiffer(initialModel(list, []).teachers.d, list[0].units, true)
  s.forms.t2.answers.atmosphere = 3
  assert.equal(setDiffer(s, list[0].units, false).forms.all.answers.atmosphere, 3)
})

// What the database holds after a save: rows are upserted on (contact_id, team_id), then stale ones are deleted.
function saveDay(day, model, teachers, prior) {
  const rows = toRecords({ model, teachers, prior, school: SCHOOL, date })
  const upserted = rows.map(r => {
    const existing = day.find(d => d.contact_id === r.contact_id && d.team_id === r.team_id)
    return { ...r, id: existing?.id || `${r.contact_id}/${r.team_id}` }
  })
  const savedIds = upserted.map(r => r.id)
  const all = [...day.filter(d => !savedIds.includes(d.id)), ...upserted]
  const stale = staleRecordIds(all, savedIds, teachers)
  return { rows, stale, day: all.filter(r => !stale.includes(r.id)) }
}

test('save -> reload -> save keeps a row of carried stages after a back-dated earlier visit', () => {
  const first = initialModel(list, [])
  first.teachers.r.forms.all.stages = { 1: { brief: 'done' } }
  const saved = saveDay([], first, list, [])
  const backDated = [rec({ contact_id: 'r', stages: { 1: { brief: 'done' } } })]
  const again = saveDay(saved.day, initialModel(list, saved.day, backDated), list, backDated)
  assert.deepEqual(again.rows, saved.rows)
  assert.deepEqual(again.stale, [])
})

test('save -> reload -> save keeps a stage that was reopened and marked done again', () => {
  const prior = [rec({ contact_id: 'r', stages: { 1: { brief: 'done' } } })]
  const first = initialModel(list, [], prior)
  first.teachers.r.forms.all.stages = { 1: { brief: 'done' } }
  const saved = saveDay([], first, list, prior)
  assert.deepEqual(saved.rows.map(r => [r.contact_id, r.stages]), [['r', { 1: { brief: 'done' } }]])
  const again = saveDay(saved.day, initialModel(list, saved.day, prior), list, prior)
  assert.deepEqual(again.rows, saved.rows)
  assert.deepEqual(again.stale, [])
})

test('teams without ids or with duplicate ids get one combined questionnaire', () => {
  for (const ids of [[undefined, undefined], ['x', 'x'], [undefined, 't2']]) {
    const teacher = { ...dana, custom_fields: { teams: [{ id: ids[0], students: 10 }, { id: ids[1], students: 30 }] } }
    const odd = [{ id: 'd', name: 'דנה', units: teacherUnits(teacher, SCHOOL) }]
    const m = initialModel(odd, [])
    assert.deepEqual(m.teachers.d, { differ: false, forms: { all: { answers: {}, stages: {}, note: '' } }, opening: {} })
    assert.equal(setDiffer(m.teachers.d, odd[0].units, true), m.teachers.d)
    const c = completeness({ model: m, teachers: odd, prior: [], schedule, date })
    assert.ok(!c.missing.some(q => q.id === 'q-d-differ'))
    m.teachers.d.forms.all.answers.atmosphere = 8
    const saved = saveDay([], m, odd, [])
    assert.deepEqual(saved.rows.map(r => [r.contact_id, r.team_id]), [['d', null]])
    assert.deepEqual(initialModel(odd, saved.day).teachers.d.forms.all.answers, { atmosphere: 8 })
  }
})

test('a teacher without separate forms still loads a record of a later team', () => {
  const units = [{ contactId: 'd', teamId: null, students: 10 }, { contactId: 'd', teamId: 't2', students: 30 }]
  const m = initialModel([{ id: 'd', name: 'דנה', units }], [rec({ team_id: 't2', answers: { atmosphere: 4 } })])
  assert.deepEqual(m.teachers.d.forms.all.answers, { atmosphere: 4 })
})

test('a combined record of teams without ids still weights each team', () => {
  const noIds = { ...dana, custom_fields: { teams: [{ students: 10 }, { students: 30 }] } }
  const other = { id: 'r', name: 'רון', school: SCHOOL, custom_fields: { teams: [{ id: 'r1', students: 40 }] } }
  const visits = [rec({ answers: { atmosphere: 10 } }), rec({ contact_id: 'r', answers: { atmosphere: 0 } })]
  const s = schoolScores({ school: SCHOOL, teachers: [noIds, other], visits, teamRows: [], schedule, date })
  assert.equal(s.atmosphere.value, 5)
})

test('separate forms -> one team left -> second team added again', () => {
  const day = ['t1', 't2'].map((team_id, i) => ({ ...rec({ team_id, visit_date: date, answers: { atmosphere: i + 1 } }), id: team_id }))
  const single = [{ ...list[0], units: [list[0].units[1]] }]
  const one = saveDay(day, initialModel(single, day), single, [])
  assert.deepEqual(one.rows.map(r => [r.team_id, r.answers.atmosphere]), [[null, 2]])
  assert.deepEqual(one.stale, ['t2']) // t1 was deleted, so its row stays as history
  assert.deepEqual(one.day.map(r => r.id), ['t1', 'd/null'])

  const back = [list[0]]
  const model = initialModel(back, one.day)
  assert.equal(model.teachers.d.differ, false)
  assert.equal(model.teachers.d.forms.all.answers.atmosphere, 2)
  model.teachers.d = setDiffer(model.teachers.d, back[0].units, true)
  const two = saveDay(one.day, model, back, [])
  assert.deepEqual(two.rows.map(r => [r.team_id, r.answers.atmosphere]), [['t1', 2], ['t2', 2]])
  assert.deepEqual(two.stale, ['d/null'])
})

test('opening ticks on a deleted team stay in its history row', () => {
  const day = [
    { ...rec({ team_id: 't1', visit_date: date, answers: { atmosphere: 1 }, opening: { open_install: true } }), id: 't1' },
    { ...rec({ team_id: 't2', visit_date: date, answers: { atmosphere: 2 } }), id: 't2' },
  ]
  const single = [{ ...list[0], units: [list[0].units[1]] }]
  const saved = saveDay(day, initialModel(single, day), single, [])
  assert.deepEqual(saved.rows.map(r => r.opening), [{}])
  assert.deepEqual(saved.day.find(r => r.id === 't1').opening, { open_install: true })
})

const T1 = '2026-11-29T10:00:00.123+00:00'
const T2 = '2026-11-29T11:00:00.456+00:00'
const saved = (id, updated_at, extra = {}) => ({ id, updated_at, contact_id: 'd', team_id: null, ...extra })

test('baseline keeps only the id and the server timestamp of each row', () => {
  assert.deepEqual(baselineOf([saved('a', T1, { answers: {} })]), [{ id: 'a', updated_at: T1 }])
})

test('an unchanged day is not changed, in any row order', () => {
  const base = baselineOf([saved('a', T1), saved('b', T2)])
  assert.equal(dayChanged(base, [saved('b', T2), saved('a', T1)]), false)
  assert.equal(dayChanged([], []), false)
})

test('the day changed when a row was added, updated, removed or replaced', () => {
  const base = baselineOf([saved('a', T1)])
  assert.equal(dayChanged(base, [saved('a', T1), saved('b', T1)]), true)
  assert.equal(dayChanged(base, [saved('a', T2)]), true)
  assert.equal(dayChanged(base, []), true)
  assert.equal(dayChanged(base, [saved('b', T1)]), true)
  assert.equal(dayChanged([], [saved('a', T1)]), true)
})

test('only stale rows the form was loaded with are deleted', () => {
  const day = [saved('old', T1), saved('kept', T1, { team_id: 't1' }), saved('foreign', T2, { team_id: 't2' })]
  const base = baselineOf(day.slice(0, 2))
  assert.deepEqual(idsToDelete(day, ['kept'], list, base), ['old'])
})

test('the day after a save: written rows, plus untouched rows that were not deleted', () => {
  const before = [saved('a', T1), saved('b', T1), saved('history', T1)]
  const after = dayAfterSave(before, [saved('a', T2), saved('new', T2)], ['b'])
  assert.deepEqual(baselineOf(after), [{ id: 'a', updated_at: T2 }, { id: 'new', updated_at: T2 }, { id: 'history', updated_at: T1 }])
})

test('team ids: a row keeps its own id', () => {
  assert.deepEqual(assignTeamIds([{ id: 'x', index: 0 }, { id: 'y', index: 1 }], [{ id: 'p' }, { id: 'q' }]), ['x', 'y'])
})

test('team ids: a row without an id takes the current id at its original position, also after a deletion above it', () => {
  assert.deepEqual(assignTeamIds([{ index: 1 }], [{ id: 'p' }, { id: 'q' }]), ['q'])
})

test('team ids: new, repeated and already taken ids get a fresh one', () => {
  const ids = assignTeamIds([{ index: 0 }, { id: 'p', index: 1 }, { id: 'p', index: 2 }, {}], [{ id: 'p' }, { id: 'q' }])
  assert.equal(ids[1], 'p')
  assert.equal(new Set(ids).size, 4)
  assert.ok(ids.every(Boolean))
  assert.ok(![ids[0], ids[2], ids[3]].includes('p'))
})

const mine = { mentor_name: 'אבנר' }
const person = (id, name, custom_fields = {}, extra = {}) => ({ id, name, school: SCHOOL, role: 'מורה', custom_fields, ...extra })
const teacher = person('m', 'מאיה', mine)
const second = person('b', 'בר', mine)
const principal = person('p', 'פנינה', mine, { role: 'מנהלת' })
const other = person('o', 'עומר')
const admin = person('x', 'מנהל המערכת', { ...mine, is_admin_row: true })
const elsewhere = person('e', 'אלה', mine, { school: 'ב' })
const everyone = [teacher, principal, other, admin, elsewhere, second]
const ids = list => list.map(c => c.id)

test('the form covers my teachers of the school, sorted by name', () => {
  const { included, matching } = visitContacts(everyone, SCHOOL, [])
  assert.deepEqual(ids(included), ['b', 'm'])
  assert.deepEqual(ids(matching), ['b', 'm'])
})

test('a school with none of my teachers falls back to every contact except the admin row', () => {
  const { included, matching } = visitContacts([principal, other, admin, elsewhere], SCHOOL, [])
  assert.deepEqual(ids(included), ['o', 'p'])
  assert.deepEqual(ids(matching), ['o', 'p'])
})

test('a contact with a record on the date is kept, and does not take part in LMS matching', () => {
  const day = [{ contact_id: 'p' }, { contact_id: 'e' }, { contact_id: null }]
  const { included, matching } = visitContacts(everyone, SCHOOL, day)
  assert.deepEqual(ids(included).sort(), ['b', 'e', 'm', 'p'])
  assert.deepEqual(ids(matching), ['b', 'm'])
})

test('rows of contacts the form does not cover are never deleted', () => {
  const covered = [{ id: 'm', units: teacherUnits(teacher, SCHOOL) }]
  const day = [{ id: '1', contact_id: 'p', team_id: null }, { id: '2', contact_id: 'o', team_id: 't9' }, { id: '3', contact_id: 'm', team_id: null }]
  assert.deepEqual(staleRecordIds(day, [], covered), ['3'])
})

test('a stored draft is usable only for the same teachers and teams', () => {
  const draft = { signature: teamsSignature(list), baseline: [], model: {} }
  assert.equal(draftStatus(null, list), 'none')
  assert.equal(draftStatus(draft, list), 'usable')
  assert.equal(draftStatus(draft, [...list].reverse()), 'usable')
  assert.equal(draftStatus(draft, list.slice(1)), 'ignored')
  assert.equal(draftStatus(draft, [{ ...list[0], units: list[0].units.slice(1) }, list[1]]), 'ignored')
  assert.equal(draftStatus({ ...draft, baseline: undefined }, list), 'ignored')
})
