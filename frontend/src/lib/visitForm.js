// State of the visit questionnaire, and how it becomes school_visits records. Pure.
// model = { teachers: { [contactId]: { differ: null|bool, forms: { [formKey]: form }, opening } }, equipment }
// formKey is 'all' (one questionnaire for all the teacher's teams) or a team id.
// differ === null: a multi-team teacher who was not yet asked whether the teams differ.
// teachers argument = [{ id, name, units: teacherUnits(...) }]
import { STAGES, dueStageChallenge } from './programSchedule.js'
import { SCALE_QUESTIONS, EQUIPMENT_QUESTIONS } from './visitQuestions.js'
import { appliesTo, newestFirst } from './schoolScores.js'
import { isMyTeacher, isAdminRow } from './teachers.js'
import { teacherSchools } from './teams.js'

export const ALL = 'all'
export const emptyForm = () => ({ answers: {}, stages: {}, note: '' })
/** Separate forms are possible only when every team can be told apart: 2+ units with unique, non-empty ids. */
export const isMulti = units =>
  units.length > 1 && units.every(u => u.teamId !== null) && new Set(units.map(u => u.teamId)).size === units.length

export const formUnits = (units, formKey) => (formKey === ALL ? units : units.filter(u => u.teamId === formKey))
const teamIdsOf = (units, formKey) => formUnits(units, formKey).map(u => u.teamId)
const hasTeam = (teacher, teamId) => teamId === null || teacher.units.some(u => u.teamId === teamId)

const hasContent = form =>
  Object.keys(form.answers).length > 0 || Object.values(form.stages).some(s => Object.keys(s).length > 0) || form.note.trim() !== ''

const copy = value => JSON.parse(JSON.stringify(value))

/**
 * A saved record as a form. 'done' stages already closed earlier are left out (they show as carried), unless that
 * would leave the form empty: an empty form is not saved, so the next save would delete the record.
 */
function formFrom(record, closed) {
  const stages = {}
  for (const [challenge, own] of Object.entries(record.stages || {})) {
    const kept = Object.entries(own).filter(([key, value]) => !(value === 'done' && closed[challenge]?.[key]))
    if (kept.length) stages[challenge] = Object.fromEntries(kept)
  }
  const form = { answers: { ...record.answers }, stages, note: record.note || '' }
  return hasContent(form) ? form : { ...form, stages: copy(record.stages || {}) }
}

function teacherState(teacher, dayRecords, prior) {
  // Records of teams that no longer exist are history; the form ignores them.
  const mine = dayRecords.filter(r => r.contact_id === teacher.id && hasTeam(teacher, r.team_id))
  const load = (record, formKey) => formFrom(record, closedStages(prior, teacher.id, teamIdsOf(teacher.units, formKey)))
  const multi = isMulti(teacher.units)
  if (!mine.length) return { differ: multi ? null : false, forms: multi ? {} : { [ALL]: emptyForm() }, opening: {} }
  const opening = Object.assign({}, ...mine.map(r => r.opening || {}))
  const combined = mine.find(r => r.team_id === null)
  if (combined || !multi) {
    // Without separate forms, a team record can only be loaded into the combined one: first team in unit order.
    const record = combined || teacher.units.map(u => mine.find(r => r.team_id === u.teamId)).find(Boolean)
    return { differ: false, forms: { [ALL]: load(record, ALL) }, opening }
  }
  const forms = Object.fromEntries(teacher.units.map(u => {
    const record = mine.find(r => r.team_id === u.teamId)
    return [u.teamId, record ? load(record, u.teamId) : emptyForm()]
  }))
  return { differ: true, forms, opening }
}

/**
 * `dayRecords` = records already saved for this school on the visit date (empty for a new visit);
 * `prior` = the school's records from before that date.
 */
export function initialModel(teachers, dayRecords, prior = []) {
  return {
    teachers: Object.fromEntries(teachers.map(t => [t.id, teacherState(t, dayRecords, prior)])),
    equipment: { ...(dayRecords.find(r => r.contact_id === null)?.answers || {}) },
  }
}

