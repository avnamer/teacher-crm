import { useState } from 'react'
import { supabase } from '../lib/supabase.js'
import { analyzeManualMeeting } from '../lib/meetingAnalysis.js'
import { createAdminMeeting } from '../lib/adminMeetings.js'
import { autoMeetingSchools, OFFICE_LOCATION, VIDEO_LOCATION } from '../lib/meetings.js'
import { teacherSchools } from '../lib/teams.js'

function todayStr() {
  return new Date().toISOString().split('T')[0]
}

export default function AddMeetingModal({ teachers, onClose, onSaved, onAnalyzed }) {
  const [date, setDate] = useState(todayStr)
  const [selectedIds, setSelectedIds] = useState(() => new Set())
  const [content, setContent] = useState('')
  const [saving, setSaving] = useState(false)
  // פגישה מנהלית: a trip with no school / teacher (offices, picking up equipment).
  const [isAdmin, setIsAdmin] = useState(false)
  // Teacher meeting held at monday's office instead of at the school.
  const [atOffice, setAtOffice] = useState(false)
  // Video meeting: logged as a meeting, but no trip — kept out of the trips report.
  const [atVideo, setAtVideo] = useState(false)
  // '' = automatic; a school picked by hand is saved on the meeting and overrides it.
  const [school, setSchool] = useState('')
  const [destination, setDestination] = useState('')
  const OTHER = '__other__'
  const [destinationIsOther, setDestinationIsOther] = useState(false)
  const mySchools = [...new Set(teachers.map(t => t.school).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'he'))
  const [distanceKm, setDistanceKm] = useState('')
  const [cost, setCost] = useState('')

  // String comparison works here because both sides are 'YYYY-MM-DD'.
  const isFuture = date > todayStr()
  const selectedTeachers = teachers.filter(t => selectedIds.has(t.id))
  const autoSchools = autoMeetingSchools(selectedTeachers)
  const schoolOptions = [...new Set(selectedTeachers.flatMap(teacherSchools))]
  // A picked school stops counting once its teacher is unchecked.
  const pickedSchool = !atOffice && schoolOptions.includes(school) ? school : ''

  function toggleTeacher(id) {
    setSelectedIds(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function toggleSelectAll() {
    setSelectedIds(selectedIds.size === teachers.length ? new Set() : new Set(teachers.map(t => t.id)))
  }

  async function handleSubmit(e) {
    e.preventDefault()
    if (isAdmin) {
      setSaving(true)
      try {
        await createAdminMeeting({ date, destination, purpose: content, distanceKm, cost })
        onSaved()
      } catch (err) {
        alert('שגיאה בשמירת הפגישה: ' + err.message)
      } finally {
        setSaving(false)
      }
      return
    }
    if (selectedIds.size === 0) {
      alert('יש לבחור לפחות מורה אחד')
      return
    }
    if (!isFuture && !content.trim()) {
      alert('יש למלא את תוכן הפגישה')
      return
    }
    setSaving(true)
    try {
      const selected = teachers.filter(t => selectedIds.has(t.id))
      const createdAt = new Date(`${date}T12:00:00`).toISOString()
      // Ties multi-attendee rows back to one real-world meeting. created_at alone
      // can't do this reliably — two unrelated meetings scheduled for the same day
      // would collide, since the time portion is always fixed at noon.
      const meetingGroupId = crypto.randomUUID()
      const rows = selected.map(t => ({
        contact_id: t.id,
        type: 'meeting',
        content: content.trim() || null,
        created_at: createdAt,
        metadata: {
          attendees: selected.filter(o => o.id !== t.id).map(o => o.name),
          meeting_group_id: meetingGroupId,
          ...(pickedSchool ? { school: pickedSchool } : {}),
          ...(atOffice ? { location: OFFICE_LOCATION } : atVideo ? { location: VIDEO_LOCATION } : {}),
          saved_at: new Date().toISOString(),
          ...(isFuture ? { meeting_status: 'scheduled' } : {}),
        },
      }))
      const { data: inserted, error } = await supabase.from('interactions').insert(rows).select('id')
      if (error) throw error
      onSaved()
      // A meeting that already happened gets the same AI summary + follow-up tasks a
      // voice-logged one does. Runs after the modal closes so saving isn't held up by it.
      if (!isFuture) {
        analyzeManualMeeting({
          rowIds: inserted.map(r => r.id),
          content,
          date,
          attendeeNames: selected.map(t => t.name),
        }).then(warning => {
          if (warning) alert(warning)
          onAnalyzed?.()
        })
      }
    } catch (err) {
      alert('שגיאה בשמירת הפגישה: ' + err.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-xl w-full max-w-md p-6 max-h-[85vh] overflow-y-auto">
        <h2 className="text-xl font-bold mb-4">הוסף פגישה</h2>
        <form onSubmit={handleSubmit} className="space-y-3">
          <label className="flex items-center gap-2 text-sm cursor-pointer p-2 rounded-lg bg-gray-50">
            <input type="checkbox" checked={isAdmin} onChange={e => setIsAdmin(e.target.checked)} className="w-4 h-4" />
            פגישה מנהלית (נסיעה ללא בית ספר / מורה מסוים)
          </label>
          <div>
            <label className="text-sm text-gray-500 mb-1 block">תאריך הפגישה</label>
            <input
              type="date"
              required
              value={date}
              onChange={e => setDate(e.target.value)}
              className="w-full px-3 py-2 border rounded-lg focus:ring-2 focus:ring-blue-500 outline-none"
            />
            {isFuture && !isAdmin && (
              <p className="text-xs text-purple-600 mt-1">
                פגישה עתידית — ניתן להשלים את התוכן אחרי שהיא מתקיימת
              </p>
            )}
          </div>

          {!isAdmin && (
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-sm text-gray-500">מורים שהשתתפו *</label>
              <button type="button" onClick={toggleSelectAll} className="text-xs text-blue-600 hover:underline">
                {selectedIds.size === teachers.length ? 'נקה הכל' : 'בחר הכל'}
              </button>
            </div>
            <div className="border rounded-lg max-h-48 overflow-y-auto divide-y divide-gray-100">
              {teachers.length === 0 ? (
                <p className="text-xs text-gray-400 text-center py-3">אין מורים</p>
              ) : (
                teachers.map(t => (
                  <label key={t.id} className="flex items-center gap-2 px-3 py-2 text-sm cursor-pointer hover:bg-gray-50">
                    <input
                      type="checkbox"
                      checked={selectedIds.has(t.id)}
                      onChange={() => toggleTeacher(t.id)}
                      className="w-4 h-4"
                    />
                    {t.name}
                  </label>
                ))
              )}
            </div>
            <p className="text-xs text-gray-400 mt-1">{selectedIds.size} נבחרו</p>
            {schoolOptions.length > 1 && !atOffice ? (
              <label className="block text-xs text-gray-500 mt-2">
                בית ספר
                <select
                  value={pickedSchool}
                  onChange={e => setSchool(e.target.value)}
                  className="w-full mt-1 px-3 py-2 text-sm border rounded-lg outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="">אוטומטי: {autoSchools.join(', ')}</option>
                  {schoolOptions.map(s => <option key={s} value={s}>{s}</option>)}
                </select>
              </label>
            ) : autoSchools.length > 0 && (
              <p className="text-xs text-gray-500 mt-1">בית ספר: {autoSchools.join(', ')}</p>
            )}
          </div>
          )}

          {!isAdmin && (
            <label className="flex items-center gap-2 text-sm cursor-pointer p-2 rounded-lg bg-gray-50">
              <input type="checkbox" checked={atOffice} onChange={e => { setAtOffice(e.target.checked); if (e.target.checked) setAtVideo(false) }} className="w-4 h-4" />
              הפגישה במשרדי מאנדיי (לא בבית הספר)
            </label>
          )}

          {!isAdmin && (
            <label className="flex items-center gap-2 text-sm cursor-pointer p-2 rounded-lg bg-gray-50">
              <input type="checkbox" checked={atVideo} onChange={e => { setAtVideo(e.target.checked); if (e.target.checked) setAtOffice(false) }} className="w-4 h-4" />
              פגישת וידאו (ללא נסיעה — לא נכנסת לדוח נסיעות)
            </label>
          )}

          {isAdmin && (
            <>
              <div>
                <label className="text-sm text-gray-500 mb-1 block">יעד / מקום *</label>
                <select
                  value={destinationIsOther ? OTHER : destination}
                  onChange={e => {
                    if (e.target.value === OTHER) { setDestinationIsOther(true); setDestination('') }
                    else { setDestinationIsOther(false); setDestination(e.target.value) }
                  }}
                  required
                  className="w-full px-3 py-2 border rounded-lg focus:ring-2 focus:ring-blue-500 outline-none"
                >
                  <option value="">בחר יעד…</option>
                  {mySchools.map(s => <option key={s} value={s}>{s}</option>)}
                  <option value={OTHER}>יעד אחר…</option>
                </select>
                {destinationIsOther && (
                  <input
                    required
                    autoFocus
                    value={destination}
                    onChange={e => setDestination(e.target.value)}
                    placeholder="למשל: משרדי העירייה"
                    className="w-full mt-2 px-3 py-2 border rounded-lg focus:ring-2 focus:ring-blue-500 outline-none"
                  />
                )}
              </div>
              <div>
                <label className="text-sm text-gray-500 mb-1 block">מרחק בק״מ</label>
                <input
                  type="number" min="0" step="0.1" inputMode="decimal"
                  value={distanceKm}
                  onChange={e => setDistanceKm(e.target.value)}
                  className="w-full px-3 py-2 border rounded-lg focus:ring-2 focus:ring-blue-500 outline-none"
                />
              </div>
              <div>
                <label className="text-sm text-gray-500 mb-1 block">עלות נסיעה בש״ח (תחבורה ציבורית — מחיר כרטיס)</label>
                <input
                  type="number" min="0" step="0.1" inputMode="decimal"
                  value={cost}
                  onChange={e => setCost(e.target.value)}
                  className="w-full px-3 py-2 border rounded-lg focus:ring-2 focus:ring-blue-500 outline-none"
                />
              </div>
            </>
          )}

          <div>
            <label className="text-sm text-gray-500 mb-1 block">
              {isAdmin ? 'מטרה / תיאור' : `תוכן הפגישה${isFuture ? '' : ' *'}`}
            </label>
            <textarea
              required={!isFuture && !isAdmin}
              rows={4}
              value={content}
              onChange={e => setContent(e.target.value)}
              placeholder={isAdmin ? 'למשל: איסוף ציוד' : isFuture ? 'ניתן להשאיר ריק ולהשלים אחרי הפגישה' : 'על מה דיברתם בפגישה?'}
              className="w-full px-3 py-2 border rounded-lg focus:ring-2 focus:ring-blue-500 outline-none resize-none"
            />
          </div>

          <div className="flex gap-2 pt-2">
            <button type="submit" disabled={saving}
              className="flex-1 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50">
              {saving ? 'שומר...' : 'שמור'}
            </button>
            <button type="button" onClick={onClose}
              className="px-4 py-2 border border-gray-300 rounded-lg hover:bg-gray-50">
              ביטול
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
