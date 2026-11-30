// Resolves the signed-in Netlify Identity user for an API request.
//
// The browser sends the Identity access token in two ways:
//   - `Authorization: Bearer <jwt>` on fetch() calls (src/lib/api.ts), and
//   - the `nf_jwt` cookie, which is all an <img src="/api/..."> request can carry.
// When Netlify has already verified a bearer token it exposes the claims in
// `globalThis.netlifyIdentityContext.user`. Otherwise the token is checked by asking
// the site's Identity service (`/.netlify/identity/user`), which rejects invalid or expired tokens.

import type { AuthUser } from './types'

interface IdentityClaims {
  sub?: string
  email?: string
}

export interface IdentityEnv {
  /** Claims Netlify verified from the request's Authorization header, if any. */
  verifiedClaims?: IdentityClaims | null
  fetch?: typeof fetch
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
  const claims = env.verifiedClaims
  if (claims?.sub) return { id: claims.sub, email: claims.email }

  const token = bearerToken(req) ?? cookieToken(req)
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