/** Answers "are the teams materially different?". true -> false keeps only the first filled team form. */
export function setDiffer(state, units, differ) {
  if (state.differ === differ || (differ && !isMulti(units))) return state
  if (differ) {
    const base = state.forms[ALL] || emptyForm()
    return { ...state, differ, forms: Object.fromEntries(units.map(u => [u.teamId, copy(base)])) }
  }
  const filled = units.map(u => state.forms[u.teamId]).find(f => f && hasContent(f))
  const base = filled || state.forms[units[0].teamId] || state.forms[ALL] || emptyForm()
  return { ...state, differ, forms: { [ALL]: copy(base) } }
}

/** { challenge: { stageKey: true } } for stages whose latest known status is done in all the given teams. */
export function closedStages(prior, contactId, teamIds) {
  const maps = teamIds.map(teamId => {
    const status = {}
    for (const record of newestFirst(prior.filter(r => appliesTo(r, contactId, teamId))).reverse()) {
      for (const [challenge, stages] of Object.entries(record.stages || {})) {
        for (const [key, value] of Object.entries(stages)) status[`${challenge}|${key}`] = value
      }
    }
    return status
  })
  const closed = {}
  for (const id of Object.keys(maps[0] || {})) {
    if (!maps.every(m => m[id] === 'done')) continue
    const [challenge, key] = id.split('|')
    ;(closed[challenge] ??= {})[key] = true
  }
  return closed
}

/** The last answer of each unit, collapsed to one entry when every unit answered the same. */
export function previousAnswers(prior, units, get) {
  const found = []
  for (const unit of units) {
    const record = newestFirst(prior.filter(r => appliesTo(r, unit.contactId, unit.teamId))).find(r => get(r) !== undefined)
    if (record) found.push({ label: unit.label, value: get(record) })
  }
  if (found.length && found.length === units.length && found.every(f => f.value === found[0].value)) return [{ label: '', value: found[0].value }]
  return found
}

export function isTouched(state, units) {
  return (isMulti(units) && state.differ !== null) ||
    Object.values(state.forms).some(hasContent) || Object.values(state.opening).some(Boolean)
}

/** { answered, total, missing: [{ id, label }] }; `id` is also the DOM id of the question. */
export function completeness({ model, teachers, prior, schedule, date }) {
  const touched = teachers.filter(t => isTouched(model.teachers[t.id], t.units))
  const counted = touched.length ? touched : teachers
  const due = dueStageChallenge(schedule, date)
  let total = 0
  const missing = []
  const check = (ok, id, label) => { total++; if (!ok) missing.push({ id, label }) }

  for (const t of counted) {
    const state = model.teachers[t.id]
    if (isMulti(t.units)) check(state.differ !== null, `q-${t.id}-differ`, `${t.name}: יש הבדלים בין הנבחרות?`)
    for (const [formKey, form] of Object.entries(state.forms)) {
      const who = formKey === ALL ? t.name : `${t.name} · ${formUnits(t.units, formKey)[0]?.label}`
      if (due) {
        const closed = closedStages(prior, t.id, teamIdsOf(t.units, formKey))
        for (const stage of STAGES) {
          if (due.stages[stage.key] >= date || closed[due.number]?.[stage.key]) continue
          check(Boolean(form.stages[due.number]?.[stage.key]), `q-${t.id}-${formKey}-${due.number}-${stage.key}`, `${who}: ${stage.label}`)
        }
      }
      for (const q of SCALE_QUESTIONS) {
        check(Number.isFinite(form.answers[q.key]), `q-${t.id}-${formKey}-${q.key}`, `${who}: ${q.text}`)
      }
    }
  }
  for (const q of EQUIPMENT_QUESTIONS) check(Boolean(model.equipment[q.key]), `q-${q.key}`, q.text)
  return { answered: total - missing.length, total, missing }
}

function mergeStages(closed, own) {
  const out = {}
  for (const [challenge, keys] of Object.entries(closed)) {
    out[challenge] = Object.fromEntries(Object.keys(keys).map(k => [k, 'done']))
  }
  for (const [challenge, stages] of Object.entries(own)) {
    if (Object.keys(stages).length) out[challenge] = { ...(out[challenge] || {}), ...stages }
  }
  return out
}

