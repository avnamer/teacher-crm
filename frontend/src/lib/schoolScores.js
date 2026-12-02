// All school-score math. Pure: every score is computed "as of date D" from raw visit records and LMS
// snapshots; nothing is stored. A score is { value: 0..10 | null, date: 'YYYY-MM-DD' | null };
// null means "no data" and is never shown as 0.
import { teamsInSchool, studentCount, teamNames } from './teams.js'
import { matchTeacher, crmStudentsForLms, lmsAssignments, plain } from './lmsTeacher.js'
import {
  STAGES, addDays, israelDate, studyDaysBetween, currentChallenge, dueStageChallenge, unitDueDates,
} from './programSchedule.js'
import { AXES, CREATION_QUESTIONS, EQUIPMENT_QUESTIONS, EQUIPMENT_OPTIONS, TEACHER_REQUIRED_COURSES } from './visitQuestions.js'

export const STALE_DAYS = 42
export const PACE_RATIO = 0.3 // a team reached a unit when this share of its students entered it
export const SCOPE_RATIO = 0.8 // a unit gets the full scope score at this share
export const LATE_WEEK_PENALTY = 6 // points per full study week late: three rings of the star
const NONE = { value: null, date: null }

export const round1 = n => (n === null ? null : Math.round(n * 10) / 10)
const lateScore = weeks => Math.max(0, 10 - LATE_WEEK_PENALTY * weeks)
const mean = values => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : null)
const oldest = dates => dates.filter(Boolean).sort()[0] || null

export const isStale = (date, today) => Boolean(date) && date < addDays(today, -STALE_DAYS)

/** `stages` = { "<challenge>": { stageKey: status } } as asked on `date`. */
export function scheduleScore(schedule, stages, date) {
  const challenge = dueStageChallenge(schedule, date)
  if (!challenge) {
    const asked = Object.values(stages || {}).some(s => Object.keys(s).length > 0)
    return currentChallenge(schedule, date) && asked ? 10 : null
  }
  const statuses = stages?.[challenge.number] || {}
  for (const { key } of STAGES) {
    const target = challenge.stages[key]
    if (target >= date) continue // date overrides can be out of order
    if (statuses[key] === 'done') continue
    if (!statuses[key]) return null
    return lateScore(Math.floor(studyDaysBetween(target, date) / 7))
  }
  return 10
}

/** items: [{ value, weight }] — weight 0 = unknown, gets the average known weight. */
export function weightedAverage(items) {
  if (!items.length) return null
  const known = items.filter(i => i.weight > 0).map(i => i.weight)
  const fallback = mean(known) || 1
  const total = items.reduce((n, i) => n + (i.weight || fallback), 0)
  return items.reduce((n, i) => n + i.value * (i.weight || fallback), 0) / total
}

/** The units the questionnaire is filled for: each of the teacher's teams in the school, else the teacher. */
export function teacherUnits(teacher, school) {
  const teams = teamsInSchool(teacher, school)
  if (!teams.length) return [{ contactId: teacher.id, teamId: null, students: 0, label: '' }]
  const names = teamNames(teams)
  return teams.map((t, i) => ({ contactId: teacher.id, teamId: t.id || null, students: studentCount(t), label: names[i] }))
}

export const appliesTo = (record, contactId, teamId) =>
  record.contact_id === contactId && (record.team_id === null || record.team_id === teamId)

export const newestFirst = records => [...records].sort((a, b) => b.visit_date.localeCompare(a.visit_date))

function visitAxis(visits, units, date, valueOf) {
  const items = []
  const sorted = newestFirst(visits.filter(v => v.visit_date <= date))
  for (const unit of units) {
    for (const record of sorted) {
      if (!appliesTo(record, unit.contactId, unit.teamId)) continue
      const value = valueOf(record)
      if (value === null) continue
      items.push({ value, weight: unit.students, date: record.visit_date })
      break
    }
  }
  return { value: round1(weightedAverage(items)), date: oldest(items.map(i => i.date)) }
}

const creationValue = r => mean(CREATION_QUESTIONS.map(q => r.answers?.[q.key]).filter(Number.isFinite))
const atmosphereValue = r => (Number.isFinite(r.answers?.atmosphere) ? r.answers.atmosphere : null)

