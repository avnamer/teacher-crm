import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import RadarChart from './RadarChart.jsx'
import TeamStars from './TeamStars.jsx'
import { AXES, PACE_STATUS } from '../lib/visitQuestions.js'
import { israelDate } from '../lib/programSchedule.js'
import { schoolScores, teamStarScores, studentTeamScores, previousVisitDate, averageScores, isStale } from '../lib/schoolScores.js'
import { loadScoreData } from '../lib/visits.js'
import { mySchoolScores, formatDay, SERIES_STYLES } from '../lib/scoreViews.js'

export default function SchoolScoreCard({ school, teachers, contacts }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [showTeams, setShowTeams] = useState(false)
  const today = israelDate()

  useEffect(() => {
    let cancelled = false
    loadScoreData()
      .then(d => { if (!cancelled) setData(d) })
      .catch(err => { console.error('Error loading school scores:', err); if (!cancelled) setError(err.message) })
    return () => { cancelled = true }
  }, [])

  const view = useMemo(() => {
    if (!data) return null
    const input = { ...data, school, teachers }
    const previousDate = previousVisitDate(data.visits, school, today)
    return {
      now: schoolScores({ ...input, date: today }),
      before: previousDate ? schoolScores({ ...input, date: previousDate }) : null,
      stars: teamStarScores({ ...input, date: today }),
      starsBefore: previousDate ? teamStarScores({ ...input, date: previousDate }) : null,
      lms: studentTeamScores(data.teamRows.filter(r => r.school === school), teachers, school, data.schedule, today,
        data.teamMetrics.filter(r => r.school === school)),
      average: averageScores(mySchoolScores(data, contacts, today).map(s => s.scores)),
      days: [...new Set(data.visits.filter(v => v.school === school).map(v => v.visit_date))].sort().reverse(),
    }
  }, [data, school, teachers, contacts, today])

  const hasTeams = !!view && (view.stars.length > 1 || view.lms.teams.length > 0)

  const visitUrl = date => `/schools/visit?school=${encodeURIComponent(school)}${date ? `&date=${date}` : ''}`

  return (
    <section className="bg-white rounded-xl shadow-sm border border-gray-200 p-4 sm:p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold text-gray-800">⭐ מצב בית הספר</h2>
        <div className="flex flex-wrap gap-2">
          {hasTeams && (
            <button type="button" onClick={() => setShowTeams(v => !v)} aria-expanded={showTeams}
              className={`px-3 py-1.5 border rounded-lg text-sm text-gray-700 hover:bg-gray-50 ${showTeams ? 'bg-gray-100' : ''}`}>
              🏆 מצב הנבחרות {showTeams ? '▲' : '▼'}
            </button>
          )}
          <Link to="/compare" className="px-3 py-1.5 border rounded-lg text-sm text-gray-700 hover:bg-gray-50">השוואה בין בתי ספר</Link>
          <Link to={visitUrl()} className="px-3 py-1.5 bg-blue-600 text-white rounded-lg text-sm hover:bg-blue-700">📝 בדיקת דופק</Link>
        </div>
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}
      {!error && !view && <p className="text-sm text-gray-500">טוען ציונים…</p>}
      {hasTeams && showTeams && (
        <div className="border border-gray-200 rounded-lg p-3 space-y-4">
          {view.stars.length > 1 && <TeamStars stars={view.stars} before={view.starsBefore} />}
          {view.lms.teams.length > 0 && (
            <div>
              <h3 className="text-sm font-semibold text-gray-700 mb-1">
                נבחרות במערכת הלמידה · נכון ל-{formatDay(view.lms.date)}
                {view.lms.usageDate && ` · נתוני שימוש מ-${formatDay(view.lms.usageDate)}`}
              </h3>
              <ul className="text-sm divide-y divide-gray-100">
                {view.lms.teams.map(t => (
                  <li key={t.number} className="py-1 flex flex-wrap gap-x-3 text-gray-700">
                    <span className="font-medium">נבחרת {t.number} בגאיה · {t.label}{t.teamName && ` · ${t.teamName}`}</span>
                    <span>{PACE_STATUS[t.status]}{t.unitsBehind > 0 && ` (${t.unitsBehind} יח׳)`}</span>
                    <span className="text-gray-500">
                      קצב {t.pace ?? '—'} · שימוש {t.scope ?? '—'} · השלמה {t.completion ?? '—'} · הגשות {t.submission ?? '—'} · עומק {t.depth ?? '—'} · {t.students} תלמידים
                    </span>
                    {t.videos !== null && (
                      <span className="text-gray-500">
                        {t.videos} מתוך {t.videosTotal} סרטונים{t.seconds !== null && ` · ${t.seconds} שנ׳ בדף`} (ממוצע לתלמיד, בלי השליש התחתון)
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
      {view && (
        <>
          <RadarChart series={[
            { label: 'עכשיו', scores: view.now, ...SERIES_STYLES[0] },
            ...(view.before ? [{ label: 'הביקור הקודם', scores: view.before, ...SERIES_STYLES[1] }] : []),
            { label: 'ממוצע בתי הספר שלי', scores: view.average, ...SERIES_STYLES[2] },
          ]} />
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-gray-500 border-b">
                  <th className="text-right font-normal py-1 px-1">פינה</th>
                  <th className="font-normal px-1">עכשיו</th>
                  <th className="font-normal px-1">קודם</th>
                  <th className="font-normal px-1">ממוצע</th>
                  <th className="text-right font-normal px-1">נכון ל</th>
                </tr>
              </thead>
              <tbody>
                {AXES.map(a => {
                  const score = view.now[a.key]
                  return (
                    <tr key={a.key} className="border-b border-gray-100">
                      <td className="py-1.5 px-1 text-gray-800">{a.label}</td>
                      <td className="px-1 text-center font-semibold">{score.value ?? <span className="font-normal text-gray-400">אין נתון</span>}</td>
                      <td className="px-1 text-center text-gray-500">{view.before?.[a.key].value ?? '—'}</td>
                      <td className="px-1 text-center text-gray-500">{view.average[a.key].value ?? '—'}</td>
                      <td className="px-1 text-gray-500 whitespace-nowrap">
                        {formatDay(score.date)}
                        {isStale(score.date, today) && <span className="mr-1 text-xs px-1.5 rounded bg-amber-100 text-amber-800">ישן</span>}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          {view.days.length > 0 && (
            <p className="text-sm text-gray-600">
              ביקורים (לחיצה לעריכה):{' '}
              {view.days.map(d => <Link key={d} to={visitUrl(d)} className="text-blue-600 hover:underline ml-3">{formatDay(d)}</Link>)}
            </p>
          )}
        </>
      )}
    </section>
  )
}
