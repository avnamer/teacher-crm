// Which web pages may call the API from a browser. ALLOWED_ORIGINS
// (comma-separated) overrides the default list in prod.
const DEFAULT_ORIGINS = 'https://comforting-pegasus-780af0.netlify.app,http://localhost:5173'

// Netlify Deploy Previews of this site (one per pull request). Allowed on top of
// the list, so the env var on Render doesn't have to name every PR number.
const DEPLOY_PREVIEW = /^https:\/\/deploy-preview-\d+--comforting-pegasus-780af0\.netlify\.app$/

export function isAllowedOrigin(origin, list = process.env.ALLOWED_ORIGINS || DEFAULT_ORIGINS) {
  // No Origin header: non-browser clients (curl, health checks, server-to-server).
  if (!origin) return true
  return DEPLOY_PREVIEW.test(origin) || list.split(',').map((o) => o.trim()).includes(origin)
}
