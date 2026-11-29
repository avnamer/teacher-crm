import test from 'node:test'
import assert from 'node:assert/strict'
import {
  studyDaysBetween, resolveSchedule, currentChallenge, dueStageChallenge, unitDueDates, shownChallenges, addDays,
  applyScheduleEdits,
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

test('schedule edits change only what was edited, and null returns a date to its default', () => {
  const stored = { 1: { stages: { brief: '2026-11-01', model: '2026-12-01' } }, 2: { units: { 3: '2027-01-10' } } }
  const copy = structuredClone(stored)
  assert.deepEqual(applyScheduleEdits(stored, {}), stored)
  assert.deepEqual(
    applyScheduleEdits(stored, { 1: { stages: { brief: null, print: '2026-12-22' } }, 3: { units: { 1: '2027-02-20' } } }),
    { 1: { stages: { model: '2026-12-01', print: '2026-12-22' } }, 2: { units: { 3: '2027-01-10' } }, 3: { units: { 1: '2027-02-20' } } },
  )
  assert.deepEqual(applyScheduleEdits(stored, { 2: { units: { 3: null } }, 4: { stages: { brief: null } } }), { 1: stored[1] })
  assert.deepEqual(stored, copy)
})

test('a plausible date is a full date inside the program years', async () => {
  const { isPlausibleDate } = await import('../src/lib/programSchedule.js')
  for (const date of ['2026-01-01', '2027-06-15', '2028-12-31']) assert.equal(isPlausibleDate(date), true, date)
  for (const date of ['', '0002-11-29', '0202-11-29', '2025-12-31', '2029-01-01', '20267-01-01', '2026-1-1', undefined]) {
    assert.equal(isPlausibleDate(date), false, String(date))
  }
})