function equipmentValue(record) {
  return mean(EQUIPMENT_QUESTIONS
    .map(q => EQUIPMENT_OPTIONS.find(o => o.value === record.answers?.[q.key])?.score)
    .filter(s => s !== undefined))
}

function equipmentScore(visits, date) {
  for (const record of newestFirst(visits.filter(v => v.contact_id === null && v.visit_date <= date))) {
    const value = equipmentValue(record)
    if (value !== null) return { value: round1(value), date: record.visit_date }
  }
  return NONE
}

// The time-zone conversion is slow and thousands of rows share a few snapshot times, so each is converted once.
const snapshotDays = new Map()
function snapshotDay(asOf) {
  let day = snapshotDays.get(asOf)
  if (day === undefined) snapshotDays.set(asOf, (day = israelDate(asOf)))
  return day
}

function latestSnapshot(rows, date) {
  const upTo = rows.filter(r => snapshotDay(r.as_of) <= date)
  const asOf = upTo.map(r => r.as_of).sort().pop()
  return { asOf, rows: upTo.filter(r => r.as_of === asOf) }
}

export const challengeNumber = name => {
  const m = /אתגר\s*0*(\d+)/.exec(name)
  return m ? Number(m[1]) : -1
}

/** A challenge's unit rows (without the course summary row). */
export const challengeUnitRows = (rows, number) =>
  rows.filter(r => challengeNumber(r.challenge) === number && r.unit !== r.challenge)

const sortedPositions = rows => [...new Set(rows.map(r => r.position))].sort((a, b) => a - b)

/** The newest published challenge that has LMS units whose target passed: { number, positions } or null. */
function dueUnits(schedule, rows, date) {
  for (const challenge of schedule.filter(c => c.publish <= date).reverse()) {
    const positions = sortedPositions(challengeUnitRows(rows, challenge.number))
    const targets = unitDueDates(challenge, positions)
    const passed = positions.filter(p => targets[p] < date)
    if (passed.length) return { number: challenge.number, positions: passed }
  }
  return null
}

/**
 * The unit students of this challenge should be working on at `date`: the first one whose target has not passed.
 * { label, target } — null before the challenge is published, after its last target, or for a non-challenge course.
 */
export function currentUnit(rows, schedule, challengeName, date) {
  const number = challengeNumber(challengeName || '')
  const challenge = schedule.find(c => c.number === number)
  if (!challenge || challenge.publish > date) return null
  const units = challengeUnitRows(latestSnapshot(rows.filter(r => r.role === 'students'), date).rows, number)
  const positions = sortedPositions(units)
  const targets = unitDueDates(challenge, positions)
  const position = positions.find(p => targets[p] >= date)
  if (position === undefined) return null
  return { label: units.find(r => r.position === position).unit, target: targets[position] }
}

/** The LMS teams of a snapshot with their teacher and student count (CRM first, else LMS "registered"). */
function lmsTeams(rows, teachers, school) {
  const teams = [...new Set(rows.map(r => r.team))].sort((a, b) => a - b).map(number => {
    const own = rows.filter(r => r.team === number)
    const teacherName = own.find(r => r.teacher_name)?.teacher_name || ''
    const teacher = matchTeacher(teacherName, teachers)
    return {
      number, rows: own, teacher,
      owner: teacher ? `id:${teacher.id}` : teacherName ? `name:${plain(teacherName)}` : `team:${number}`,
      label: teacher?.name || teacherName || 'מורה לא ידוע',
      registered: own.reduce((n, r) => Math.max(n, r.registered || 0), 0),
    }
  })
  return teams.map(team => {
    const siblings = teams.filter(t => t.owner === team.owner)
    const crmTeams = team.teacher ? teamsInSchool(team.teacher, school) : []
    const numbers = siblings.map(t => t.number)
    const at = siblings.indexOf(team)
    const crm = crmStudentsForLms(crmTeams, numbers)[at]
    const crmIndex = lmsAssignments(crmTeams, numbers)[at]
    return {
      ...team, students: crm ?? team.registered, crmIndex,
      teamName: crmIndex === null ? null : teamNames(crmTeams)[crmIndex] ?? null,
    }
  })
}

