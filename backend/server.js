import 'dotenv/config'
import express from 'express'
import cors from 'cors'
import { requireOwner } from './src/middleware/ownerAuth.js'
import googleRouter from './src/routes/google.js'
import meetingsRouter from './src/routes/meetings.js'
import voiceLogRouter from './src/routes/voiceLog.js'
import whatsappRouter from './src/routes/whatsapp.js'
import whatsappSyncRouter from './src/routes/whatsappSync.js'
import schoolLocationRouter from './src/routes/schoolLocation.js'

const app = express()
const PORT = process.env.PORT || 3001

// Only the CRM's own front-ends may call this API from a browser. Set
// ALLOWED_ORIGINS (comma-separated) in the environment to override in prod.
// Note: CORS is enforced by the browser, so this blocks other *web pages* from
// calling the API with a victim's session — it is not a substitute for real
// auth against scripted (non-browser) requests; that's requireOwner below.
const ALLOWED_ORIGINS = (
  process.env.ALLOWED_ORIGINS ||
  'https://comforting-pegasus-780af0.netlify.app,http://localhost:5173'
)
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean)

app.use(
  cors({
    origin(origin, callback) {
      // Allow non-browser clients (no Origin header: curl, health checks,
      // server-to-server) and any explicitly allow-listed web origin. A
      // disallowed origin is refused by omitting the CORS headers (callback
      // with false, not an Error) — the browser then blocks it, and we avoid
      // throwing a 500 with a stack trace on every rejected request.
      if (!origin || ALLOWED_ORIGINS.includes(origin)) return callback(null, true)
      return callback(null, false)
    },
  })
)
// 20mb covers a base64-encoded WhatsApp voice note (the /whatsapp-sync
// voice-transcribe upload) — every other route here sends far smaller payloads.
app.use(express.json({ limit: '20mb' }))

app.use('/api/google', googleRouter)
// requireOwner: the owner's login token is required. /api/google guards its routes
// one by one (routes/google.js). Any new route group needs requireOwner here.
app.use('/api/meetings', requireOwner, meetingsRouter)
app.use('/api/voice-log', requireOwner, voiceLogRouter)
app.use('/api/whatsapp', requireOwner, whatsappRouter)
app.use('/api/school-location', requireOwner, schoolLocationRouter)
// No CORS entry needed for this one: the extension's background worker calls it
// with host_permissions declared in its manifest, which exempts it from CORS
// entirely (unlike a content script or a web page). Auth here is the shared
// X-Extension-Token instead — see src/middleware/extensionAuth.js.
app.use('/api/whatsapp-sync', whatsappSyncRouter)

app.get('/api/health', (_req, res) => res.json({ ok: true }))

app.listen(PORT, () => {
  console.log(`Backend running on http://localhost:${PORT}`)
})
