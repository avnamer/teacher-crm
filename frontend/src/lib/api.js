import { supabase } from './supabase.js'

const BACKEND_URL = import.meta.env.VITE_BACKEND_URL || 'http://localhost:3001'

// The backend only serves the logged-in owner — every request carries the Supabase
// access token (getSession refreshes it when it has expired).
export async function backendFetch(path, options = {}) {
  const { data } = await supabase.auth.getSession()
  const token = data?.session?.access_token
  const res = await fetch(`${BACKEND_URL}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token && { Authorization: `Bearer ${token}` }),
      ...options.headers,
    },
  })
  if (!res.ok) {
    const error = await res.json().catch(() => ({ message: 'שגיאת שרת' }))
    throw new Error(error.message || 'שגיאת שרת')
  }
  return res.json()
}
