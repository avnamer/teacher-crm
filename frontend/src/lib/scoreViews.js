// What the score card and the comparison page share. (Not in the component files: they export components only.)
import { schoolScores } from './schoolScores.js'
import { schoolTeachers } from './schools.js'
import { allSchools } from './teams.js'
import { isMyTeacher, isAdminRow } from './teachers.js'

/** Radar series differ by color and line style. At most this many fit on one chart. */
export const SERIES_STYLES = [
  { color: '#2563eb', dash: undefined },
  { color: '#6b7280', dash: '6 4' },
  { color: '#ea580c', dash: '2 3' },
]

export const formatDay = iso => (iso ? `${Number(iso.slice(8))}.${Number(iso.slice(5, 7))}.${iso.slice(2, 4)}` : '')

/** Scores of every school of "my teachers": [{ school, teachers, scores }]. */
export function mySchoolScores(data, contacts, date) {
  const pool = contacts.filter(c => !isAdminRow(c) && isMyTeacher(c))
  return allSchools(pool).map(school => {
    const teachers = schoolTeachers(pool, school)
    return { school, teachers, scores: schoolScores({ ...data, school, teachers, date }) }
  })
}
