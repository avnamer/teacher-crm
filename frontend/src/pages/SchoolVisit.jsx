import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { supabase } from '../lib/supabase.js'
import { isTaskDone, loadTaskColumns, setTaskDone } from '../lib/teachers.js'
import { STAGES, shownChallenges, resolveSchedule, israelDate, isPlausibleDate } from '../lib/programSchedule.js'
import {
  CREATION_QUESTIONS, ATMOSPHERE_QUESTION, SCALE_HINT, EQUIPMENT_QUESTIONS, EQUIPMENT_OPTIONS,
  STAGE_STATUSES, PACE_STATUS,
} from '../lib/visitQuestions.js'
import { teacherUnits, newestFirst, studentTeamScores } from '../lib/schoolScores.js'
import {
  ALL, isMulti, initialModel, setDiffer, closedStages, previousAnswers, formUnits, completeness, toRecords,
  baselineOf, dayChanged, visitContacts, teamsSignature, draftStatus,
} from '../lib/visitForm.js'
import { loadVisits, loadScheduleOverrides, loadTeamRows, loadTeamMetrics, ensureTeamIds, saveVisit } from '../lib/visits.js'

// The visit questionnaire ("בדיקת דופק", formerly "שבלונת ביקור") of one school on one date. Nothing is pre-selected, so it is
// clear what was asked this time; the previous answer is shown next to each question.

const draftKey = (school, date) => `visitDraft:${school}:${date}`
const readDraft = (school, date) => {
  try { return JSON.parse(localStorage.getItem(draftKey(school, date))) } catch { return null }
}
const writeDraft = (school, date, draft) => {
  try {
    if (draft) localStorage.setItem(draftKey(school, date), JSON.stringify(draft))
    else localStorage.removeItem(draftKey(school, date))
  } catch { /* private mode */ }
}
const shortDate = iso => `${Number(iso.slice(8))}.${Number(iso.slice(5, 7))}`
const fullDate = iso => `${shortDate(iso)}.${iso.slice(0, 4)}`

export default function SchoolVisit() {
  const [params, setParams] = useSearchParams()
  const school = params.get('school') || ''
  const urlDate = params.get('date')
  const date = urlDate || israelDate()
  // Bumped to load the form again from the saved records.
  const [version, setVersion] = useState(0)
  // The date goes into the URL, so a reload on another day opens the same visit and finds its draft.
  useEffect(() => {
    if (!urlDate) setParams({ school, date }, { replace: true })
  }, [urlDate, school, date, setParams])
  // What is in the date input while it is being typed (not applied until it is a plausible date).
  const [typed, setTyped] = useState(null)
  // A date that was left with unsaved answers.
  const [leftDraft, setLeftDraft] = useState(null)

  function pickDate(next) {
    // The input keeps what was typed until blur. Writing the old date back while the URL is still
    // catching up would reset the browser's digit buffer, so "15" would come out as "05".
    setTyped(next)
    if (!isPlausibleDate(next) || next === date) return
    if (next === leftDraft) setLeftDraft(null)
    else if (readDraft(school, date)) setLeftDraft(date)
    setParams({ school, date: next }, { replace: true })
  }

  return (
    <div className="max-w-2xl mx-auto space-y-4">
      <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-4 space-y-2">
        <Link to={`/schools?school=${encodeURIComponent(school)}`} className="text-sm text-blue-600 hover:underline">→ חזרה לבית הספר</Link>
        <h1 className="text-2xl font-bold text-gray-800">📝 בדיקת דופק · {school}</h1>
        <label className="flex items-center gap-2 text-sm text-gray-600">
          תאריך הביקור
          <input type="date" value={typed ?? date} min="2026-01-01" max="2028-12-31"
            onChange={e => pickDate(e.target.value)} onBlur={() => setTyped(null)}
            className="px-2 py-1 border rounded-lg" />
        </label>
        {leftDraft && leftDraft !== date && (
          <p role="status" className="text-sm bg-amber-50 border border-amber-200 rounded-lg p-2 text-amber-800">
            ⚠️ התשובות שמילאת בתאריך {fullDate(leftDraft)} לא נשמרו בביקור. הן לא עברו לתאריך החדש, אלא נשארו כטיוטה
            תחת {fullDate(leftDraft)}.{' '}
            <button type="button" className="underline" onClick={() => { pickDate(leftDraft); setTyped(null) }}>חזור לתאריך הזה</button>
          </p>
        )}
      </div>
      {school ? (
        <VisitForm key={`${school}|${date}|${version}`} school={school} date={date} focusTeacher={params.get('teacher')}
          onReload={() => setVersion(v => v + 1)} />
      ) : <p className="text-center text-gray-500">לא נבחר בית ספר.</p>}
    </div>
  )
}

