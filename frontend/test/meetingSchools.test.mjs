import test from 'node:test'
import assert from 'node:assert/strict'
import { groupMeetingsByGroupId } from '../src/lib/meetings.js'

const two = { id: 'a', name: 'A', school: 'X', custom_fields: { teaches_other_school: true, teams: [{ school: 'Y' }] } }
const onlyY = { id: 'b', name: 'B', school: 'Y' }
const onlyZ = { id: 'c', name: 'C', school: 'Z' }
const byId = { a: two, b: onlyY, c: onlyZ }
const schoolsOf = (ids, metadata = {}) => groupMeetingsByGroupId(
  ids.map(id => ({ id: `r${id}`, contact_id: id, created_at: '2026-01-01', metadata: { meeting_group_id: 'g', ...metadata } })),
  byId,
)[0].schools

test('the one school all attendees share wins over a primary school', () => {
  assert.deepEqual(schoolsOf(['a', 'b']), ['Y'])
})
test('a two-school teacher alone stays on the primary school', () => {
  assert.deepEqual(schoolsOf(['a']), ['X'])
})
test('no shared school: every primary school', () => {
  assert.deepEqual(schoolsOf(['b', 'c']), ['Y', 'Z'])
})
test('a school picked by hand wins', () => {
  assert.deepEqual(schoolsOf(['a', 'b'], { school: 'X' }), ['X'])
})