/**
 * Pace and scope of every LMS team of one school: { date, teams: [{ number, teacherId, label, students,
 * pace, scope, status: 'ahead'|'on_time'|'late', unitsBehind }] }. `rows` = the school's school_team_progress
 * rows (any snapshots). Targets are measured on the snapshot's day, so an old sync doesn't make a team late.
 */
export function studentTeamScores(rows, teachers, school, schedule, date) {
  const empty = { date: null, teams: [] }
  const snapshot = latestSnapshot(rows.filter(r => r.role === 'students'), date)
  if (!snapshot.asOf) return empty
  const day = snapshotDay(snapshot.asOf)
  const due = dueUnits(schedule, snapshot.rows, day)
  if (!due) return empty
  const challenge = schedule.find(c => c.number === due.number)
  const targets = unitDueDates(challenge, sortedPositions(challengeUnitRows(snapshot.rows, due.number)))

  const teams = lmsTeams(snapshot.rows, teachers, school).filter(t => t.students > 0).map(team => {
    const shares = {}
    for (const r of challengeUnitRows(team.rows, due.number)) shares[r.position] = Math.min(1, r.entered / team.students)
    // The furthest unit reached decides the pace; a skipped earlier unit only lowers the scope.
    // -1 = nothing reached (a unit can be at position 0).
    const reached = Math.max(-1, ...Object.keys(shares).map(Number).filter(p => shares[p] >= PACE_RATIO))
    const behind = due.positions.filter(p => p > reached)
    const weeks = behind.length ? Math.floor(studyDaysBetween(targets[behind[0]], day) / 7) : 0
    // Late with no unit reached in any challenge: never started, so there is nothing to count weeks from.
    const neverStarted = behind.length > 0 && !team.rows.some(r =>
      challengeNumber(r.challenge) > 0 && r.unit !== r.challenge && r.entered / team.students >= PACE_RATIO)
    return {
      number: team.number,
      teacherId: team.teacher?.id || null,
      label: team.label,
      crmIndex: team.crmIndex,
      teamName: team.teamName,
      students: team.students,
      pace: neverStarted ? 0 : lateScore(weeks),
      scope: round1(10 * mean(due.positions.map(p => Math.min(1, (shares[p] || 0) / SCOPE_RATIO)))),
      status: behind.length ? 'late' : reached > -1 && targets[reached] >= day ? 'ahead' : 'on_time',
      unitsBehind: behind.length,
    }
  })
  return teams.length ? { date: day, teams } : empty
}

/** `rows` = school_team_progress rows of this school (any snapshots). */
export function teacherLmsScore(teacher, rows, teachers, schedule, date) {
  const snapshot = latestSnapshot(rows.filter(r => r.role === 'teachers'), date)
  if (!snapshot.asOf) return NONE
  const day = snapshotDay(snapshot.asOf)
  const myTeams = new Set(snapshot.rows.filter(r => matchTeacher(r.teacher_name, teachers)?.id === teacher.id).map(r => r.team))
  if (!myTeams.size) return NONE

  const key = r => `${r.challenge}|${r.unit}`
  const required = new Set()
  const due = dueUnits(schedule, snapshot.rows, day)
  if (due) for (const r of challengeUnitRows(snapshot.rows, due.number)) if (due.positions.includes(r.position)) required.add(key(r))
  for (const course of TEACHER_REQUIRED_COURSES) {
    const all = snapshot.rows.filter(r => r.challenge === course)
    const units = all.filter(r => r.unit !== course)
    for (const r of units.length ? units : all) required.add(key(r))
  }
  if (!required.size) return NONE

  const opened = new Set(snapshot.rows.filter(r => myTeams.has(r.team) && r.entered > 0).map(key))
  const count = [...required].filter(k => opened.has(k)).length
  return { value: round1((10 * count) / required.size), date: day }
}

