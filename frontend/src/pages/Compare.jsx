import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase.js'
import RadarChart from '../components/RadarChart.jsx'
import { AXES } from '../lib/visitQuestions.js'
import { israelDate } from '../lib/programSchedule.js'
import { isStale } from '../lib/schoolScores.js'
import { loadScoreData } from '../lib/visits.js'
import { mySchoolScores, formatDay, SERIES_STYLES } from '../lib/scoreViews.js'

const MAX_SELECTED = SERIES_STYLES.length

export default function Compare() {
  const [rows, setRows] = useState(null)
  const [error, setError] = useState('')
  const [sort, setSort] = useState({ key: 'school', ascending: true })
  const [selected, setSelected] = useState([])
  const today = israelDate()

  useEffect(() => {
    let cancelled = false
    Promise.all([supabase.from('contacts').select('*').order('name'), loadScoreData()])
      .then(([contacts, data]) => {
        if (contacts.error) throw contacts.error
        if (!cancelled) setRows(mySchoolScores(data, contacts.data, israelDate()))
      })
      .catch(err => { console.error('Error loading comparison:', err); if (!cancelled) setError(err.message) })
    return () => { cancelled = true }
  }, [])

  // Schools without data on the sorted axis stay at the bottom in both directions.
  const sorted = useMemo(() => [...(rows || [])].sort((a, b) => {
    const direction = sort.ascending ? 1 : -1
    if (sort.key === 'school') return direction * a.school.localeCompare(b.school, 'he')
    const x = a.scores[sort.key].value
    const y = b.scores[sort.key].value
    if (x === null || y === null) return (x === null) - (y === null)
    return direction * (x - y)
  }), [rows, sort])

  const toggle = school => setSelected(list =>
    list.includes(school) ? list.filter(s => s !== school) : list.length < MAX_SELECTED ? [...list, school] : list)
  const sortBy = key => setSort(s => ({ key, ascending: s.key === key ? !s.ascending : true }))
  const arrow = key => (sort.key === key ? (sort.ascending ? ' ▲' : ' ▼') : '')

  if (error) return <p className="text-center py-12 text-red-600">{error}</p>
  if (!rows) return <p className="text-center py-12 text-gray-500">טוען...</p>

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-4">
        <h1 className="text-2xl font-bold text-gray-800">⭐ השוואה בין בתי ספר</h1>
        <p className="text-sm text-gray-500">סמן עד {MAX_SELECTED} בתי ספר כדי להציג אותם על כוכב אחד. לחיצה על כותרת ממיינת. ציון בכתום = נתון ישן.</p>
      </div>

      {selected.length > 0 && (
        <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-4">
          <RadarChart series={selected.map((school, i) => ({
            label: school, scores: rows.find(r => r.school === school).scores, ...SERIES_STYLES[i],
          }))} />
        </div>
      )}

      <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-gray-600 border-b">
              <th className="p-2" />
              <th className="sticky right-0 z-10 bg-white text-right p-2"><button onClick={() => sortBy('school')}>בית ספר{arrow('school')}</button></th>
              {AXES.map(a => <th key={a.key} className="p-2"><button onClick={() => sortBy(a.key)} title={a.label}>{a.short}{arrow(a.key)}</button></th>)}
            </tr>
          </thead>
          <tbody>
            {sorted.map(r => (
              <tr key={r.school} className="border-b border-gray-100">
                <td className="p-2 text-center">
                  <input type="checkbox" className="w-4 h-4" aria-label={`הצג את ${r.school} בכוכב`}
                    checked={selected.includes(r.school)} disabled={!selected.includes(r.school) && selected.length >= MAX_SELECTED}
                    onChange={() => toggle(r.school)} />
                </td>
                {/* Stays in view while the scores scroll sideways. */}
                <td className="sticky right-0 z-10 bg-white p-2">
                  <div className="min-w-24 max-w-40 break-words">
                    <Link to={`/schools?school=${encodeURIComponent(r.school)}`} className="text-blue-700 hover:underline">{r.school}</Link>
                  </div>
                </td>
                {AXES.map(a => {
                  const score = r.scores[a.key]
                  return (
                    <td key={a.key} className={`p-2 text-center ${isStale(score.date, today) ? 'text-amber-700' : 'text-gray-800'}`}
                      title={score.date ? `נכון ל-${formatDay(score.date)}` : 'אין נתון'}>
                      {score.value ?? <span className="text-gray-300">—</span>}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
