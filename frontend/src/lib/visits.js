// Supabase reads and writes for the visit questionnaire and the school scores.
import { supabase } from './supabase.js'
import { resolveSchedule } from './programSchedule.js'
import { teamsOf, teamsInSchool, newTeamId } from './teams.js'
import { staleRecordIds } from './visitForm.js'

const PAGE = 1000
const isMissing = error => ['42P01', '42703', 'PGRST204', 'PGRST205'].includes(error?.code)
const MIGRATION_HINT = 'הטבלה school_visits עדיין לא קיימת — הרץ את בלוק ה-SQL האחרון מ-supabase-setup.sql'

/** Reads a whole table in pages. `build` returns a fresh ordered query. */
async function fetchAll(build) {
  const all = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await build().range(from, from + PAGE - 1)
    if (error) throw error
    all.push(...data)
    if (data.length < PAGE) return all
  }
}

export async function loadVisits(school) {
  try {
    return await fetchAll(() => {
      const query = supabase.from('school_visits').select('*').order('visit_date', { ascending: false }).order('id')
      return school ? query.eq('school', school) : query
    })
  } catch (error) {
    if (isMissing(error)) throw new Error(MIGRATION_HINT, { cause: error })
    throw error
  }
}

export async function loadScheduleOverrides() {
  const { data, error } = await supabase.from('settings').select('program_schedule').eq('id', 'global').single()
  if (error) {
    if (isMissing(error)) return {}
    throw error
  }
  return data?.program_schedule || {}
}

export async function saveScheduleOverrides(overrides) {
  const { error } = await supabase.from('settings').update({ program_schedule: overrides }).eq('id', 'global')
  if (error) throw error
}

// A table that was never imported into is "no data", not an error.
async function optional(promise) {
  try { return await promise } catch (error) { if (isMissing(error)) return []; throw error }
}

export const loadSchoolRows = () => optional(fetchAll(() => supabase.from('school_challenge_progress').select('*')
  .order('as_of', { ascending: false }).order('school').order('role').order('challenge').order('unit')))

export const loadTeamRows = () => optional(fetchAll(() => supabase.from('school_team_progress').select('*')
  .order('as_of', { ascending: false }).order('school').order('team').order('role').order('challenge').order('unit')))

/** Everything schoolScores() needs except the teachers. */
export async function loadScoreData() {
  const [visits, teamRows, overrides] = await Promise.all([loadVisits(), loadTeamRows(), loadScheduleOverrides()])
  return { visits, teamRows, schedule: resolveSchedule(overrides) }
}

const hasBadIds = teams => teams.some(t => !t.id) || new Set(teams.map(t => t.id)).size < teams.length

// One repair per contact at a time: two overlapping repairs would each invent ids, and a form could keep
// the ids that were overwritten, so its answers would belong to no team.
const repairs = new Map()

/** Returns the contact's up-to-date custom_fields, with a unique id on every team. */
async function repairTeamIds(contactId) {
  // Fresh read: the WhatsApp sync writes into the same custom_fields.
  const { data, error } = await supabase.from('contacts').select('custom_fields').eq('id', contactId).single()
  if (error) throw error
  const used = new Set()
  let changed = false
  const teams = teamsOf(data).map(team => {
    const keep = team.id && !used.has(team.id)
    const id = keep ? team.id : newTeamId()
    used.add(id)
    if (!keep) changed = true
    return keep ? team : { ...team, id }
  })
  if (!changed) return data.custom_fields
  const custom_fields = { ...(data.custom_fields || {}), teams }
  const saved = await supabase.from('contacts').update({ custom_fields }).eq('id', contactId)
  if (saved.error) throw saved.error
  return custom_fields
}

/** Gives unique ids to a multi-team teacher's teams (missing or repeated ids). Returns the up-to-date contact. */
export async function ensureTeamIds(contact, school) {
  const inSchool = teamsInSchool(contact, school)
  if (inSchool.length < 2 || !hasBadIds(inSchool)) return contact
  let repair = repairs.get(contact.id)
  if (!repair) {
    repair = repairTeamIds(contact.id).finally(() => repairs.delete(contact.id))
    repairs.set(contact.id, repair)
  }
  return { ...contact, custom_fields: await repair }
}

/**
 * Saves one visit day. Upserts first and only then removes the day's rows that are no longer part of it
 * (e.g. after switching between one questionnaire and one per team), so a failure never loses answers.
 * `teachers` = the teachers the form covered, with their units; rows of deleted teams are kept (staleRecordIds).
 */
export async function saveVisit({ school, date, rows, teachers }) {
  let savedIds = []
  if (rows.length) {
    const now = new Date().toISOString()
    const { data, error } = await supabase.from('school_visits')
      .upsert(rows.map(r => ({ ...r, updated_at: now })), { onConflict: 'school,contact_id,team_id,visit_date' })
      .select('id')
    if (error) throw isMissing(error) ? new Error(MIGRATION_HINT) : error
    savedIds = data.map(r => r.id)
  }
  const { data: day, error } = await supabase.from('school_visits').select('id, contact_id, team_id')
    .eq('school', school).eq('visit_date', date)
  if (error) throw error
  const stale = staleRecordIds(day, savedIds, teachers)
  if (stale.length) {
    const removed = await supabase.from('school_visits').delete().in('id', stale)
    if (removed.error) throw removed.error
  }
}
