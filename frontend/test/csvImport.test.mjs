import { test } from 'node:test'
import assert from 'node:assert/strict'
import { saveImportedContact } from '../src/lib/csvImport.js'

function fakeDb({ existing = null, readError = null } = {}) {
  const writes = []
  return {
    writes,
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: readError ? null : existing, error: readError }) }) }),
      update: row => ({ eq: async (_col, id) => { writes.push({ op: 'update', id, row }); return { error: null } } }),
      insert: async row => { writes.push({ op: 'insert', row }); return { error: null } },
    }),
  }
}
const existing = { id: 'c1', custom_fields: { teams: [{ id: 't1' }], mentor_name: 'אבנר', whatsappLastMessageAt: 'T1' } }

test('re-importing an existing contact keeps their saved fields and adds the imported ones', async () => {
  const db = fakeDb({ existing })
  await saveImportedContact(db, { name: 'סימה', phone: '0500000000', custom_fields: { city: 'חיפה' } })
  assert.deepEqual(db.writes, [{ op: 'update', id: 'c1', row: {
    name: 'סימה', phone: '0500000000', custom_fields: { ...existing.custom_fields, city: 'חיפה' },
  } }])
})

test('re-importing without a gender column does not change the saved gender', async () => {
  const db = fakeDb({ existing })
  await saveImportedContact(db, { name: 'סימה', phone: '0500000000', custom_fields: {} })
  assert.equal('gender' in db.writes[0].row, false)
})

test('a new contact is inserted, with the default gender', async () => {
  const db = fakeDb()
  await saveImportedContact(db, { name: 'חדשה', phone: '0500000001', custom_fields: {} })
  assert.deepEqual(db.writes, [{ op: 'insert', row: { name: 'חדשה', phone: '0500000001', gender: 'male', custom_fields: {} } }])
})

test('a failed lookup writes nothing', async () => {
  const db = fakeDb({ readError: new Error('fetch failed') })
  await assert.rejects(saveImportedContact(db, { name: 'א', phone: '1', custom_fields: {} }), /fetch failed/)
  assert.deepEqual(db.writes, [])
})
