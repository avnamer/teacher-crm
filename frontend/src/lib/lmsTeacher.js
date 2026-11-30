// Matching the LMS's teams to the CRM: teacher by name, team by its chosen LMS number, students per team. Pure.
import { lmsTeamOf, studentCount } from './teams.js'

export const plain = s => String(s || '').replace(/['’‘׳`"״”“]/g, '').trim()

/** The single teacher of the school whose first name (else any part of the name) is `name`, or null. */
export function matchTeacher(name, teachers) {
  const wanted = plain(name)
  if (!wanted) return null
  const parts = t => plain(t.name).split(/\s+/)
  const first = teachers.filter(t => parts(t)[0] === wanted)
  if (first.length) return first.length === 1 ? first[0] : null
  const any = teachers.filter(t => parts(t).includes(wanted))
  return any.length === 1 ? any[0] : null
}

/**
 * CRM students for each of a teacher's LMS teams (ascending team numbers). The CRM doesn't number its teams, so
 * when both sides have the same number of teams they are paired by order; one LMS team gets all of the teacher's
 * students. null = no reliable CRM number.
 */
export function crmStudentsPerTeam(crmCounts, lmsTeamCount) {
  if (lmsTeamCount === 1) {
    const sum = crmCounts.reduce((a, b) => a + b, 0)
    return [sum > 0 ? sum : null]
  }
  if (crmCounts.length === lmsTeamCount) return crmCounts.map(n => (n > 0 ? n : null))
  return Array(lmsTeamCount).fill(null)
}

/**
 * Which CRM team (index in `crmTeams`, one teacher's teams in the school) each of the teacher's LMS teams is.
 * One CRM team is all of them. With several, only the LMS number chosen on the teacher's page counts — the
 * order of the list says nothing — and a number chosen twice links neither. null = unknown.
 */
export function lmsAssignments(crmTeams, lmsNumbers) {
  if (crmTeams.length === 1) return lmsNumbers.map(() => 0)
  return lmsNumbers.map(number => {
    const claims = crmTeams.flatMap((team, i) => (lmsTeamOf(team) === number ? [i] : []))
    return claims.length === 1 ? claims[0] : null
  })
}

/**
 * CRM students for each of a teacher's LMS teams (ascending numbers). Chosen LMS numbers win; while none is
 * chosen, crmStudentsPerTeam's rules apply. null = use the LMS count.
 */
export function crmStudentsForLms(crmTeams, lmsNumbers) {
  const counts = crmTeams.map(studentCount)
  if (crmTeams.length < 2 || !crmTeams.some(lmsTeamOf)) return crmStudentsPerTeam(counts, lmsNumbers.length)
  return lmsAssignments(crmTeams, lmsNumbers).map(i => (i === null ? null : counts[i] || null))
}
