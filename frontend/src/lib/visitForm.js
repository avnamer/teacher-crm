// State of the visit questionnaire, and how it becomes school_visits records. Pure.
// model = { teachers: { [contactId]: { differ: null|bool, forms: { [formKey]: form }, opening } }, equipment }
// formKey is 'all' (one questionnaire for all the teacher's teams) or a team id.
// differ === null: a multi-team teacher who was not yet asked whether the teams differ.
// teachers argument = [{ id, name, units: teacherUnits(...) }]
import { STAGES, dueStageChallenge } from './programSchedule.js'
import { SCALE_QUESTIONS, EQUIPMENT_QUESTIONS } from './visitQuestions.js'
import { appliesTo, newestFirst } from './schoolScores.js'

export const ALL = 'all'
export const emptyForm = () => ({ answers: {}, stages: {}, note: '' })
export const isMulti = units => units.length > 1

const copy = value => JSON.parse(JSON.stringify(value))
const formFrom = record => ({ answers: { ...record.answers }, stages: copy(record.stages || {}), note: record.note || '' })

function teacherState(teacher, dayRecords) {
  const mine = dayRecords.filter(r => r.contact_id === teacher.id)
  const multi = isMulti(teacher.units)
  if (!mine.length) return { differ: multi ? null : false, forms: multi ? {} : { [ALL]: emptyForm() }, opening: {} }
  const opening = Object.assign({}, ...mine.map(r => r.opening || {}))
  const combined = mine.find(r => r.team_id === null)
  if (combined || !multi) return { differ: false, forms: { [ALL]: formFrom(combined || mine[0]) }, opening }
  const forms = Object.fromEntries(teacher.units.map(u => {
    const record = mine.find(r => r.team_id === u.teamId)
    return [u.teamId, record ? formFrom(record) : emptyForm()]
  }))
  return { differ: true, forms, opening }
}

/** `dayRecords` = records already saved for this school on the visit date (empty for a new visit). */
export function initialModel(teachers, dayRecords) {
  return {
    teachers: Object.fromEntries(teachers.map(t => [t.id, teacherState(t, dayRecords)])),
    equipment: { ...(dayRecords.find(r => r.contact_id === null)?.answers || {}) },
  }
}

/** Answers "are the teams materially different?". true -> false keeps only the first team's form. */
export function setDiffer(state, units, differ) {
  if (state.differ === differ) return state
  if (differ) {
    const base = state.forms[ALL] || emptyForm()
    return { ...state, differ, forms: Object.fromEntries(units.map(u => [u.teamId, copy(base)])) }
  }
  const base = state.forms[units[0].teamId] || state.forms[ALL] || emptyForm()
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

/** The last answer of each unit, collapsed to one entry when they are all equal. */
export function previousAnswers(prior, units, get) {
  const found = []
  for (const unit of units) {
    const record = newestFirst(prior.filter(r => appliesTo(r, unit.contactId, unit.teamId))).find(r => get(r) !== undefined)
    if (record) found.push({ label: unit.label, value: get(record) })
  }
  if (found.length && found.every(f => f.value === found[0].value)) return [{ label: '', value: found[0].value }]
  return found
}

export const formUnits = (units, formKey) => (formKey === ALL ? units : units.filter(u => u.teamId === formKey))
const teamIdsOf = (units, formKey) => formUnits(units, formKey).map(u => u.teamId)

const hasContent = form =>
  Object.keys(form.answers).length > 0 || Object.values(form.stages).some(s => Object.keys(s).length > 0) || form.note.trim() !== ''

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
    if (state.differ === null || !isTouched(state, t.units)) continue
    Object.entries(state.forms).forEach(([formKey, form], i) => {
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
