// The single account that may use the API — the same one the frontend's AuthGate and
// the Supabase RLS policies allow.
export const OWNER_EMAIL = (process.env.ALLOWED_EMAIL || 'avnamer@gmail.com').toLowerCase()