/** Pace or scope ('pace' / 'scope') of some LMS teams, weighted by their students. */
function lmsAxis(teams, key, date) {
  return {
    value: round1(weightedAverage(teams.map(t => ({ value: t[key], weight: t.students })))),
    date: teams.length ? date : null,
  }
}

/** `teachers` = the school's teachers; visits/rows may include other schools. */
export function schoolScores({ school, teachers, visits, teamRows, schedule, date }) {
  const own = visits.filter(v => v.school === school)
  const units = teachers.flatMap(t => teacherUnits(t, school))
  const myTeamRows = teamRows.filter(r => r.school === school)

  const teacherItems = []
  for (const teacher of teachers) {
    const score = teacherLmsScore(teacher, myTeamRows, teachers, schedule, date)
    if (score.value === null) continue
    const weight = teamsInSchool(teacher, school).reduce((n, team) => n + studentCount(team), 0)
    teacherItems.push({ value: score.value, weight, date: score.date })
  }

  const students = studentTeamScores(myTeamRows, teachers, school, schedule, date)
  const studentAxis = key => lmsAxis(students.teams, key, students.date)

  return {
    schedule: visitAxis(own, units, date, r => scheduleScore(schedule, r.stages, r.visit_date)),
    studentPace: studentAxis('pace'),
    studentScope: studentAxis('scope'),
    teacherLms: { value: round1(weightedAverage(teacherItems)), date: oldest(teacherItems.map(i => i.date)) },
    creation: visitAxis(own, units, date, creationValue),
    atmosphere: visitAxis(own, units, date, atmosphereValue),
    equipment: equipmentScore(own, date),
  }
}

/**
 * One star per team: [{ key, teacherId, name, schoolAverage, scores }]. Visit answers are the team's own (or the
 * teacher's shared ones), pace and scope come from the LMS teams linked to it, the teacher's LMS use is the
 * teacher's, and equipment is the school's. A teacher with no teams in the CRM gets one star.
 * While a team still needs its LMS number chosen, its pace and scope are the school's average and
 * `schoolAverage` is true, so the page can say so.
 */
export function teamStarScores({ school, teachers, visits, teamRows, schedule, date }) {
  const own = visits.filter(v => v.school === school)
  const myTeamRows = teamRows.filter(r => r.school === school)
  const students = studentTeamScores(myTeamRows, teachers, school, schedule, date)
  const equipment = equipmentScore(own, date)

  return teachers.flatMap(teacher => {
    const crmCount = teamsInSchool(teacher, school).length
    const teacherLms = teacherLmsScore(teacher, myTeamRows, teachers, schedule, date)
    const linked = students.teams.filter(t => t.teacherId === teacher.id)
    return teacherUnits(teacher, school).map((unit, index) => {
      const mine = crmCount ? linked.filter(t => t.crmIndex === index) : linked
      const schoolAverage = !mine.length && linked.some(t => t.crmIndex === null)
      const studentAxis = key => lmsAxis(schoolAverage ? students.teams : mine, key, students.date)
      return {
        key: `${teacher.id}:${index}`,
        teacherId: teacher.id,
        name: unit.label ? `${teacher.name} · ${unit.label}` : teacher.name,
        schoolAverage,
        scores: {
          schedule: visitAxis(own, [unit], date, r => scheduleScore(schedule, r.stages, r.visit_date)),
          studentPace: studentAxis('pace'),
          studentScope: studentAxis('scope'),
          teacherLms,
          creation: visitAxis(own, [unit], date, creationValue),
          atmosphere: visitAxis(own, [unit], date, atmosphereValue),
          equipment,
        },
      }
    })
  })
}

/** The day before the school's latest visit, or null when there is no earlier visit to compare with. */
export function previousVisitDate(visits, school, date) {
  const dates = [...new Set(visits.filter(v => v.school === school && v.visit_date <= date).map(v => v.visit_date))].sort()
  return dates.length > 1 ? addDays(dates[dates.length - 1], -1) : null
}

export function averageScores(list) {
  return Object.fromEntries(AXES.map(({ key }) => {
    const values = list.map(s => s[key]?.value).filter(v => v !== null && v !== undefined)
    return [key, { value: round1(mean(values)), date: null }]
  }))
}
