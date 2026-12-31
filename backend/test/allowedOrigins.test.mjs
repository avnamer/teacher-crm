// Run from backend/: node --test test/*.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isAllowedOrigin } from '../src/services/allowedOrigins.js'

const list = 'https://comforting-pegasus-780af0.netlify.app, http://localhost:5173'

test('allows listed origins, no-origin requests and this site\'s deploy previews', () => {
  for (const origin of [
    undefined,
    'https://comforting-pegasus-780af0.netlify.app',
    'http://localhost:5173',
    'https://deploy-preview-130--comforting-pegasus-780af0.netlify.app',
  ]) assert.equal(isAllowedOrigin(origin, list), true, String(origin))
})

test('refuses other sites and look-alikes', () => {
  for (const origin of [
    'https://evil.example',
    'https://deploy-preview-1--other-site.netlify.app',
    'https://deploy-preview-1--comforting-pegasus-780af0.netlify.app.evil.example',
    'http://deploy-preview-1--comforting-pegasus-780af0.netlify.app',
    'https://x-deploy-preview-1--comforting-pegasus-780af0.netlify.app',
  ]) assert.equal(isAllowedOrigin(origin, list), false, origin)
})
