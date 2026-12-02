// /api/google/auth and /callback are plain browser navigations, so they can't carry the
// login token. Instead, the callback saves the Google tokens only if they belong to the
// owner's calendar — otherwise anyone could connect their own account in its place.
import { google } from 'googleapis'
import { OWNER_EMAIL } from './owner.js'

/** Set GOOGLE_CALENDAR_EMAIL if the calendar is on a different account than the CRM login. */
export const CALENDAR_EMAIL = (process.env.GOOGLE_CALENDAR_EMAIL || OWNER_EMAIL).toLowerCase()

export function isOwnerCalendar(calendarId, expected = CALENDAR_EMAIL) {
  return typeof calendarId === 'string' && calendarId.toLowerCase() === expected.toLowerCase()
}

/** The id of an account's primary calendar is its email address. */
export async function fetchPrimaryCalendarId(auth) {
  const { data } = await google.calendar({ version: 'v3', auth }).calendars.get({ calendarId: 'primary' })
  return data.id
}
