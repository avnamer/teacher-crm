// The 3D-track yearly program ("סילבוס תלמידים תשפ״ז"): challenges, holidays and target dates.
// Pure module. Dates are ISO 'YYYY-MM-DD'. Edits made in the app are stored as overrides
// (settings.program_schedule) and merged on top of these defaults by resolveSchedule().

export const STAGES = [
  { key: 'brief', label: 'Design Brief' },
  { key: 'research', label: 'מחקר' },
  { key: 'sketch', label: 'שרטוט' },
  { key: 'model', label: 'מידול' },
  { key: 'print', label: 'הדפסה' },
  { key: 'present', label: 'הצגה' },
]

export const HOLIDAYS = [
  ['2026-09-11', '2026-09-13'], ['2026-09-20', '2026-09-21'], ['2026-09-25', '2026-10-03'],
  ['2026-12-06', '2026-12-12'], ['2027-03-23', '2027-03-24'], ['2027-04-13', '2027-04-28'],
  ['2027-06-10', '2027-06-11'],
]

// stages: null = computed by spreading the study days between publish and the group deadline.
const CHALLENGES = [
  {
    number: 1, name: 'הטוטם', publish: '2026-10-25', studentDeadline: '2026-12-20', groupDeadline: '2026-12-27',
    stages: { brief: '2026-10-31', research: '2026-11-07', sketch: '2026-11-14', model: '2026-11-28', print: '2026-12-19', present: '2026-12-26' },
  },
  { number: 2, name: 'הקורנפלקס', publish: '2026-12-27', studentDeadline: '2027-01-31', groupDeadline: '2027-02-14', stages: null },
  { number: 3, name: 'מתחשבים', publish: '2027-02-14', studentDeadline: '2027-03-14', groupDeadline: '2027-03-28', stages: null },
  { number: 4, name: 'Makeathon', publish: '2027-03-28', studentDeadline: '2027-05-23', groupDeadline: '2027-05-31', stages: null },
]

export function addDays(iso, n) {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

/** An instant (or today) as a calendar date in Israel. */
export function israelDate(value = Date.now()) {
  return new Date(value).toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' })
}

/** A full date within the program's years. A date input reports a half-typed year ("0202") as a real date. */
export function isPlausibleDate(iso) {
  return /^\d{4}-\d{2}-\d{2}$/.test(iso || '') && iso >= '2026-01-01' && iso <= '2028-12-31'
}

export function isHoliday(iso) {
  return HOLIDAYS.some(([from, to]) => iso >= from && iso <= to)
}

function studyDayList(from, to) {
  const days = []
  for (let d = addDays(from, 1); d <= to; d = addDays(d, 1)) if (!isHoliday(d)) days.push(d)
  return days
}

/** Study days after `from` up to and including `to`. */
export function studyDaysBetween(from, to) {
  return studyDayList(from, to).length
}

/** `n` targets spread evenly over the study days after `from`; the last one is the last study day up to `to`. */
export function spreadDates(from, to, n) {
  const days = studyDayList(from, to)
  return Array.from({ length: n }, (_, i) => days[Math.ceil(((i + 1) * days.length) / n) - 1] || to)
}

/** Defaults merged with overrides: { "<challenge>": { stages: {key: date}, units: {position: date} } } */
export function resolveSchedule(overrides) {
  return CHALLENGES.map(c => {
    const o = overrides?.[c.number] || {}
    const computed = c.stages || Object.fromEntries(
      spreadDates(c.publish, c.groupDeadline, STAGES.length).map((date, i) => [STAGES[i].key, date])
    )
    return { ...c, stages: { ...computed, ...(o.stages || {}) }, unitOverrides: o.units || {} }
  })
}

/**
 * A new overrides object: `overrides` with `edits` (same shape) applied. A null date removes that override.
 * Dates that are not in `edits` stay as they are.
 */
export function applyScheduleEdits(overrides, edits) {
  const out = structuredClone(overrides || {})
  for (const [number, kinds] of Object.entries(edits)) {
    for (const [kind, dates] of Object.entries(kinds)) {
      const merged = { ...out[number]?.[kind], ...dates }
      for (const key of Object.keys(merged)) if (merged[key] === null) delete merged[key]
      out[number] = { ...out[number], [kind]: merged }
      if (!Object.keys(merged).length) delete out[number][kind]
    }
    if (out[number] && !Object.keys(out[number]).length) delete out[number]
  }
  return out
}

export function currentChallenge(schedule, date) {
  return schedule.filter(c => c.publish <= date).pop() || null
}

/** The latest published challenge that already has a stage whose target passed. */
export function dueStageChallenge(schedule, date) {
  return schedule.filter(c => c.publish <= date && STAGES.some(s => c.stages[s.key] < date)).pop() || null
}

/** Challenges the questionnaire shows: the one scores come from, plus a newer one with nothing due yet. */
export function shownChallenges(schedule, date) {
  return [...new Set([dueStageChallenge(schedule, date), currentChallenge(schedule, date)])].filter(Boolean)
}

/** { position: targetDate } for a challenge's LMS units. `positions` must be sorted. */
export function unitDueDates(challenge, positions) {
  const dates = spreadDates(challenge.publish, challenge.studentDeadline, positions.length)
  return Object.fromEntries(positions.map((p, i) => [p, challenge.unitOverrides?.[p] || dates[i]]))
}
