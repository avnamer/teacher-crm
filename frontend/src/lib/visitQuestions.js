// What the visit questionnaire asks. Question keys are stored in school_visits.answers:
// wording may change, keys never change and are never reused.

export const AXES = [
  { key: 'schedule', label: 'עמידה בזמנים של התוכנית', short: 'עמידה בזמנים של התוכנית' },
  { key: 'studentPace', label: 'התקדמות במערכת למידה בהתאם ללוז', short: 'התקדמות במערכת למידה בהתאם ללוז' },
  { key: 'studentScope', label: 'שימוש התלמידים במערכת', short: 'שימוש התלמידים במערכת' },
  { key: 'teacherLms', label: 'שימוש המורה במערכת', short: 'שימוש המורה במערכת' },
  { key: 'creation', label: 'עשייה ויצירה בכיתה', short: 'עשייה ויצירה בכיתה' },
  { key: 'atmosphere', label: 'אווירת לימוד בכיתה (ציון המורה)', short: 'אווירת לימוד בכיתה' },
  { key: 'equipment', label: 'מצב תשתית וציוד', short: 'מצב תשתית וציוד' },
]

export const PACE_STATUS = { ahead: '🟢 מקדימה', on_time: '🔵 בזמנים', late: '🔴 מאחרת' }

export const SCALE_HINT = '0 = בכלל לא · 5 = חלק מהתלמידים או חלק מהזמן · 10 = כמעט כולם כמעט תמיד'

export const CREATION_QUESTIONS = [
  { key: 'creation_in_class', text: 'כמה התלמידים עושים בפועל בשיעור?' },
  { key: 'creation_independent', text: 'כמה הם עובדים באופן עצמאי?' },
  { key: 'creation_models', text: 'כמה הם יוצרים מודלים והדפסות?' },
  { key: 'creation_submissions', text: 'כמה הם מגישים תוצרים?' },
]

export const ATMOSPHERE_QUESTION = { key: 'atmosphere', text: 'המורה, איזה ציון מ-0 עד 10 מגיע לאווירה בכיתה?' }

export const SCALE_QUESTIONS = [...CREATION_QUESTIONS, ATMOSPHERE_QUESTION]

export const EQUIPMENT_QUESTIONS = [
  { key: 'equipment_care', text: 'שומרים על הציוד של טק סקול?' },
  { key: 'equipment_computers', text: 'יש מחשבים זמינים לתלמידים?' },
  { key: 'equipment_working', text: 'הציוד תקין?' },
  { key: 'equipment_internet', text: 'האינטרנט יציב ומהיר?' },
]

export const EQUIPMENT_OPTIONS = [
  { value: 'yes', label: 'כן', score: 10 },
  { value: 'partial', label: 'חלקית', score: 5 },
  { value: 'no', label: 'לא', score: 0 },
]

export const STAGE_STATUSES = [
  { value: 'done', label: 'בוצע' },
  { value: 'in_progress', label: 'בתהליך' },
  { value: 'not_started', label: 'לא התחיל' },
]

// Start-of-year checklist (not scored). Set taskColumnKey to a dashboard task column's key to read
// the status from it instead of asking.
export const OPENING_TASKS = [
  { key: 'open_teams', label: 'העמדת נבחרות (יעד 14.9)', taskColumnKey: null },
  { key: 'open_lms_users', label: 'משתמשים במערכת הלמידה', taskColumnKey: null },
  { key: 'open_fusion_users', label: 'רשיונות ומשתמשי Fusion 360 לתלמידים', taskColumnKey: null },
  { key: 'open_install', label: 'התקנת התוכנה', taskColumnKey: null },
]

// LMS courses (besides the current challenge's due units) that count in "teacher LMS usage".
// The other teacher-role courses in the data are reference material and are not counted.
export const TEACHER_REQUIRED_COURSES = ['מערכי שיעור למורה', 'נעים להכיר: Tech School תלת מימד']