/** Rows to save for this day. `prior` = the school's records from before `date`. */
export function toRecords({ model, teachers, prior, school, date }) {
  const rows = []
  for (const t of teachers) {
    const state = model.teachers[t.id]
    if (state.differ === null) continue
    // Only forms with content are saved; opening ticks alone go on the first form's row so they are not lost.
    const forms = Object.entries(state.forms)
    const filled = forms.filter(([, form]) => hasContent(form))
    const opened = Object.values(state.opening).some(Boolean)
    const written = filled.length ? filled : opened ? forms.slice(0, 1) : []
    written.forEach(([formKey, form], i) => {
      rows.push({
        school, contact_id: t.id, team_id: formKey === ALL ? null : formKey, visit_date: date,
        answers: form.answers,
        stages: mergeStages(closedStages(prior, t.id, teamIdsOf(t.units, formKey)), form.stages),
        opening: i === 0 ? state.opening : {},
        note: form.note.trim() || null,
      })
    })
  }
  if (Object.keys(model.equipment).length) {
    rows.push({ school, contact_id: null, team_id: null, visit_date: date, answers: model.equipment, stages: {}, opening: {}, note: null })
  }
  return rows
}

/**
 * Ids of the day's rows to delete after a save: those the save did not write, among the school-level row and the
 * rows of the covered teachers' current teams. Rows of deleted teams (and of other teachers) stay as history.
 * `dayRows` = [{ id, contact_id, team_id }]; `teachers` = the teachers the form covered, with their units.
 */
export function staleRecordIds(dayRows, savedIds, teachers) {
  return dayRows.filter(r => {
    if (savedIds.includes(r.id)) return false
    if (r.contact_id === null) return true
    const teacher = teachers.find(t => t.id === r.contact_id)
    return Boolean(teacher) && hasTeam(teacher, r.team_id)
  }).map(r => r.id)
}

// Stale-form protection. A baseline is what the form knows about the saved day: [{ id, updated_at }].
// Both values must come from the server, whose timestamp format differs from a client-made string.

export const baselineOf = rows => rows.map(({ id, updated_at }) => ({ id, updated_at }))

/** True when the day was saved elsewhere since the baseline: a row was added, updated or removed. */
export function dayChanged(baseline, currentRows) {
  const known = new Map(baseline.map(r => [r.id, r.updated_at]))
  return currentRows.length !== known.size || currentRows.some(r => !known.has(r.id) || known.get(r.id) !== r.updated_at)
}

/** staleRecordIds, limited to rows the form was loaded with. */
export function idsToDelete(dayRows, savedIds, teachers, baseline) {
  const known = new Set(baseline.map(r => r.id))
  return staleRecordIds(dayRows, savedIds, teachers).filter(id => known.has(id))
}

/** The day's rows after a save: the written ones, plus the rows from before that were not written or deleted. */
export function dayAfterSave(before, written, deletedIds) {
  const gone = new Set([...written.map(r => r.id), ...deletedIds])
  return [...written, ...before.filter(r => !gone.has(r.id))]
}

/**
 * Who the questionnaire covers. `matching` = the same teachers the score card and the comparison use (my teachers
 * of the school, or every contact of the school when none is mine); the LMS teams are matched against them.
 * `included` = those, plus anyone who already has a record on the visit date, so it can be seen and edited.
 */
export function visitContacts(contacts, school, dayRecords) {
  const people = contacts.filter(c => !isAdminRow(c)).sort((a, b) => (a.name || '').localeCompare(b.name || '', 'he'))
  const linked = people.filter(c => teacherSchools(c).includes(school))
  const mine = linked.filter(isMyTeacher)
  const matching = mine.length ? mine : linked
  const recorded = new Set(dayRecords.map(r => r.contact_id))
  return { included: people.filter(c => matching.includes(c) || recorded.has(c.id)), matching }
}

/** The teachers and teams a form was made for: the shape of its forms depends on them. */
export const teamsSignature = teachers =>
  JSON.stringify(teachers.map(t => [t.id, t.units.map(u => u.teamId).sort()]).sort())

/** 'none' = nothing stored; 'usable' = can be restored; 'ignored' = made for other teachers or teams. */
export function draftStatus(draft, teachers) {
  if (!draft) return 'none'
  return draft.signature === teamsSignature(teachers) && Array.isArray(draft.baseline) ? 'usable' : 'ignored'
}
