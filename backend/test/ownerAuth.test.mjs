// Run from backend/: node --test test/*.test.mjs
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { makeRequireOwner } from '../src/middleware/ownerAuth.js'
import { isOwnerCalendar } from '../src/services/googleOwner.js'

async function run(getUser, authorization) {
  const req = { get: name => (name.toLowerCase() === 'authorization' ? authorization : undefined) }
  const out = { status: null, passed: false }
  const res = { status(s) { out.status = s; return this }, json() { return this } }
  await makeRequireOwner({ getUser, ownerEmail: 'owner@example.com' })(req, res, () => { out.passed = true })
  return out
}

const userWith = email => async () => ({ data: { user: { email } }, error: null })

test('no token is rejected without asking Supabase', async () => {
  let asked = false
  const out = await run(async () => { asked = true }, undefined)
  assert.deepEqual(out, { status: 401, passed: false })
  assert.equal(asked, false)
})

test('a token Supabase rejects gets 401', async () => {
  const out = await run(async () => ({ data: { user: null }, error: { status: 403 } }), 'Bearer bad')
  assert.deepEqual(out, { status: 401, passed: false })
})

test('a valid token of another account gets 403', async () => {
  assert.deepEqual(await run(userWith('other@example.com'), 'Bearer x'), { status: 403, passed: false })
})

test('the owner passes, whatever the letter case', async () => {
  assert.deepEqual(await run(userWith('Owner@Example.com'), 'Bearer x'), { status: null, passed: true })
})

test('Supabase being unreachable gives 503, never a pass', async () => {
  const thrown = await run(async () => { throw new TypeError('fetch failed') }, 'Bearer x')
  assert.deepEqual(thrown, { status: 503, passed: false })
  const returned = await run(async () => ({ data: { user: null }, error: { status: 0 } }), 'Bearer x')
  assert.deepEqual(returned, { status: 503, passed: false })
})

test('only the owner calendar may be connected', () => {
  assert.equal(isOwnerCalendar('Owner@Example.com', 'owner@example.com'), true)
  assert.equal(isOwnerCalendar('other@example.com', 'owner@example.com'), false)
  assert.equal(isOwnerCalendar(undefined, 'owner@example.com'), false)
})

// ─── The real server: every protected route refuses an anonymous request ───
const PORT = 3999
const BASE = `http://localhost:${PORT}`
let server

before(async () => {
  server = spawn(process.execPath, ['server.js'], {
    cwd: fileURLToPath(new URL('..', import.meta.url)),
    // Fake values: nothing here may reach a real service.
    env: {
      ...process.env, PORT: String(PORT), SUPABASE_URL: 'http://127.0.0.1:1', SUPABASE_SERVICE_KEY: 'fake',
      ANTHROPIC_API_KEY: 'fake', GOOGLE_CLIENT_ID: 'fake', GOOGLE_CLIENT_SECRET: 'fake',
      GOOGLE_REDIRECT_URI: `${BASE}/api/google/callback`, WHATSAPP_EXTENSION_TOKEN: 'fake',
    },
    stdio: 'ignore',
  })
  for (let i = 0; i < 100; i++) {
    try { await fetch(`${BASE}/api/health`); return } catch { await new Promise(r => setTimeout(r, 100)) }
  }
  throw new Error('server did not start')
})

after(() => server?.kill())

const PROTECTED = [
  ['GET', '/api/google/status'],
  ['POST', '/api/google/sync-meetings'],
  ['POST', '/api/google/create-event'],
  ['POST', '/api/meetings/analyze'],
  ['POST', '/api/meetings/merge'],
  ['POST', '/api/meetings/short-summary'],
  ['POST', '/api/voice-log/analyze'],
  ['POST', '/api/voice-log/admin-tasks'],
  ['GET', '/api/whatsapp/status'],
  ['POST', '/api/whatsapp/bulk-send'],
  ['POST', '/api/school-location/resolve'],
]

for (const [method, path] of PROTECTED) {
  test(`${method} ${path} refuses an anonymous request`, async () => {
    const res = await fetch(`${BASE}${path}`, { method })
    assert.equal(res.status, 401)
  })
}

test('health stays open', async () => {
  assert.equal((await fetch(`${BASE}/api/health`)).status, 200)
})

test('Google connect stays reachable from a plain browser tab', async () => {
  const res = await fetch(`${BASE}/api/google/auth`, { redirect: 'manual' })
  assert.equal(res.status, 302)
})

test('the callback does not echo input back as HTML', async () => {
  const res = await fetch(`${BASE}/api/google/callback?error=${encodeURIComponent('<script>x</script>')}`)
  assert.equal(res.status, 400)
  assert.match(res.headers.get('content-type'), /^text\/plain/)
})

test('the WhatsApp extension keeps its own token check', async () => {
  const res = await fetch(`${BASE}/api/whatsapp-sync/targets`)
  assert.equal(res.status, 401)
})

test('a browser preflight may send the Authorization header', async () => {
  const res = await fetch(`${BASE}/api/voice-log/analyze`, {
    method: 'OPTIONS',
    headers: { Origin: 'http://localhost:5173', 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'authorization,content-type' },
  })
  assert.equal(res.status, 204)
  assert.match(res.headers.get('access-control-allow-headers'), /authorization/i)
})
