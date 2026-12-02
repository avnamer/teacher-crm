// Gates the CRM's own API routes: the caller must send the owner's Supabase access
// token (`Authorization: Bearer …`, added by frontend/src/lib/api.js). CORS alone only
// stops other web pages — not a script calling the server directly.
import { createClient } from '@supabase/supabase-js'
import { OWNER_EMAIL } from '../services/owner.js'

export function makeRequireOwner({ getUser, ownerEmail }) {
  return async function requireOwner(req, res, next) {
    const token = /^Bearer\s+(\S+)$/i.exec(req.get('authorization') || '')?.[1]
    if (!token) return res.status(401).json({ message: 'נדרשת התחברות — יש לרענן את העמוד ולהתחבר מחדש' })

    let result
    try {
      result = await getUser(token)
    } catch (err) {
      result = { error: err }
    }
    const { data, error } = result
    // No HTTP status (or a 5xx) means Supabase couldn't answer — not that the token is bad.
    if (error && !(error.status >= 400 && error.status < 500)) {
      console.error('[ownerAuth]', error.message)
      return res.status(503).json({ message: 'לא ניתן לאמת את ההתחברות כרגע — נסה שוב בעוד רגע' })
    }
    const user = data?.user
    if (error || !user) return res.status(401).json({ message: 'ההתחברות פגה — יש לרענן את העמוד ולהתחבר מחדש' })
    if ((user.email || '').toLowerCase() !== ownerEmail) return res.status(403).json({ message: 'החשבון אינו מורשה' })
    next()
  }
}

// Created on first use, so importing this file never needs the env vars.
let supabase = null

export const requireOwner = makeRequireOwner({
  ownerEmail: OWNER_EMAIL,
  getUser: token => {
    supabase ??= createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY, { auth: { persistSession: false } })
    return supabase.auth.getUser(token)
  },
})
