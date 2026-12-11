// Supabase reads and writes for the visit questionnaire and the school scores.
import { supabase } from './supabase.js'
import { resolveSchedule } from './programSchedule.js'
import { teamsOf, teamsInSchool, assignTeamIds } from './teams.js'
import { dayChanged, idsToDelete, dayAfterSave } from './visitForm.js'

const PAGE = 1000
const isMissing = error => ['42P01', '42703', 'PGRST204', 'PGRST205'].includes(error?.code)
const MIGRATION_HINT = 'הטבלה school_visits עדיין לא קיימת — הרץ את בלוק ה-SQL האחרון מ-supabase-setup.sql'
const GRANT_HINT = 'אין הרשאה לטבלה school_visits — הרץ ב-SQL Editor את שורות ה-GRANT של school_visits מ-supabase-setup.sql ' +
  '(אם כבר הרצת, בדוק שהתחברת עם החשבון של בעל המערכת)'
const SCHEDULE_HINT = 'העמודה program_schedule עדיין לא קיימת — הרץ את בלוק ה-SQL האחרון מ-supabase-setup.sql'
const DAY_CHANGED = 'היום הזה נשמר ממקום אחר מאז שהטופס נטען, ולכן לא נשמר כלום. צריך לטעון את הדף מחדש.'

/** A school_visits error, with a clear message for the setup problems. */
function explain(error) {
  if (isMissing(error)) return new Error(MIGRATION_HINT, { cause: error })
  if (error.code === '42501') return new Error(GRANT_HINT, { cause: error })
  return error
}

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
    throw explain(error)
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
  const { data, error } = await supabase.from('settings').update({ program_schedule: overrides }).eq('id', 'global').select('id')
  if (error) throw isMissing(error) ? new Error(SCHEDULE_HINT, { cause: error }) : error
  // An update that matched no row (e.g. blocked by the row policy) is not an error by itself.
  if (!data.length) throw new Error('התאריכים לא נשמרו — שורת ההגדרות לא עודכנה')
}

// A table that was never imported into is "no data", not an error.
async function optional(promise) {
  try { return await promise } catch (error) { if (isMissing(error)) return []; throw error }
}

export const loadSchoolRows = () => optional(fetchAll(() => supabase.from('school_challenge_progress').select('*')
  .order('as_of', { ascending: false }).order('school').order('role').order('challenge').order('unit')))

/** LMS rows per team; all schools, or only `school`. */
export const loadTeamRows = school => optional(fetchAll(() => {
  const query = supabase.from('school_team_progress').select('*')
    .order('as_of', { ascending: false }).order('school').order('team').order('role').order('challenge').order('unit')
  return school ? query.eq('school', school) : query
}))

/** The LMS's usage figures per team (logins, completion, submissions, videos); all schools, or only `school`. */
export const loadTeamMetrics = school => optional(fetchAll(() => {
  const query = supabase.from('school_team_metrics').select('*')
    .order('as_of', { ascending: false }).order('school').order('team').order('challenge')
  return school ? query.eq('school', school) : query
}))

/** Everything schoolScores() needs except the teachers. */
export async function loadScoreData() {
  const [visits, teamRows, teamMetrics, overrides] = await Promise.all(
    [loadVisits(), loadTeamRows(), loadTeamMetrics(), loadScheduleOverrides()])
  return { visits, teamRows, teamMetrics, schedule: resolveSchedule(overrides) }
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
  const current = teamsOf(data)
  if (!hasBadIds(current)) return data.custom_fields
  const ids = assignTeamIds(current)
  const teams = current.map((team, i) => ({ ...team, id: ids[i] }))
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
 * Saves one visit day and returns the day's rows as the server has them.
 * `baseline` = baselineOf() the rows the form was built on. If the day was saved elsewhere since, nothing is
 * written and the error has code 'DAY_CHANGED'. (The check and the write are not one transaction.)
 * Upserts first and only then removes the day's rows that are no longer part of it (e.g. after switching between
 * one questionnaire and one per team), so a failure never loses answers. If only the removal fails, `error.day`
 * has the day's rows, for a new baseline.
 * `teachers` = the teachers the form covered, with their units; rows of deleted teams are kept (staleRecordIds).
 */
export async function saveVisit({ school, date, rows, teachers, baseline }) {
  const before = await supabase.from('school_visits').select('*').eq('school', school).eq('visit_date', date)
  if (before.error) throw explain(before.error)
  if (dayChanged(baseline, before.data)) throw Object.assign(new Error(DAY_CHANGED), { code: 'DAY_CHANGED' })

  let written = []
  if (rows.length) {
    const now = new Date().toISOString()
    const { data, error } = await supabase.from('school_visits')
      .upsert(rows.map(r => ({ ...r, updated_at: now })), { onConflict: 'school,contact_id,team_id,visit_date' })
      .select('*')
    if (error) throw explain(error)
    written = data
  }
  const stale = idsToDelete(before.data, written.map(r => r.id), teachers, baseline)
  if (stale.length) {
    const removed = await supabase.from('school_visits').delete().in('id', stale)
    if (removed.error) throw Object.assign(explain(removed.error), { day: dayAfterSave(before.data, written, []) })
  }
  // Built from what this save saw and wrote, not read again: a save made elsewhere meanwhile must still count
  // as a change next time.
  return dayAfterSave(before.data, written, stale)
}
