import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { supabase } from '../lib/supabase.js'
import { isAdminRow, isMyTeacher, isTaskDone, loadTaskColumns, TASK_SOURCE_LABEL } from '../lib/teachers.js'
import { fetchAdminTasks, setAdminTaskDone } from '../lib/adminTasks.js'
import { interactionIcon, typeLabel } from '../lib/interactions.js'
import { loadMondayDay, MONDAY_STATUSES } from '../lib/mondayDays.js'
import { loadSchoolProgress, loadTeamProgress, buildProgress, withSubmissions } from '../lib/schoolProgress.js'
import { RoleColumn } from '../components/ProgressBars.jsx'
import TeamProgress from '../components/TeamProgress.jsx'
import SchoolScoreCard from '../components/SchoolScoreCard.jsx'
import SubmissionsCard from '../components/SubmissionsCard.jsx'
import { currentUnit } from '../lib/schoolScores.js'
import { resolveSchedule, israelDate } from '../lib/programSchedule.js'
import { loadScheduleOverrides, loadTeamMetrics } from '../lib/visits.js'
import { loadSchoolLocation, saveSchoolLocation, clearSchoolLocation, mapsPinUrl, wazeNavUrl } from '../lib/schoolLocations.js'
import { allSchools, teacherSchools, teamsInSchool, studentCount, formatTeam } from '../lib/teams.js'
import {
  schoolTeachers, similarSchoolNames, openTeacherTasks, closeTeacherTask, adminTasksForSchool, TASK_SOURCE,
  loadInteractions, buildHistory, storedSummary, generateHistorySummary, historyText,
  buildNotes, storedNote, generateNoteSummary, NOTE_SOURCE,
} from '../lib/schools.js'

// One school on one screen: its teachers and their teams, the dashboard tasks they
// haven't done, their open small tasks (and the admin's tasks about them), and the
// meeting history. Reads existing data only — see lib/schools.js.

const HISTORY_PAGE = 10
const NOTES_PAGE = 8

// Sticky-note colors, cycled; the slight tilt alternates.
const NOTE_COLORS = [
  'bg-yellow-200', 'bg-pink-200', 'bg-sky-200', 'bg-green-200', 'bg-orange-200', 'bg-purple-200',
]
const NOTE_TILTS = ['rotate-1', '-rotate-1', '-rotate-2', 'rotate-2']

function formatDate(iso) {
  return iso ? new Date(iso).toLocaleDateString('he-IL', { day: '2-digit', month: '2-digit', year: '2-digit' }) : ''
}

async function loadBase() {
  const [contactsRes, taskColumns] = await Promise.all([
    supabase.from('contacts').select('*').order('name', { ascending: true }),
    loadTaskColumns(supabase),
  ])
  if (contactsRes.error) throw contactsRes.error
  const contacts = contactsRes.data || []
  const adminId = contacts.find(isAdminRow)?.id
  const adminTasks = await fetchAdminTasks(adminId)
  return { contacts, taskColumns, adminTasks }
}

