/**
 * Moves one contact's WhatsApp sync cursor forward.
 *
 * custom_fields also holds the teacher's teams, mentor name and sync settings, and an
 * update replaces the whole column — so it is written back only after it was really read.
 * A failure throws and leaves the contact as it was.
 */
export async function saveCursor(db, { contactId, source, groupId, timestamp }) {
  const { data, error } = await db.from('contacts').select('custom_fields').eq('id', contactId).single()
  if (error) throw error

  const fields = { ...(data.custom_fields || {}) }
  if (source === 'dm') {
    fields.whatsappLastMessageAt = timestamp
  } else {
    fields.whatsappLastGroupMessageAt = { ...(fields.whatsappLastGroupMessageAt || {}), [groupId]: timestamp }
  }

  const saved = await db.from('contacts').update({ custom_fields: fields }).eq('id', contactId)
  if (saved.error) throw saved.error
}
