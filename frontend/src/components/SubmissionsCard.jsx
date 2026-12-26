import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { loadScoreData } from '../lib/visits.js'
import { studentTeamScores } from '../lib/schoolScores.js'
import { israelDate } from '../lib/programSchedule.js'
import { teamsInSchool, studentCount } from '../lib/teams.js'
import { schoolTeachers } from '../lib/schools.js'

// How many students submitted challenge 1: per school and per LMS team, out of the students entered in the CRM.

const percent = (n, of) => (of > 0 ? `${Math.round((100 * n) / of)}%` : '—')

function schoolRow(data, pool, school) {
  const teachers = schoolTeachers(pool, school)
  const metrics = data.teamMetrics.filter(r => r.school === school && r.challenge === 1)
  const { teams, usageDate } = studentTeamScores(
    data.teamRows.filter(r => r.school === school), teachers, school, data.schedule, israelDate(), metrics)
  const known = teams.filter(t => Number.isFinite(t.submitted))
  if (!known.length) return null
  return {
    school,
    date: usageDate,
    teams: known,
    calls: callsIn(school, teachers, known),
    submitted: known.reduce((n, t) => n + t.submitted, 0),
    students: teachers.reduce((n, t) => n + teamsInSchool(t, school).reduce((m, team) => m + studentCount(team), 0), 0),
  }
}

// Who still has students to submit: per teacher of the school. Students from the CRM, else the LMS's registered.
function callsIn(school, teachers, teams) {
  const byTeacher = new Map()
  for (const t of teams) {
    const key = t.teacherId || t.label
    if (!byTeacher.has(key)) byTeacher.set(key, [])
    byTeacher.get(key).push(t)
  }
  return [...byTeacher].map(([key, own]) => {
    const teacher = teachers.find(t => t.id === key)
    const crm = teacher ? teamsInSchool(teacher, school).reduce((n, team) => n + studentCount(team), 0) : 0
    const students = crm || own.reduce((n, t) => n + t.students, 0)
    const submitted = own.reduce((n, t) => n + t.submitted, 0)
    return {
      key: `${school}|${key}`, school, name: teacher?.name || own[0].label, id: teacher?.id, phone: teacher?.phone,
      fromLms: !crm, students, submitted, missing: Math.max(0, students - submitted),
    }
  })
}

/** `schools` = the schools to list; `open` shows the teams without a click. */
export default function SubmissionsCard({ pool, schools, open = false }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [picked, setPicked] = useState(null)

  useEffect(() => {
    let cancelled = false
    loadScoreData()
      .then(d => { if (!cancelled) setData(d) })
      .catch(err => { console.error('Error loading submissions:', err); if (!cancelled) setError(err.message) })
    return () => { cancelled = true }
  }, [])

  if (error) return <p className="text-sm text-red-600">שגיאה בטעינת ההגשות: {error}</p>
  if (!data) return null
  const rows = schools.map(s => schoolRow(data, pool, s)).filter(Boolean)
    .sort((a, b) => b.submitted / (b.students || 1) - a.submitted / (a.students || 1))
  if (!rows.length) return null
  const submitted = rows.reduce((n, r) => n + r.submitted, 0)
  const students = rows.reduce((n, r) => n + r.students, 0)
  const date = rows.map(r => r.date).sort().pop()

  const calls = rows.flatMap(r => r.calls).filter(c => c.missing > 0)
    .sort((a, b) => b.missing - a.missing || a.submitted - b.submitted)

  return (
    <section className="bg-white rounded-xl shadow-sm border border-gray-200 p-4 sm:p-6 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold text-gray-800">📤 הגשות אתגר 1</h2>
        <span className="text-xs text-gray-500">נכון ל-{new Date(date).toLocaleDateString('he-IL')}</span>
      </div>
      <ul className="divide-y divide-gray-100">
        {rows.map(row => {
          const expanded = open || picked === row.school
          return (
            <li key={row.school} className="py-2">
              <button type="button" onClick={() => setPicked(expanded ? null : row.school)} aria-expanded={expanded}
                className="w-full flex flex-wrap items-center justify-between gap-2 text-right text-sm">
                <span className="font-medium text-gray-800">{row.school}</span>
                <span className="text-gray-700">{row.submitted} מתוך {row.students} · <b>{percent(row.submitted, row.students)}</b></span>
              </button>
              {expanded && (
                <ul className="mt-1 pr-4 space-y-0.5 text-xs text-gray-600">
                  {row.teams.map(t => (
                    <li key={t.number} className="flex flex-wrap justify-between gap-2">
                      <span>{t.label}{t.teamName ? ` · ${t.teamName}` : ''} (נבחרת {t.number} במערכת הלמידה)</span>
                      <span>{t.crmStudents
                        ? `${t.submitted} מתוך ${t.crmStudents} · ${percent(t.submitted, t.crmStudents)}`
                        : `${t.submitted} · לא הוזן מספר תלמידים`}</span>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          )
        })}
      </ul>
      {rows.length > 1 && (
        <p className="text-sm font-medium text-gray-800 border-t border-gray-200 pt-2">
          סה"כ: {submitted} מתוך {students} · {percent(submitted, students)}
        </p>
      )}
      {calls.length > 0 && (
        <div className="border-t border-gray-200 pt-3">
          <h3 className="text-sm font-semibold text-gray-800 mb-2">📞 למי להתקשר (לפי כמה תלמידים עוד לא הגישו)</h3>
          <ol className="list-decimal pr-5 space-y-1 text-sm text-gray-700">
            {calls.map(c => (
              <li key={c.key}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    {c.id ? <Link to={`/contacts/${c.id}`} className="font-medium text-blue-700 hover:underline">{c.name}</Link> : <span className="font-medium">{c.name}</span>}
                    <span className="text-gray-500"> · {c.school}</span>
                  </span>
                  <span className="flex items-center gap-3">
                    <span>חסרים <b>{c.missing}</b> (הגישו {c.submitted} מתוך {c.students}{c.fromLms ? ' הרשומים במערכת הלמידה' : ''})</span>
                    {c.phone && <a href={`tel:${c.phone}`} dir="ltr" className="text-blue-600 hover:underline">{c.phone}</a>}
                  </span>
                </div>
              </li>
            ))}
          </ol>
        </div>
      )}
    </section>
  )
}
