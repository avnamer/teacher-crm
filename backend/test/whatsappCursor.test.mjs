import { test } from 'node:test'
import assert from 'node:assert/strict'
import { saveCursor } from '../src/services/whatsappCursor.js'

// A stand-in for the Supabase client: one contact row, with optional read / write failures.
function fakeDb({ fields, readError = null, writeError = null }) {
  const writes = []
  return {
    writes,
    from: () => ({
      select: () => ({ eq: () => ({ single: async () => (readError ? { data: null, error: readError } : { data: { custom_fields: fields }, error: null }) }) }),
      update: patch => ({ eq: async () => { writes.push(patch); return { error: writeError } } }),
    }),
  }
}
const saved = { teams: [{ id: 't1', class_name: 'ז1' }], mentor_name: 'אבנר', whatsappSync: true }

test('a failed read writes nothing, so the teacher fields are not replaced', async () => {
  const db = fakeDb({ fields: saved, readError: new Error('fetch failed') })
  await assert.rejects(saveCursor(db, { contactId: 'c1', source: 'dm', timestamp: 'T1' }), /fetch failed/)
  assert.deepEqual(db.writes, [])
})

test('the DM cursor is added next to the existing fields', async () => {
  const db = fakeDb({ fields: saved })
  await saveCursor(db, { contactId: 'c1', source: 'dm', timestamp: 'T1' })
  assert.deepEqual(db.writes, [{ custom_fields: { ...saved, whatsappLastMessageAt: 'T1' } }])
})

test('a group cursor keeps the other groups', async () => {
  const db = fakeDb({ fields: { ...saved, whatsappLastGroupMessageAt: { a: 'T0' } } })
  await saveCursor(db, { contactId: 'c1', source: 'group', groupId: 'b', timestamp: 'T1' })
  assert.deepEqual(db.writes[0].custom_fields.whatsappLastGroupMessageAt, { a: 'T0', b: 'T1' })
  assert.deepEqual(db.writes[0].custom_fields.teams, saved.teams)
})

test('a failed write is reported', async () => {
  const db = fakeDb({ fields: saved, writeError: new Error('denied') })
  await assert.rejects(saveCursor(db, { contactId: 'c1', source: 'dm', timestamp: 'T1' }), /denied/)
})
