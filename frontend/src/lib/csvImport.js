/**
 * Saves one CSV row. Contacts are matched by phone.
 *
 * An existing contact keeps everything the file doesn't mention: custom_fields (teams,
 * mentor name, WhatsApp sync settings…) is merged into the saved one, never replaced,
 * and the default gender applies only to new contacts. Nothing is written if the
 * lookup fails.
 */
export async function saveImportedContact(db, contact) {
  const { data: existing, error } = await db
    .from('contacts').select('id, custom_fields').eq('phone', contact.phone).maybeSingle()
  if (error) throw error

  const result = existing
    ? await db.from('contacts')
      .update({ ...contact, custom_fields: { ...(existing.custom_fields || {}), ...contact.custom_fields } })
      .eq('id', existing.id)
    : await db.from('contacts').insert({ gender: 'male', ...contact })
  if (result.error) throw result.error
}
