import { useEffect, useState } from 'react'
import { STAGES, resolveSchedule, unitDueDates, applyScheduleEdits } from '../lib/programSchedule.js'
import { challengeUnitRows } from '../lib/schoolScores.js'
import { loadScheduleOverrides, saveScheduleOverrides, loadSchoolRows } from '../lib/visits.js'

// Target dates of the process stages and the LMS units. Only changed dates are stored (as overrides);
// it saves itself, separately from the rest of the settings page. Saving applies this form's changes to a
// fresh read, so a stale or unloaded copy never overwrites saved dates.

// Guards against a half-typed year ("0202"), which the date input reports as a real date.
const isPlausible = date => date >= '2026-01-01' && date <= '2028-12-31'
const defaults = resolveSchedule()

export default function ProgramScheduleEditor() {
  const [saved, setSaved] = useState(null) // the stored overrides; null = not loaded, and nothing can be saved
  const [edits, setEdits] = useState({}) // changed here and not saved yet; a null date = back to the default
  const [unitRows, setUnitRows] = useState([])
  const [number, setNumber] = useState(1)
  const [saving, setSaving] = useState(false)
  const [status, setStatus] = useState('')

  useEffect(() => {
    let cancelled = false
    Promise.all([loadScheduleOverrides(), loadSchoolRows()])
      .then(([overrides, rows]) => {
        if (cancelled) return
        setUnitRows(rows.filter(r => r.role === 'students'))
        setSaved(overrides)
      })
      .catch(err => {
        console.error('Error loading the program schedule:', err)
        if (!cancelled) setStatus('שגיאה בטעינה: ' + err.message)
      })
    return () => { cancelled = true }
  }, [])

  if (!saved) return <p className="text-sm text-gray-500">{status || 'טוען...'}</p>

  const schedule = resolveSchedule(applyScheduleEdits(saved, edits))
  const challenge = schedule.find(c => c.number === number)
  const standard = defaults.find(c => c.number === number)
  // Unit names by position, from the latest imported LMS data (the rows come newest first).
  const challengeRows = challengeUnitRows(unitRows, number)
  const names = new Map(challengeRows.filter(r => r.as_of === challengeRows[0].as_of).map(r => [r.position, r.unit]))
  const positions = [...names.keys()].sort((a, b) => a - b)
  const unitDates = unitDueDates(challenge, positions)
  const standardDates = { stages: standard.stages, units: unitDueDates(standard, positions) }
  const dirty = Object.keys(edits).length > 0

  function setDate(kind, key, value) {
    if (!value) return // a cleared input keeps the date it had
    setStatus('')
    const date = value === standardDates[kind][key] ? null : value
    setEdits(e => ({ ...e, [number]: { ...e[number], [kind]: { ...e[number]?.[kind], [key]: date } } }))
  }

  /** `change` gets the freshly read overrides and returns what to store. Returns true on success. */
  async function store(change) {
    setSaving(true)
    setStatus('שומר...')
    try {
      const next = change(await loadScheduleOverrides())
      await saveScheduleOverrides(next)
      setSaved(next)
      setStatus('נשמר')
      return true
    } catch (err) {
      console.error('Error saving the program schedule:', err)
      setStatus('שגיאה בשמירה: ' + err.message)
      return false
    } finally {
      setSaving(false)
    }
  }

  async function saveEdits() {
    const dates = Object.values(edits).flatMap(kinds => Object.values(kinds).flatMap(Object.values))
    if (!dates.every(d => d === null || isPlausible(d))) {
      setStatus('יש תאריך לא תקין — כדאי לבדוק את השנה')
      return
    }
    if (await store(fresh => applyScheduleEdits(fresh, edits))) setEdits({})
  }

  async function reset() {
    if (!confirm(`להחזיר את כל תאריכי אתגר ${number} לברירת המחדל?`)) return
    const without = all => {
      const rest = { ...all }
      delete rest[number]
      return rest
    }
    // Unsaved changes of other challenges stay unsaved.
    if (await store(without)) setEdits(without)
  }

  const dateRow = (kind, key, label, value) => (
    <label key={`${number}-${kind}-${key}`} className="flex items-center justify-between gap-3 text-sm text-gray-700">
      <span className="min-w-0 break-words">{label}</span>
      <input type="date" value={value} onChange={e => setDate(kind, key, e.target.value)} className="shrink-0 px-2 py-1 border rounded-lg" />
    </label>
  )

  return (
    <fieldset disabled={saving} className="space-y-3 min-w-0">
      <select value={number} onChange={e => setNumber(Number(e.target.value))} className="max-w-full px-3 py-2 border rounded-lg bg-white text-sm">
        {schedule.map(c => <option key={c.number} value={c.number}>אתגר {c.number} · {c.name}</option>)}
      </select>
      <h3 className="text-sm font-semibold text-gray-700">שלבי התהליך (להשלים עד)</h3>
      {STAGES.map(s => dateRow('stages', s.key, s.label, challenge.stages[s.key]))}
      <h3 className="text-sm font-semibold text-gray-700">יחידות במערכת הלמידה</h3>
      {positions.length === 0
        ? <p className="text-sm text-gray-500">עדיין אין נתוני יחידות לאתגר הזה.</p>
        : positions.map(p => dateRow('units', p, names.get(p), unitDates[p]))}
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={saveEdits} disabled={!dirty} className="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm disabled:opacity-50">שמור תאריכים</button>
        <button type="button" onClick={reset} className="px-4 py-2 border rounded-lg text-sm">חזרה לברירת מחדל</button>
        <span className="text-sm text-gray-600" role="status">{status || (dirty ? 'יש שינויים שלא נשמרו' : '')}</span>
      </div>
    </fieldset>
  )
}