export default function Schools() {
  const [searchParams, setSearchParams] = useSearchParams()
  const school = searchParams.get('school') || ''
  const [base, setBase] = useState(null) // { contacts, taskColumns, adminTasks }
  const [baseError, setBaseError] = useState('')
  const [showAll, setShowAll] = useState(false)
  // Interactions of the selected school's teachers, tagged with the school they were loaded for.
  const [loaded, setLoaded] = useState({ school: null, rows: [], error: '' })
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let cancelled = false
    loadBase()
      .then(data => { if (!cancelled) setBase(data) })
      .catch(err => { console.error('Error loading schools page:', err); if (!cancelled) setBaseError(err.message) })
    return () => { cancelled = true }
  }, [reloadKey])

  const contacts = useMemo(() => base?.contacts || [], [base])
  const pool = useMemo(
    () => contacts.filter(c => !isAdminRow(c) && (showAll || isMyTeacher(c))),
    [contacts, showAll]
  )
  const schools = useMemo(() => allSchools(pool), [pool])
  const similar = useMemo(() => similarSchoolNames(schools), [schools])
  const teachers = useMemo(() => (school ? schoolTeachers(pool, school) : []), [pool, school])
  const teacherIdsKey = teachers.map(t => t.id).join(',')

  useEffect(() => {
    if (!school || !teacherIdsKey) return
    let cancelled = false
    loadInteractions(teacherIdsKey.split(','))
      .then(rows => { if (!cancelled) setLoaded({ school, rows, error: '' }) })
      .catch(err => {
        console.error('Error loading school interactions:', err)
        if (!cancelled) setLoaded({ school, rows: [], error: err.message })
      })
    return () => { cancelled = true }
  }, [school, teacherIdsKey, reloadKey])

  const rowsReady = loaded.school === school
  const rows = useMemo(() => (rowsReady ? loaded.rows : []), [rowsReady, loaded])

  function pickSchool(value) {
    setSearchParams(value ? { school: value } : {})
  }

  if (baseError) return <p className="text-center py-12 text-red-600">שגיאה בטעינה: {baseError}</p>
  if (!base) return <div className="flex items-center justify-center h-64 text-gray-500">טוען...</div>

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-4 sm:p-6 space-y-3">
        <h1 className="text-2xl font-bold text-gray-800">🏫 בתי ספר</h1>
        <select value={school} onChange={e => pickSchool(e.target.value)}
          className="w-full sm:w-96 px-3 py-2 border rounded-lg bg-white outline-none focus:ring-2 focus:ring-blue-500">
          <option value="">בחר בית ספר…</option>
          {school && !schools.includes(school) && <option value={school}>{school}</option>}
          {schools.map(s => <option key={s} value={s}>{s}</option>)}
        </select>
        <label className="flex items-center gap-2 text-sm text-gray-600">
          <input type="checkbox" checked={showAll} onChange={e => setShowAll(e.target.checked)} className="w-4 h-4" />
          כולל אנשי קשר שאינם המורים שלי
        </label>
        {similar.length > 0 && (
          <div className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-3">
            <p className="font-medium">ייתכן שאותו בית ספר כתוב בכמה צורות — כדאי לאחד את הכתיב בכרטיסי המורים:</p>
            <ul className="list-disc pr-5 mt-1">
              {similar.map(names => <li key={names.join('|')}>{names.join(' / ')}</li>)}
            </ul>
          </div>
        )}
      </div>

      {!school ? (
        <>
          <SubmissionsCard key="all-schools" pool={pool} schools={schools} />
          <p className="text-center text-gray-500 py-8">בחר בית ספר מהרשימה כדי לראות את המורים, המשימות והפגישות שלו.</p>
        </>
      ) : teachers.length === 0 ? (
        <p className="text-center text-gray-500 py-8">לא נמצאו מורים בבית הספר הזה{showAll ? '' : ' (נסה לסמן "כולל אנשי קשר שאינם המורים שלי")'}.</p>
      ) : (
        <>
          <SchoolScoreCard key={`score-${school}`} school={school} teachers={teachers} contacts={contacts} />
          <ProgressBanner key={`progress-${school}`} school={school} teachers={teachers} />
          <TeachersSection school={school} teachers={teachers} />
          <MondayDaySection key={`monday-${school}`} school={school} />
          <LocationSection key={`loc-${school}`} school={school} />
          <MainTasksSection teachers={teachers} taskColumns={base.taskColumns} />
          {!rowsReady ? (
            <p className="text-center text-gray-500 py-6">טוען משימות ופגישות…</p>
          ) : loaded.error ? (
            <p className="text-center text-red-600 py-6">שגיאה בטעינת היומנים: {loaded.error}</p>
          ) : (
            <>
              <SmallTasksSection
                school={school}
                teachers={teachers}
                pool={pool}
                rows={rows}
                adminTasks={base.adminTasks}
                onChanged={() => setReloadKey(k => k + 1)}
              />
              <NotesSection key={`notes-${school}`} rows={rows} school={school} contacts={contacts} pool={pool} />
              <HistorySection key={school} school={school} rows={rows} contacts={contacts} pool={pool} />
            </>
          )}
        </>
      )}
    </div>
  )
}

