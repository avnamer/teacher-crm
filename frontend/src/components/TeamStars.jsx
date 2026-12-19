import { Link } from 'react-router-dom'
import RadarChart from './RadarChart.jsx'
import { AXES } from '../lib/visitQuestions.js'
import { SERIES_STYLES } from '../lib/scoreViews.js'

const LMS_AXES = ['studentPace', 'studentScope', 'completion', 'submission', 'depth']
const label = key => AXES.find(a => a.key === key).short

// A star for each team of the school, under the school's own star. `stars` / `before` = teamStarScores().
export default function TeamStars({ stars, before }) {
  return (
    <div>
      <h3 className="text-sm font-semibold text-gray-700 mb-2">⭐ כוכב לכל נבחרת</h3>
      <div className="grid md:grid-cols-2 gap-3">
        {stars.map(star => {
          const previous = before?.find(s => s.key === star.key)
          return (
            <article key={star.key} className="border border-gray-200 rounded-xl p-3 space-y-2">
              <h4 className="font-semibold text-gray-800 break-words">{star.name}</h4>
              {star.schoolAverage && (
                <p role="note" className="text-xs bg-amber-50 border border-amber-300 rounded-lg p-2 text-amber-900">
                  ⚠️ שימו לב: הפינות שמגיעות ממערכת הלמידה ({LMS_AXES.map(label).join(', ')}) בכוכב הזה הן ממוצע של כל
                  בית הספר, ולא של הנבחרת. כדי לראות לפי נבחרת צריך לבחור לה מספר נבחרת בגאיה.{' '}
                  <Link to={`/contacts/${star.teacherId}`} className="underline">לדף המורה</Link>
                </p>
              )}
              <RadarChart series={[
                { label: 'עכשיו', scores: star.scores, ...SERIES_STYLES[0] },
                ...(previous ? [{ label: 'הביקור הקודם', scores: previous.scores, ...SERIES_STYLES[1] }] : []),
              ]} />
              <dl className="text-xs grid grid-cols-2 gap-x-3">
                {AXES.map(a => (
                  <div key={a.key} className="flex justify-between gap-1 border-b border-gray-100 py-0.5">
                    <dt className="text-gray-600">{a.short}</dt>
                    <dd className="font-semibold text-gray-800">
                      {star.scores[a.key].value ?? '—'}
                      {star.schoolAverage && LMS_AXES.includes(a.key) && <span className="font-normal text-amber-700"> (ממוצע)</span>}
                    </dd>
                  </div>
                ))}
              </dl>
            </article>
          )
        })}
      </div>
    </div>
  )
}
