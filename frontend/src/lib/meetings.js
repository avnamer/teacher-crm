// Shared helpers for interactions/type='meeting' rows — used by both the dashboard's
// "meetings needing an update" banner and the Meetings page, so a scheduled meeting
// means exactly the same thing in both places.

import { teacherSchools } from './teams.js'

/**
 * The school(s) a meeting is filed under when none was picked by hand. A single school
 * that every attendee is linked to (primary or a team's school) wins — a teacher of two
 * schools meeting a colleague from one of them was at that one. Otherwise: the
 * attendees' primary schools.
 */
export function autoMeetingSchools(attendees) {
  const shared = attendees.map(teacherSchools).reduce((a, b) => a.filter(s => b.includes(s)), teacherSchools(attendees[0]))
  if (shared.length === 1) return shared
  return [...new Set(attendees.map(c => c.school).filter(Boolean))]
}

export const OFFICE_LOCATION = 'monday_office'

/** A teacher meeting held at monday's office rather than at the teacher's school. */
export function isOfficeMeeting(row) {
  return row.metadata?.location === OFFICE_LOCATION
}

export const VIDEO_LOCATION = 'video'

/** A teacher meeting held over video — logged, but no trip happened (never in the trips report). */
export function isVideoMeeting(row) {
  return row.metadata?.location === VIDEO_LOCATION
}

/** A future meeting that hasn't been confirmed as having happened yet. */
export function isScheduledMeeting(row) {
  return row.metadata?.meeting_status === 'scheduled'
}

/** A scheduled meeting explicitly marked as not having happened. */
export function isNotHeldMeeting(row) {
  return row.metadata?.meeting_status === 'not_held'
}

/** Already happened — either logged directly, or a scheduled meeting since confirmed. */
export function isCompletedMeeting(row) {
  return !isScheduledMeeting(row) && !isNotHeldMeeting(row)
}

/**
 * Groups meeting rows created in the same AddMeetingModal submission back together.
 * `meeting_group_id` is what ties multi-attendee rows to one real-world meeting —
 * `created_at` alone can't, since two unrelated meetings scheduled the same day would
 * collide (the time portion is always fixed at noon).
 *
 * Rows with no `meeting_group_id` (interactions reclassified to `meeting` from the
 * contact detail page, rather than created via the modal) each form their own
 * single-row group — correct, since they weren't created as part of a group meeting.
 */
export function groupMeetingsByGroupId(rows, contactsById) {
  const groups = {}
  for (const row of rows) {
    const groupId = row.metadata?.meeting_group_id || row.id
    groups[groupId] ??= { groupId, date: row.created_at, rowIds: [], contactNames: [], attendees: [], schoolOverride: null, atOffice: false, atVideo: false }
    groups[groupId].rowIds.push(row.id)
    if (isOfficeMeeting(row)) groups[groupId].atOffice = true
    if (isVideoMeeting(row)) groups[groupId].atVideo = true
    // A school picked by hand on the edit form (metadata.school) wins over the
    // attendees' own schools — for teachers who teach in two schools.
    if (row.metadata?.school) groups[groupId].schoolOverride = row.metadata.school
    const contact = contactsById[row.contact_id]
    if (contact) {
      groups[groupId].contactNames.push(contact.name)
      groups[groupId].attendees.push(contact)
    }
  }
  return Object.values(groups).map(({ attendees, ...g }) => ({
    ...g,
    schools: g.schoolOverride ? [g.schoolOverride] : autoMeetingSchools(attendees),
  }))
}