function Card({ title, aside, children }) {
  return (
    <section className="bg-white rounded-xl shadow-sm border border-gray-200 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <h2 className="text-lg font-semibold text-gray-800">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  )
}

// ─── באנר התקדמות בתוכנית האתגרים (3D Center) ───────────────────────────────

function formatAsOf(iso) {
  if (!iso) return ''
  return new Date(iso).toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

function ProgressBanner({ school, teachers }) {
  const [rows, setRows] = useState(undefined) // undefined = loading
  const [error, setError] = useState('')
  // Students are what matters most; the choice is remembered per browser.
  const [role, setRole] = useState(() => {
    try { return localStorage.getItem('progressRole') === 'teachers' ? 'teachers' : 'students' } catch { return 'students' }
  })
  function pickRole(value) {
    setRole(value)
    try { localStorage.setItem('progressRole', value) } catch { /* private mode */ }
  }

  const [open, setOpen] = useState(false)
  // The program's target dates, to mark the unit students should be on now. Without them nothing is marked.
  const [schedule, setSchedule] = useState(null)
  useEffect(() => {
    let cancelled = false
    loadScheduleOverrides()
      .then(o => { if (!cancelled) setSchedule(resolveSchedule(o)) })
      .catch(err => console.error('Error loading program schedule:', err))
    return () => { cancelled = true }
  }, [])
  const [teamRows, setTeamRows] = useState([])
  const [teamError, setTeamError] = useState('')
  const [view, setView] = useState(() => {
    try { return localStorage.getItem('progressView') === 'teams' ? 'teams' : 'school' } catch { return 'school' }
  })
  function pickView(value) {
    setView(value)
    try { localStorage.setItem('progressView', value) } catch { /* private mode */ }
  }

  useEffect(() => {
    let cancelled = false
    loadTeamProgress(school)
      .then(r => { if (!cancelled) setTeamRows(r) })
      .catch(err => { console.error('Error loading team progress:', err); if (!cancelled) setTeamError(err.message) })
    return () => { cancelled = true }
  }, [school])

  useEffect(() => {
    let cancelled = false
    loadSchoolProgress(school)
      .then(r => { if (!cancelled) setRows(r) })
      .catch(err => { if (!cancelled) { setRows([]); setError(err.message) } })
    return () => { cancelled = true }
  }, [school])

  const totals = useMemo(() => ({
    students: teachers.reduce((n, t) => n + teamsInSchool(t, school).reduce((m, team) => m + studentCount(team), 0), 0),
    teachers: teachers.length,
  }), [teachers, school])
  // Challenge 1, unit 06 shows submissions (see withSubmissions).
  const [metrics, setMetrics] = useState([])
  useEffect(() => {
    let cancelled = false
    loadTeamMetrics(school)
      .then(m => { if (!cancelled) setMetrics(m) })
      .catch(err => console.error('Error loading submissions:', err))
    return () => { cancelled = true }
  }, [school])
  const schoolRows = useMemo(() => (rows ? withSubmissions(rows, metrics) : rows), [rows, metrics])
  const unitRows = useMemo(() => withSubmissions(teamRows, metrics), [teamRows, metrics])
  const progress = useMemo(() => (schoolRows ? buildProgress(schoolRows, totals) : null), [schoolRows, totals])

  if (rows === undefined) return null
  if (error) return <p className="text-sm text-red-600">{error}</p>
  if (rows.length === 0) return null
  const [current, ...older] = progress.challenges
  const showTeams = view === 'teams' && teamRows.length > 0
  const unitNow = name => (role === 'students' && schedule ? currentUnit(schoolRows, schedule, name, israelDate()) : null)

  return (
    <section className="bg-gradient-to-l from-blue-50 to-white rounded-xl shadow-sm border border-blue-200 p-4 sm:p-6 space-y-4">
      <h2 className="text-lg font-semibold text-gray-800">
        <button type="button" onClick={() => setOpen(v => !v)} aria-expanded={open}
          className="w-full flex flex-wrap items-center justify-between gap-2 text-right cursor-pointer">
          <span>🚀 התקדמות במערכת למידה: {current.name}</span>
          <span className="text-xs font-normal text-gray-500">הנתונים נשאבו: {formatAsOf(progress.asOf)} {open ? '▲' : '▼'}</span>
        </button>
      </h2>
      {open && (<>
      <div className="flex flex-wrap gap-3">
        <Toggle value={role} onPick={pickRole} options={[['students', '🎓 תלמידים'], ['teachers', '👩‍🏫 מורים']]} />
        {teamRows.length > 0 && (
          <Toggle value={view} onPick={pickView} options={[['school', '🏫 לפי בית ספר'], ['teams', '🏆 לפי נבחרת']]} />
        )}
      </div>
      {teamError && <p className="text-sm text-red-600">שגיאה בטעינת הנתונים לפי נבחרת: {teamError}</p>}
      {showTeams ? <TeamProgress rows={unitRows} teachers={teachers} school={school} role={role} schedule={schedule} /> : (<>
      <RoleColumn title={role === 'students' ? '🎓 תלמידים' : '👩‍🏫 מורים'} data={current[role]} total={totals[role]} current={unitNow(current.name)}
        totalNote={role === 'teachers' ? `${totals.teachers} מורים`
          : totals.students > 0 ? `${totals.students} תלמידים בנבחרות` : 'לא הוזן מספר תלמידים בנבחרות'} />
      <p className="text-xs text-gray-400">האחוזים מחושבים מתוך סך התלמידים/המורים של בית הספר (לא מתוך "רשומים"). הקו האפור = 33%; ירוק = עבר 33%. קו שחור עם תאריך = הערך בסנכרון קודם (אדום = הערך ירד).</p>
      {older.map(c => (
        <details key={c.name} className="border-t border-gray-200 pt-3">
          <summary className="cursor-pointer text-sm font-medium text-gray-700">
            {c.name}
            {c.students?.summary && <span className="font-normal text-gray-500"> · תלמידים: {c.students.summary.entered}{c.students.summary.percent !== null && ` (${c.students.summary.percent}%)`}</span>}
            {c.teachers?.summary && <span className="font-normal text-gray-500"> · מורים: {c.teachers.summary.entered} מתוך {totals.teachers}</span>}
          </summary>
          <div className="mt-3">
            <RoleColumn title={role === 'students' ? '🎓 תלמידים' : '👩‍🏫 מורים'} data={c[role]} total={totals[role]} current={unitNow(c.name)}
              totalNote={role === 'students' ? `${totals.students} תלמידים` : `${totals.teachers} מורים`} />
          </div>
        </details>
      ))}
      </>)}
      </>)}
    </section>
  )
}

function Toggle({ value, onPick, options }) {
  return (
    <div className="inline-flex rounded-lg border border-blue-200 bg-white p-0.5 text-sm">
      {options.map(([option, label]) => (
        <button key={option} onClick={() => onPick(option)}
          className={`px-4 py-1.5 rounded-md ${value === option ? 'bg-blue-600 text-white' : 'text-gray-600 hover:bg-gray-50'}`}>
          {label}
        </button>
      ))}
    </div>
  )
}

// ─── א. Teachers ────────────────────────────────────────────────────────────

function TeachersSection({ school, teachers }) {
  const teamCount = teachers.reduce((n, t) => n + teamsInSchool(t, school).length, 0)
  const students = teachers.reduce((n, t) => n + teamsInSchool(t, school).reduce((m, team) => m + studentCount(team), 0), 0)
  return (
    <Card
      title={`👩‍🏫 מורי בית הספר (${teachers.length})`}
      aside={
        <div className="flex gap-2 text-sm">
          <span className="px-3 py-1 rounded-full bg-amber-50 text-amber-800 border border-amber-200">🏆 {teamCount} נבחרות</span>
          <span className="px-3 py-1 rounded-full bg-blue-50 text-blue-800 border border-blue-200">🎓 {students} תלמידים</span>
        </div>
      }
    >
      <ul className="divide-y divide-gray-100">
        {teachers.map(t => {
          const teams = teamsInSchool(t, school)
          const otherSchools = teacherSchools(t).filter(s => s !== school)
          return (
            <li key={t.id} className="py-3 flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-4">
              <div className="flex items-center gap-2 sm:w-56 shrink-0">
                <Link to={`/contacts/${t.id}`} className="font-medium text-blue-700 hover:underline">{t.name}</Link>
              </div>
              {t.phone && (
                <a href={`tel:${t.phone}`} dir="ltr" className="text-sm text-gray-600 hover:text-blue-600 sm:w-32 shrink-0 text-right">{t.phone}</a>
              )}
              <div className="flex flex-wrap items-center gap-1.5">
                {teams.length === 0
                  ? <span className="text-xs text-gray-400">אין נבחרות</span>
                  : teams.map((team, i) => (
                    <span key={i} className="px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-xs text-amber-800">{formatTeam(team)}</span>
                  ))}
                {otherSchools.length > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-purple-50 border border-purple-200 text-xs text-purple-700">
                    {t.gender === 'male' ? 'מלמד' : 'מלמדת'} גם ב{otherSchools.join(', ')}
                  </span>
                )}
              </div>
            </li>
          )
        })}
      </ul>
    </Card>
  )
}

// ─── יום מאנדיי: תאריך הביקור של בית הספר במשרדי מאנדיי + סטטוס ────────────────

function MondayDaySection({ school }) {
  const [row, setRow] = useState(undefined) // undefined = loading, null = none synced
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    loadMondayDay(school)
      .then(r => { if (!cancelled) setRow(r) })
      .catch(err => { if (!cancelled) { setRow(null); setError(err.message) } })
    return () => { cancelled = true }
  }, [school])

  const statusLabel = MONDAY_STATUSES.find(s => s.value === row?.status)?.label
  const statusColor = { approved: 'bg-green-100 text-green-800', pending: 'bg-amber-100 text-amber-800', problem: 'bg-red-100 text-red-800', text: 'bg-gray-100 text-gray-700' }[row?.status]

  return (
    <Card title="🗓️ יום מאנדיי" aside={<span className="text-xs text-gray-400">מסונכרן מהבורד — לקריאה בלבד</span>}>
      {row === undefined ? (
        <p className="text-sm text-gray-400">טוען…</p>
      ) : !row ? (
        <p className="text-sm text-gray-500">לא נמצא יום מאנדיי לבית הספר בבורד.</p>
      ) : (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <span className="font-medium text-gray-800">{row.day_date ? new Date(row.day_date).toLocaleDateString('he-IL') : 'ללא תאריך'}</span>
            <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${statusColor}`}>{statusLabel}</span>
          </div>
          {row.note && <p className="text-sm text-gray-600">{row.note}</p>}
        </div>
      )}
      {error && <p className="text-sm text-red-600 mt-2">{error}</p>}
    </Card>
  )
}

// ─── מיקום: קישור Google Maps → קואורדינטות (חישוב ק"מ לנסיעות) ──────────────

function LocationSection({ school }) {
  const [loc, setLoc] = useState(undefined) // undefined = loading, null = none saved
  const [error, setError] = useState('')
  const [link, setLink] = useState('')
  const [busy, setBusy] = useState(false)
  const [editing, setEditing] = useState(false)

  useEffect(() => {
    let cancelled = false
    loadSchoolLocation(school)
      .then(row => { if (!cancelled) setLoc(row) })
      .catch(err => { if (!cancelled) { setLoc(null); setError(err.message) } })
    return () => { cancelled = true }
  }, [school])

  async function save() {
    if (!link.trim() || busy) return
    setBusy(true)
    setError('')
    try {
      setLoc(await saveSchoolLocation(school, link.trim()))
      setLink('')
      setEditing(false)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  function cancelEdit() {
    setEditing(false)
    setLink('')
    setError('')
  }

  async function remove() {
    if (busy || !window.confirm('למחוק את המיקום של בית הספר?')) return
    setBusy(true)
    try {
      await clearSchoolLocation(school)
      setLoc(null)
      setEditing(false)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card title="📍 מיקום בית הספר">
      {loc === undefined ? (
        <p className="text-sm text-gray-400">טוען…</p>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            {loc ? (
              <>
                <span className="text-gray-800 font-medium">{loc.label || 'מיקום שמור'}</span>
                <span dir="ltr" className="text-gray-500">{loc.lat.toFixed(5)}, {loc.lng.toFixed(5)}</span>
                <a href={mapsPinUrl(loc)} target="_blank" rel="noreferrer" className="text-blue-600 hover:underline">פתח במפות</a>
                <a href={wazeNavUrl(loc)} target="_blank" rel="noreferrer" className="text-blue-600 hover:underline">פתח ב-Waze</a>
              </>
            ) : (
              <span className="text-gray-500">לא הוגדר מיקום</span>
            )}
            {!editing && (
              <button onClick={() => setEditing(true)} className="text-blue-600 hover:underline mr-auto">לעריכה</button>
            )}
          </div>
          {editing && (
            <>
              <div className="flex flex-col sm:flex-row gap-2">
                <input value={link} onChange={e => setLink(e.target.value)} dir="ltr" autoFocus
                  onKeyDown={e => e.key === 'Enter' && save()}
                  placeholder="הדבק קישור שיתוף מ-Google Maps (https://maps.app.goo.gl/…)"
                  className="flex-1 px-3 py-2 border rounded-lg outline-none focus:ring-2 focus:ring-blue-500 text-sm" />
                <button onClick={save} disabled={busy || !link.trim()}
                  className="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm disabled:opacity-50">
                  {busy ? 'שומר…' : loc ? 'עדכן מיקום' : 'שמור מיקום'}
                </button>
              </div>
              <div className="flex items-center gap-3 text-sm">
                <button onClick={cancelEdit} disabled={busy} className="text-gray-600 hover:underline">ביטול</button>
                {loc && (
                  <button onClick={remove} disabled={busy} className="text-red-600 hover:underline mr-auto">מחק מיקום</button>
                )}
              </div>
            </>
          )}
          {error && <p className="text-sm text-red-600">{error}</p>}
        </div>
      )}
    </Card>
  )
}

// ─── ב. Main (dashboard) tasks not done ─────────────────────────────────────

function MainTasksSection({ teachers, taskColumns }) {
  const withOpen = teachers
    .map(t => ({ teacher: t, open: taskColumns.filter(col => !isTaskDone(t, col)) }))
    .filter(x => x.open.length > 0)
  const allDone = teachers.filter(t => !withOpen.some(x => x.teacher.id === t.id))
  return (
    <Card title="📋 משימות ראשיות שלא בוצעו">
      {taskColumns.length === 0 ? (
        <p className="text-sm text-gray-500">אין עמודות משימה בדשבורד</p>
      ) : (
        <div className="space-y-3">
          {withOpen.length === 0 && <p className="text-sm text-green-700">כל המורים השלימו את כל המשימות הראשיות 🎉</p>}
          {withOpen.map(({ teacher, open }) => (
            <div key={teacher.id} className="flex flex-col sm:flex-row sm:items-start gap-1 sm:gap-4">
              <Link to={`/contacts/${teacher.id}`} className="font-medium text-gray-800 hover:text-blue-700 sm:w-56 shrink-0">
                {teacher.name}
              </Link>
              <div className="flex flex-wrap gap-1.5">
                {open.map(col => (
                  <span key={col.key} title={TASK_SOURCE_LABEL[col.taskSource] || ''}
                    className={`px-2 py-0.5 rounded-full text-xs border ${
                      col.taskSource === 'monday' ? 'bg-orange-50 border-orange-200 text-orange-800' : 'bg-purple-50 border-purple-200 text-purple-800'
                    }`}>
                    {col.label}
                  </span>
                ))}
              </div>
            </div>
          ))}
          {allDone.length > 0 && withOpen.length > 0 && (
            <p className="text-sm text-green-700 pt-2 border-t border-gray-100">✅ הכול הושלם: {allDone.map(t => t.name).join(', ')}</p>
          )}
        </div>
      )}
    </Card>
  )
}

// ─── ג. Small open tasks ────────────────────────────────────────────────────

function SmallTasksSection({ school, teachers, pool, rows, adminTasks, onChanged }) {
  const [closing, setClosing] = useState(null) // task key being closed
  const [closedKeys, setClosedKeys] = useState(() => new Set())
  const teacherById = Object.fromEntries(teachers.map(t => [t.id, t]))

  const teacherTasks = openTeacherTasks(rows).filter(t => !closedKeys.has(t.key))
  const adminItems = adminTasksForSchool(adminTasks, { school, teachers, allTeachers: pool })
    .filter(x => !closedKeys.has(x.task.key))

  async function close(key, run) {
    if (closing) return
    setClosing(key)
    try {
      await run()
      setClosedKeys(prev => new Set(prev).add(key))
      onChanged()
    } catch (err) {
      alert('שגיאה בסגירת המשימה: ' + err.message)
    } finally {
      setClosing(null)
    }
  }

  const renderTask = ({ key, text, who, date, due, source, note, onClose }) => (
    <li key={key} className="flex items-start gap-2 p-2 rounded-lg bg-gray-50">
      <input type="checkbox" checked={false} disabled={closing !== null} onChange={onClose}
        className="w-4 h-4 mt-1 shrink-0" title="סמן כבוצע" />
      <div className="flex-1 min-w-0">
        <p className={`text-sm ${closing === key ? 'text-gray-400' : 'text-gray-800'}`}>{text}</p>
        <p className="text-xs text-gray-500 mt-0.5">
          {who} · {formatDate(date)} · {TASK_SOURCE[source].icon} {TASK_SOURCE[source].label}
          {due && <> · 📅 יעד: {formatDate(due)}</>}
          {note && <span className="text-gray-400"> · {note}</span>}
        </p>
      </div>
    </li>
  )

  return (
    <Card title="📝 משימות קטנות פתוחות">
      <div className="grid lg:grid-cols-2 gap-4">
        <div>
          <h3 className="text-sm font-medium text-gray-700 mb-2">משימות של המורים ({teacherTasks.length})</h3>
          {teacherTasks.length === 0 ? <p className="text-sm text-gray-400">אין משימות פתוחות</p> : (
            <ul className="space-y-1.5">
              {teacherTasks.map(t => renderTask({
                key: t.key,
                text: t.text,
                who: t.teacherIds.map(id => teacherById[id]?.name).filter(Boolean).join(', '),
                date: t.created_at,
                due: t.due_date,
                source: t.source,
                onClose: () => close(t.key, () => closeTeacherTask(t)),
              }))}
            </ul>
          )}
        </div>
        <div>
          <h3 className="text-sm font-medium text-gray-700 mb-2">משימות של מנהל המערכת ({adminItems.length})</h3>
          {adminItems.length === 0 ? <p className="text-sm text-gray-400">אין משימות פתוחות שקשורות לבית הספר</p> : (
            <ul className="space-y-1.5">
              {adminItems.map(({ task, teacherNames, matchedBy, source }) => renderTask({
                key: task.key,
                text: task.text,
                who: `מנהל המערכת${teacherNames.length ? ` (${teacherNames.join(', ')})` : ''}`,
                date: task.created_at,
                due: task.due_date,
                source,
                note: matchedBy === 'text' ? 'שויכה לפי הטקסט' : null,
                onClose: () => close(task.key, () => setAdminTaskDone(task, true)),
              }))}
            </ul>
          )}
        </div>
      </div>
    </Card>
  )
}

// ─── ד. Meeting history ─────────────────────────────────────────────────────

function HistorySection({ school, rows, contacts, pool }) {
  const [visible, setVisible] = useState(HISTORY_PAGE)
  const [expanded, setExpanded] = useState(() => new Set())
  const [generated, setGenerated] = useState({}) // item key → summary | { error }
  const inFlight = useRef(new Set())

  const contactsById = useMemo(() => Object.fromEntries(contacts.map(c => [c.id, c])), [contacts])
  const contactsByName = useMemo(() => Object.fromEntries(pool.map(c => [c.name, c])), [pool])
  const items = useMemo(
    () => buildHistory(rows, { school, contactsById, contactsByName }),
    [rows, school, contactsById, contactsByName]
  )
  const shown = useMemo(() => items.slice(0, visible), [items, visible])

  // Missing short summaries of the entries on screen are generated one at a time and
  // stored on the record (lib/schools.js generateHistorySummary), so the next visit
  // reads them instead of asking the AI again.
  useEffect(() => {
    const missing = shown.filter(item => storedSummary(item) === null && !inFlight.current.has(item.key))
    if (missing.length === 0) return
    missing.forEach(item => inFlight.current.add(item.key))
    ;(async () => {
      for (const item of missing) {
        try {
          const summary = await generateHistorySummary(item)
          setGenerated(prev => ({ ...prev, [item.key]: summary }))
        } catch (err) {
          console.error('[history summary]', err)
          setGenerated(prev => ({ ...prev, [item.key]: { error: err.message } }))
        }
      }
    })()
  }, [shown])

  function toggle(key) {
    setExpanded(prev => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  return (
    <Card title="🤝 היסטוריית פגישות" aside={<span className="text-sm text-gray-500">{items.length} רשומות</span>}>
      {items.length === 0 ? (
        <p className="text-sm text-gray-500">אין עדיין פגישות, שיחות או התכתבויות מתועדות</p>
      ) : (
        <>
          <ul className="space-y-2">
            {shown.map(item => {
              const [first] = item.rows
              const names = item.teacherIds.map(id => contactsById[id]?.name).filter(Boolean)
              const stored = storedSummary(item)
              const gen = generated[item.key]
              const summary = stored ?? (typeof gen === 'string' ? gen : null)
              const isOpen = expanded.has(item.key)
              return (
                <li key={item.key} className="rounded-lg bg-gray-50 overflow-hidden">
                  <button onClick={() => toggle(item.key)} className="w-full text-right p-3 hover:bg-gray-100">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm">
                      <span className="text-lg" title={typeLabel(first.type)}>{interactionIcon(first)}</span>
                      <span className="font-medium text-gray-800">{formatDate(item.date)}</span>
                      <span className="text-gray-500">{typeLabel(first.type)}</span>
                      <span className="text-gray-700">· עם {names.length ? names.join(', ') : 'בית הספר'}</span>
                      <span className={`mr-auto text-xs text-gray-400 transition-transform ${isOpen ? '-rotate-90' : ''}`}>◀</span>
                    </div>
                    <p className={`text-sm text-gray-600 mt-1 whitespace-pre-wrap ${isOpen ? '' : 'line-clamp-3'}`}>
                      {summary !== null
                        ? (summary || <span className="text-gray-400">(ללא תיעוד)</span>)
                        : gen?.error
                          ? <span className="text-red-500">לא ניתן היה ליצור סיכום ({gen.error})</span>
                          : <span className="text-gray-400">⏳ מכין סיכום…</span>}
                    </p>
                  </button>
                  {isOpen && (
                    <div className="px-3 pb-3 border-t border-gray-200 pt-2">
                      <p className="text-xs font-medium text-gray-500 mb-1">התוכן המלא:</p>
                      <p className="text-sm text-gray-700 whitespace-pre-wrap">{historyText(item) || 'אין תוכן כתוב'}</p>
                      <div className="flex flex-wrap gap-3 mt-2 text-xs">
                        {item.teacherIds.map(id => contactsById[id] && (
                          <Link key={id} to={`/contacts/${id}`} className="text-blue-600 hover:underline">לכרטיס של {contactsById[id].name}</Link>
                        ))}
                      </div>
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
          {items.length > visible && (
            <button onClick={() => setVisible(v => v + HISTORY_PAGE)}
              className="mt-3 w-full py-2 rounded-lg border border-gray-200 text-sm text-blue-700 hover:bg-gray-50">
              הצג עוד ({items.length - visible} נוספות)
            </button>
          )}
        </>
      )}
    </Card>
  )
}

// ─── ה. Sticky notes: what we talked about since the last meeting ───────────

function NotesSection({ rows, school, contacts, pool }) {
  const [visible, setVisible] = useState(NOTES_PAGE)
  const [active, setActive] = useState(null) // note tapped open (touch screens have no hover)
  const [generated, setGenerated] = useState({})
  const inFlight = useRef(new Set())

  const contactsById = useMemo(() => Object.fromEntries(contacts.map(c => [c.id, c])), [contacts])
  const contactsByName = useMemo(() => Object.fromEntries(pool.map(c => [c.name, c])), [pool])
  const lastMeetingDate = useMemo(
    () => buildHistory(rows, { school, contactsById, contactsByName })[0]?.date || null,
    [rows, school, contactsById, contactsByName]
  )
  const notes = useMemo(() => buildNotes(rows, { contactsById, lastMeetingDate }), [rows, contactsById, lastMeetingDate])
  const shown = useMemo(() => notes.slice(0, visible), [notes, visible])

  useEffect(() => {
    const missing = shown.filter(n => storedNote(n) === null && !inFlight.current.has(n.key))
    if (missing.length === 0) return
    missing.forEach(n => inFlight.current.add(n.key))
    ;(async () => {
      for (const note of missing) {
        try {
          const summary = await generateNoteSummary(note)
          setGenerated(prev => ({ ...prev, [note.key]: summary }))
        } catch (err) {
          console.error('[note summary]', err)
          setGenerated(prev => ({ ...prev, [note.key]: { error: err.message } }))
        }
      }
    })()
  }, [shown])

  return (
    <Card
      title="🗒 על מה דיברנו לאחרונה"
      aside={<span className="text-sm text-gray-500">
        {lastMeetingDate ? `מאז הפגישה האחרונה (${formatDate(lastMeetingDate)})` : 'מאז תחילת ההתכתבות'}
      </span>}
    >
      {notes.length === 0 ? (
        <p className="text-sm text-gray-500">
          {lastMeetingDate ? 'לא היו שיחות או התכתבויות מאז הפגישה האחרונה' : 'אין עדיין שיחות או התכתבויות מתועדות'}
        </p>
      ) : (
        <>
          <ul className="grid grid-cols-2 lg:grid-cols-4 gap-4 p-2">
            {shown.map((note, i) => {
              const stored = storedNote(note)
              const gen = generated[note.key]
              const sentence = stored ?? (typeof gen === 'string' ? gen : null)
              const src = NOTE_SOURCE[note.source]
              return (
                <li key={note.key} onClick={() => setActive(a => (a === note.key ? null : note.key))}
                  className={`group relative min-h-28 p-3 pb-8 shadow-md cursor-pointer transition-transform hover:rotate-0 hover:scale-105 hover:z-10
                    ${NOTE_COLORS[i % NOTE_COLORS.length]} ${NOTE_TILTS[i % NOTE_TILTS.length]}`}>
                  <p className="text-sm text-gray-800 whitespace-pre-wrap">
                    {sentence !== null
                      ? sentence
                      : gen?.error
                        ? <span className="text-red-600">לא ניתן היה ליצור סיכום</span>
                        : <span className="text-gray-500">⏳ מכין סיכום…</span>}
                  </p>
                  <div className={`absolute inset-x-0 bottom-0 px-3 py-1 text-xs text-gray-700 bg-black/10
                    ${active === note.key ? 'block' : 'hidden group-hover:block'}`}>
                    {note.teacherName} · {formatDate(note.date)} · {src.icon} {src.label}
                  </div>
                </li>
              )
            })}
          </ul>
          {notes.length > visible && (
            <button onClick={() => setVisible(v => v + NOTES_PAGE)}
              className="mt-3 w-full py-2 rounded-lg border border-gray-200 text-sm text-blue-700 hover:bg-gray-50">
              הצג עוד ({notes.length - visible} נוספות)
            </button>
          )}
        </>
      )}
    </Card>
  )
}
