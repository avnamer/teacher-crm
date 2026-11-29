// Matching the LMS's teams to the CRM: teacher by name, students per team. Pure.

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
