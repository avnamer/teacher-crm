import { teamsInSchool, studentCount, teamNames } from './teams.js'

const sum = (list, value) => list.reduce((n, item) => n + value(item), 0)

// Submissions can be told apart by CRM team when every LMS team is linked to one, or when there are none yet.
const isLinked = (crmTeams, own) =>
  crmTeams.length > 1 && (own.every(t => t.crmIndex !== null) || own.every(t => !t.submitted))

// One entry per team of a teacher with two teams or more: the CRM teams when every LMS team is linked to one,
// else the LMS teams. A teacher with one team gets an empty list: the teacher's own line says it all.
function teamLines(crmTeams, own) {
  if (isLinked(crmTeams, own)) {
    const names = teamNames(crmTeams)
    return crmTeams.map((team, i) => {
      const linked = own.filter(t => t.crmIndex === i)
      const crm = studentCount(team)
      return {
        key: team.id || i, label: names[i], fromLms: !crm,
        students: crm || sum(linked, t => t.students), submitted: sum(linked, t => t.submitted),
      }
    })
  }
  // One CRM team that the LMS splits into several stays one team.
  if (crmTeams.length === 1 || own.length < 2) return []
  return own.map(t => ({
    key: t.number, label: `נבחרת ${t.number} במערכת הלמידה`, fromLms: !t.crmStudents,
    students: t.students, submitted: t.submitted,
  }))
}

/**
 * Who still has students to submit: per teacher of the school, with a line per team in `teams`.
 * Students from the CRM, else the LMS's registered. `teams` = the school's LMS teams with a submitted count.
 */
export function callsIn(school, teachers, teams) {
  const byTeacher = new Map()
  for (const t of teams) {
    const key = t.teacherId || t.label
    if (!byTeacher.has(key)) byTeacher.set(key, [])
    byTeacher.get(key).push(t)
  }
  return [...byTeacher].map(([key, own]) => {
    const teacher = teachers.find(t => t.id === key)
    const crmTeams = teacher ? teamsInSchool(teacher, school) : []
    const lines = teamLines(crmTeams, own)
    const crm = sum(crmTeams, studentCount)
    const students = isLinked(crmTeams, own) ? sum(lines, l => l.students) : crm || sum(own, t => t.students)
    const submitted = sum(own, t => t.submitted)
    // Between linked CRM teams, one team's extra submissions don't cover what another is missing. Unlinked LMS
    // teams are only matched to CRM counts by order, so there the teacher's total is what counts.
    const missing = isLinked(crmTeams, own)
      ? sum(lines, l => Math.max(0, l.students - l.submitted))
      : Math.max(0, students - submitted)
    return {
      key: `${school}|${key}`, school, name: teacher?.name || own[0].label, id: teacher?.id, phone: teacher?.phone,
      fromLms: lines.length ? lines.some(l => l.fromLms) : !crm, students, submitted, missing, teams: lines,
    }
  })
}
