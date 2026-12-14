// Resolves the signed-in Netlify Identity user for an API request.
//
// The browser sends the Identity access token in two ways:
//   - `Authorization: Bearer <jwt>` on fetch() calls (src/lib/api.ts), and
//   - the `nf_jwt` cookie, which is all an <img src="/api/..."> request can carry.
// When Netlify has already verified a bearer token it exposes the claims in
// `globalThis.netlifyIdentityContext.user`. Otherwise the token is checked by asking
// the site's Identity service (`/.netlify/identity/user`), which rejects invalid or expired tokens.
//
// Local development: Netlify Identity does not run under `netlify dev`, so the browser uses local
// test accounts (src/lib/dev-auth.ts) with an unsigned "TM-DEV" token. Those tokens are accepted only
// when `allowDevTokens` is set, which production never does (see isLocalDev).

import type { AuthUser } from './types'

interface IdentityClaims {
  sub?: string
  email?: string
}

export interface IdentityEnv {
  /** Claims Netlify verified from the request's Authorization header, if any. */
  verifiedClaims?: IdentityClaims | null
  fetch?: typeof fetch
  /** Accept local test-account tokens. Only true under `netlify dev` on localhost. */
  allowDevTokens?: boolean
}

const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]']

/** True only when running under `netlify dev` and the request is for a local address. */
export function isLocalDev(req: Request, env: Record<string, string | undefined> = process.env): boolean {
  if (env.NETLIFY_DEV !== 'true') return false
  try {
    return LOCAL_HOSTS.includes(new URL(req.url).hostname)
  } catch {
    return false
  }
}

function decodePart(part: string): Record<string, unknown> | null {
  try {
    const json = JSON.parse(Buffer.from(part.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'))
    return typeof json === 'object' && json !== null ? (json as Record<string, unknown>) : null
  } catch {
    return null
  }
}

/** The user in a local test-account token (header typ "TM-DEV"), or null if it is not one. */
export function devTokenUser(token: string): AuthUser | null {
  const [h, p] = token.split('.')
  if (!h || !p) return null
  const header = decodePart(h)
  const payload = decodePart(p)
  if (header?.typ !== 'TM-DEV' || typeof payload?.sub !== 'string' || !payload.sub.startsWith('dev-')) return null
  return { id: payload.sub, email: typeof payload.email === 'string' ? payload.email : undefined }
}

export function bearerToken(req: Request): string | null {
  const header = req.headers.get('authorization') ?? ''
  const match = /^Bearer\s+(.+)$/i.exec(header.trim())
  return match ? match[1] : null
}

export function cookieToken(req: Request): string | null {
  const cookies = req.headers.get('cookie') ?? ''
  const match = /(?:^|;\s*)nf_jwt=([^;]+)/.exec(cookies)
  if (!match) return null
  try {
    return decodeURIComponent(match[1])
  } catch {
    return null
  }
}

export async function resolveUser(req: Request, env: IdentityEnv = {}): Promise<AuthUser | null> {
  const token = bearerToken(req) ?? cookieToken(req)
  if (env.allowDevTokens && token) {
    const dev = devTokenUser(token)
    if (dev) return dev
  }

  const claims = env.verifiedClaims
  if (claims?.sub) return { id: claims.sub, email: claims.email }
  if (!token) return null

  const doFetch = env.fetch ?? fetch
  try {
    const res = await doFetch(new URL('/.netlify/identity/user', req.url), {
      headers: { Authorization: `Bearer ${token}` },
    })
    if (!res.ok) return null
    const user = (await res.json()) as { id?: unknown; email?: unknown }
    if (typeof user.id !== 'string' || !user.id) return null
    return { id: user.id, email: typeof user.email === 'string' ? user.email : undefined }
  } catch {
    return null
  }
}

/** Claims Netlify attaches when the request carried a valid Identity bearer token. */
export function platformClaims(): IdentityClaims | null {
  const ctx = (globalThis as { netlifyIdentityContext?: { user?: IdentityClaims } }).netlifyIdentityContext
  return ctx?.user ?? null
}