async function loadForm(school, date) {
  const [contactsRes, visits, overrides, teamRows, teamMetrics, taskColumns] = await Promise.all([
    supabase.from('contacts').select('*').order('name'), loadVisits(school), loadScheduleOverrides(), loadTeamRows(school), loadTeamMetrics(school),
    loadTaskColumns(supabase),
  ])
  if (contactsRes.error) throw contactsRes.error
  const day = visits.filter(v => v.visit_date === date)
  const { included, matching } = visitContacts(contactsRes.data, school, day)
  const matchingIds = new Set(matching.map(c => c.id))
  const contacts = []
  for (const c of included) contacts.push(await ensureTeamIds(c, school))
  const teachers = contacts.map(c => ({ id: c.id, name: c.name, contact: c, units: teacherUnits(c, school) }))
  const schedule = resolveSchedule(overrides)
  return {
    teachers,
    schedule,
    // The dashboard's task columns that are shown there; each teacher's open ones are listed in the form.
    taskColumns: taskColumns.filter(c => c.visible !== false),
    lms: studentTeamScores(teamRows, contacts.filter(c => matchingIds.has(c.id)), school, schedule, date, teamMetrics),
    prior: visits.filter(v => v.visit_date < date),
    day,
  }
}

function VisitForm({ school, date, focusTeacher, onReload }) {
  const [data, setData] = useState(null)
  // Opened from a teacher's page (?teacher=<id>): scroll to that teacher once the form is on screen.
  const scrolled = useRef(false)
  useEffect(() => {
    if (!data || !focusTeacher || scrolled.current) return
    scrolled.current = true
    setTimeout(() => document.getElementById(`teacher-${focusTeacher}`)?.scrollIntoView({ block: 'start' }), 0)
  }, [data, focusTeacher])
  const [model, setModel] = useState(null)
  // The saved rows the model was built on (see saveVisit); a restored draft brings its own.
  const [baseline, setBaseline] = useState([])
  // True when the day was saved elsewhere since then: saving is blocked, so the newer records stay.
  const [conflict, setConflict] = useState(false)
  const [restored, setRestored] = useState(false)
  // A stored draft that doesn't fit the form. It stays stored until the user edits or dismisses the notice.
  const [ignoredDraft, setIgnoredDraft] = useState(false)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [showMissing, setShowMissing] = useState(false)

  useEffect(() => {
    let cancelled = false
    loadForm(school, date).then(loaded => {
      if (cancelled) return
      const fresh = initialModel(loaded.teachers, loaded.day, loaded.prior)
      const draft = readDraft(school, date)
      // A draft made for a different list of teachers or teams is not restored.
      const status = draftStatus(draft, loaded.teachers)
      const usable = status === 'usable'
      setIgnoredDraft(status === 'ignored')
      setData(loaded)
      setModel(usable ? draft.model : fresh)
      setBaseline(usable ? draft.baseline : baselineOf(loaded.day))
      setConflict(usable && dayChanged(draft.baseline, loaded.day))
      setRestored(usable)
    }).catch(err => { console.error('Error loading visit form:', err); if (!cancelled) setError(err.message) })
    return () => { cancelled = true }
  }, [school, date])

  const progress = useMemo(
    () => (data && model ? completeness({ model, teachers: data.teachers, prior: data.prior, schedule: data.schedule, date }) : null),
    [data, model, date]
  )

  const keepDraft = (nextModel, nextBaseline) =>
    writeDraft(school, date, { signature: teamsSignature(data.teachers), baseline: nextBaseline, model: nextModel })
  function change(next) {
    setModel(next)
    setSaved(false)
    setIgnoredDraft(false)
    keepDraft(next, baseline)
  }
  function dismissIgnoredDraft() {
    writeDraft(school, date, null)
    setIgnoredDraft(false)
  }
  // Loads the form again, so it shows what is saved now.
  function discardDraft() {
    writeDraft(school, date, null)
    onReload()
  }
  const changeTeacher = (id, state) => change({ ...model, teachers: { ...model.teachers, [id]: state } })

  async function save() {
    setSaving(true)
    setSaved(false)
    setError('')
    try {
      const rows = toRecords({ model, teachers: data.teachers, prior: data.prior, school, date })
      const day = await saveVisit({ school, date, rows, teachers: data.teachers, baseline })
      setBaseline(baselineOf(day))
      if (!ignoredDraft) writeDraft(school, date, null)
      setRestored(false)
      setSaved(true)
    } catch (err) {
      console.error('Error saving visit:', err)
      if (err.code === 'DAY_CHANGED') {
        if (!ignoredDraft) keepDraft(model, baseline)
        setConflict(true)
        return
      }
      // The answers were written but old rows remain: the next save starts from what is saved now.
      if (err.day) {
        setBaseline(baselineOf(err.day))
        if (!ignoredDraft) keepDraft(model, baselineOf(err.day))
      }
      setError('שגיאה בשמירה: ' + err.message + ' (התשובות נשארו בטופס)')
    } finally {
      setSaving(false)
    }
  }

  if (!data || !model) return error ? <p className="text-red-600 text-center">{error}</p> : <p className="text-gray-500 text-center">טוען...</p>
  if (!data.teachers.length) return <p className="text-gray-500 text-center">לא נמצאו מורים בבית הספר הזה.</p>
  const lastEquipment = newestFirst(data.prior.filter(v => v.contact_id === null))
  // Shown at the top (a restored draft) and next to the save button (a save that was refused).
  const conflictWarning = conflict && (
    <div role="alert" className="text-sm bg-red-50 border border-red-300 rounded-lg p-3 text-red-800 space-y-2">
      <p>
        ⚠️ היום הזה נשמר ממקום אחר מאז שהטופס הזה מולא, ולכן אי אפשר לשמור אותו: השמירה הייתה דורסת את מה שנשמר.
        צריך לטעון את הדף מחדש. אפשר להעתיק מכאן מה שצריך, ואז לבטל את הטיוטה (התשובות שבטופס יימחקו).
      </p>
      <button type="button" onClick={discardDraft} className="px-3 py-1 bg-white border border-red-300 rounded-lg">
        בטל את הטיוטה וטען את מה שנשמר
      </button>
    </div>
  )

  return (
    <div className="space-y-4">
      <div className="sticky top-0 z-10 bg-white rounded-xl shadow border border-blue-200 p-3">
        <button type="button" onClick={() => setShowMissing(v => !v)} className="w-full flex justify-between text-sm font-medium text-gray-800">
          <span>ענית על {progress.answered} מתוך {progress.total}</span>
          <span className="text-blue-600">{progress.missing.length ? `${showMissing ? '▲' : '▼'} מה חסר (${progress.missing.length})` : '✓ הכל נשאל'}</span>
        </button>
        <div className="h-1.5 bg-gray-100 rounded mt-2">
          <div className="h-1.5 bg-blue-600 rounded" style={{ width: `${progress.total ? (100 * progress.answered) / progress.total : 0}%` }} />
        </div>
        {showMissing && progress.missing.length > 0 && (
          <ul className="mt-2 max-h-48 overflow-y-auto text-sm space-y-1">
            {progress.missing.map(m => (
              <li key={m.id}>
                <button type="button" className="text-right text-gray-700 hover:text-blue-600"
                  onClick={() => { setShowMissing(false); document.getElementById(m.id)?.scrollIntoView({ block: 'center' }) }}>
                  • {m.label}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {conflictWarning}

      {/* Locked while saving: a successful save drops the draft, so an answer changed meanwhile would be lost. */}
      <fieldset disabled={saving} className="min-w-0 space-y-4">
        {ignoredDraft && (
          <p role="status" className="text-sm bg-amber-50 border border-amber-200 rounded-lg p-2 text-amber-800">
            נמצאה טיוטה שלא נשמרה, אבל רשימת המורים או הנבחרות השתנתה מאז, ולכן היא לא שוחזרה. היא תימחק אם תערוך
            את הטופס או תסגור את ההודעה.{' '}
            <button type="button" className="underline" onClick={dismissIgnoredDraft}>סגור ומחק את הטיוטה הישנה</button>
          </p>
        )}

        {restored && !conflict && (
          <p className="text-sm bg-amber-50 border border-amber-200 rounded-lg p-2 text-amber-800">
            שוחזרה טיוטה שלא נשמרה.{' '}
            <button type="button" className="underline" onClick={discardDraft}>
              בטל את הטיוטה
            </button>
          </p>
        )}

        {data.teachers.map(t => (
          <TeacherSection key={t.id} teacher={t} state={model.teachers[t.id]} data={data} date={date}
            onChange={state => changeTeacher(t.id, state)} />
        ))}

        <Section title="🖨️ מצב תשתית וציוד (פעם אחת לבית הספר)">
          {EQUIPMENT_QUESTIONS.map(q => {
            const last = lastEquipment.find(v => v.answers[q.key])
            return (
              <Question key={q.key} id={`q-${q.key}`} text={q.text}
                previous={last ? [{ label: '', value: EQUIPMENT_OPTIONS.find(o => o.value === last.answers[q.key])?.label }] : []}>
                <Choices options={EQUIPMENT_OPTIONS} value={model.equipment[q.key]}
                  onPick={value => change({ ...model, equipment: withKey(model.equipment, q.key, value) })} />
              </Question>
            )
          })}
        </Section>
      </fieldset>

      {conflictWarning}

      <div className="flex items-center gap-3 flex-wrap pb-6">
        <button type="button" onClick={save} disabled={saving || conflict}
          className="px-6 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50">
          {saving ? 'שומר...' : 'שמור ביקור'}
        </button>
        {saved && <span className="text-green-600 text-sm">נשמר בהצלחה!</span>}
        {error && <span className="text-red-600 text-sm">{error}</span>}
      </div>
    </div>
  )
}

// Tapping the selected value again clears it, so a wrong tap can go back to "not asked".
function withKey(object, key, value) {
  const next = { ...object }
  if (value === undefined) delete next[key]
  else next[key] = value
  return next
}

function TeacherSection({ teacher, state, data, date, onChange }) {
  const multi = isMulti(teacher.units)
  const prior = data.prior.filter(v => v.contact_id === teacher.id)

  function pickDiffer(differ) {
    if (differ === undefined) return
    if (state.differ === true && differ === false && !confirm('לעבור לשאלון אחד? התשובות הנפרדות של שאר הנבחרות יימחקו.')) return
    onChange(setDiffer(state, teacher.units, differ))
  }

  // The tasks open when the form loaded stay listed after they are ticked, so a wrong tick can be undone.
  const [contactNow, setContactNow] = useState(teacher.contact)
  const [savingTask, setSavingTask] = useState(null)
  const [taskError, setTaskError] = useState('')
  const openTasks = useMemo(
    () => data.taskColumns.filter(col => !isTaskDone(teacher.contact, col)),
    [data.taskColumns, teacher.contact]
  )

  // Saved at once on the dashboard (not with the visit's save button).
  async function toggleTask(col) {
    if (savingTask) return
    setSavingTask(col.key)
    setTaskError('')
    try {
      setContactNow(await setTaskDone(supabase, teacher.id, col, !isTaskDone(contactNow, col)))
    } catch (err) {
      setTaskError('שגיאה בעדכון המשימה: ' + err.message)
    } finally {
      setSavingTask(null)
    }
  }

  return (
    <Section id={`teacher-${teacher.id}`} title={`👩‍🏫 ${teacher.name}`}>
      <PaceList teams={data.lms.teams.filter(t => t.teacherId === teacher.id)} date={data.lms.date} />
      {multi && (
        <Question id={`q-${teacher.id}-differ`} text="יש הבדלים מהותיים בין הנבחרות?" previous={previousDiffer(prior)}>
          <Choices options={[{ value: false, label: 'לא, שאלון אחד' }, { value: true, label: 'כן, לכל נבחרת' }]}
            value={state.differ ?? undefined} onPick={pickDiffer} />
        </Question>
      )}
      {Object.entries(state.forms).map(([formKey, form]) => (
        <TeamForm key={formKey} teacher={teacher} formKey={formKey} form={form} data={data} date={date}
          title={formKey === ALL
            // Teams without unique ids share one form too (isMulti is false then).
            ? (teacher.units.length > 1 ? 'כל הנבחרות' : teacher.units[0].label)
            : formUnits(teacher.units, formKey)[0]?.label}
          onChange={next => onChange({ ...state, forms: { ...state.forms, [formKey]: next } })} />
      ))}
      {state.differ !== null && openTasks.length > 0 && (
        <div>
          <h4 className="text-sm font-semibold text-gray-700 mb-1">
            משימות פתוחות <span className="font-normal text-xs text-gray-400">· סימון מעדכן מיד את הדשבורד</span>
          </h4>
          <ul className="space-y-1">
            {openTasks.map(col => {
              const done = isTaskDone(contactNow, col)
              return (
                <li key={col.key}>
                  <label className={`flex items-center gap-2 text-sm py-0.5 ${done ? 'text-gray-400 line-through' : 'text-gray-700'}`}>
                    <input type="checkbox" className="w-4 h-4" checked={done} disabled={savingTask !== null}
                      onChange={() => toggleTask(col)} />
                    {col.label}
                  </label>
                </li>
              )
            })}
          </ul>
          {taskError && <p className="text-sm text-red-600">{taskError}</p>}
        </div>
      )}
    </Section>
  )
}

// What the LMS says about this teacher's teams, to discuss during the visit. LMS team numbers are not CRM teams.
function PaceList({ teams, date }) {
  if (!teams.length) return null
  return (
    <ul className="text-sm bg-blue-50 border border-blue-100 rounded-lg p-2 space-y-1">
      <li className="text-xs text-gray-500">מערכת הלמידה, נכון ל-{shortDate(date)}</li>
      {teams.map(t => (
        <li key={t.number} className="text-gray-700">
          נבחרת {t.number} בגאיה{t.teamName && ` (${t.teamName})`}: {PACE_STATUS[t.status]}
          {t.unitsBehind > 0 && ` (${t.unitsBehind} יח׳)`} · קצב {t.pace ?? '—'} · שימוש {t.scope ?? '—'} · השלמה {t.completion ?? '—'} · הגשות {t.submission ?? '—'} · עומק {t.depth ?? '—'}
        </li>
      ))}
    </ul>
  )
}

function previousDiffer(prior) {
  const last = newestFirst(prior)[0]
  if (!last) return []
  const split = prior.some(v => v.visit_date === last.visit_date && v.team_id !== null)
  return [{ label: '', value: split ? 'כן' : 'לא' }]
}

function TeamForm({ teacher, formKey, form, title, data, date, onChange }) {
  const units = formUnits(teacher.units, formKey)
  const closed = closedStages(data.prior, teacher.id, units.map(u => u.teamId))
  const previous = get => previousAnswers(data.prior, units, get)
  const id = suffix => `q-${teacher.id}-${formKey}-${suffix}`

  function setStage(challenge, key, value) {
    onChange({ ...form, stages: { ...form.stages, [challenge]: withKey(form.stages[challenge] || {}, key, value) } })
  }
  const setAnswer = (key, value) => onChange({ ...form, answers: withKey(form.answers, key, value) })
  const scale = q => (
    <Question key={q.key} id={id(q.key)} text={q.text} previous={previous(r => r.answers[q.key])}>
      <Scale value={form.answers[q.key]} onPick={value => setAnswer(q.key, value)} />
    </Question>
  )

  return (
    <div className="border border-gray-200 rounded-lg p-3 space-y-4">
      {title && <h3 className="font-semibold text-amber-800">🏆 {title}</h3>}

      {shownChallenges(data.schedule, date).map(challenge => (
        <div key={challenge.number} className="space-y-2">
          <h4 className="text-sm font-semibold text-gray-700">איפה אתם בשלבי אתגר {challenge.number} · {challenge.name}?</h4>
          {STAGES.map(stage => {
            const own = form.stages[challenge.number]?.[stage.key]
            const isClosed = closed[challenge.number]?.[stage.key] && !own
            const target = challenge.stages[stage.key]
            return (
              <Question key={stage.key} id={id(`${challenge.number}-${stage.key}`)}
                text={`${stage.label} · עד ${shortDate(target)}${target < date ? '' : ' (עוד לא הגיע)'}`}
                previous={isClosed ? [] : previous(r => STAGE_STATUSES.find(s => s.value === r.stages?.[challenge.number]?.[stage.key])?.label)}>
                {isClosed ? (
                  <p className="text-sm text-green-700">
                    ✓ בוצע (מביקור קודם){' '}
                    <button type="button" className="text-blue-600 underline"
                      onClick={() => setStage(challenge.number, stage.key, 'in_progress')}>פתח מחדש</button>
                  </p>
                ) : (
                  <Choices options={STAGE_STATUSES} value={own} onPick={value => setStage(challenge.number, stage.key, value)} />
                )}
              </Question>
            )
          })}
        </div>
      ))}

      <div className="space-y-3">
        <h4 className="text-sm font-semibold text-gray-700">עשייה ויצירה בכיתה</h4>
        <p className="text-xs text-gray-500">{SCALE_HINT}</p>
        {CREATION_QUESTIONS.map(scale)}
      </div>

      <div className="space-y-3">
        <h4 className="text-sm font-semibold text-gray-700">אווירת לימוד בכיתה</h4>
        {scale(ATMOSPHERE_QUESTION)}
      </div>

      <label className="block text-sm text-gray-600">
        הערה
        <textarea value={form.note} onChange={e => onChange({ ...form, note: e.target.value })} rows={2}
          className="w-full mt-1 px-2 py-1 border rounded-lg" />
      </label>
    </div>
  )
}

function Section({ id, title, children }) {
  return (
    <section id={id} className="bg-white rounded-xl shadow-sm border border-gray-200 p-4 space-y-4 scroll-mt-4">
      <h2 className="text-lg font-semibold text-gray-800">{title}</h2>
      {children}
    </section>
  )
}

function Question({ id, text, previous, children }) {
  const shown = previous.filter(p => p.value !== undefined)
  return (
    <div id={id} className="space-y-1">
      <p className="text-sm text-gray-800">{text}</p>
      {shown.length > 0 && (
        <p className="text-xs text-gray-400">
          בביקור הקודם: {shown.map(p => (p.label ? `${p.label}: ${p.value}` : p.value)).join(' · ')}
        </p>
      )}
      {children}
    </div>
  )
}

const choiceClass = on => `rounded-lg border text-sm py-2 ${on ? 'bg-blue-600 border-blue-600 text-white' : 'bg-white border-gray-300 text-gray-700'}`

function Choices({ options, value, onPick }) {
  return (
    <div className="flex flex-wrap gap-2">
      {options.map(o => (
        <button key={String(o.value)} type="button" aria-pressed={value === o.value}
          onClick={() => onPick(value === o.value ? undefined : o.value)}
          className={`px-4 ${choiceClass(value === o.value)}`}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

function Scale({ value, onPick }) {
  return (
    // Two rows on a phone: eleven buttons in one row are too narrow to tap.
    <div dir="ltr" className="grid grid-cols-6 sm:grid-cols-11 gap-1">
      {Array.from({ length: 11 }, (_, n) => (
        <button key={n} type="button" aria-pressed={value === n} onClick={() => onPick(value === n ? undefined : n)}
          className={choiceClass(value === n)}>
          {n}
        </button>
      ))}
    </div>
  )
}
