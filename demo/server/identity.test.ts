import { describe, expect, it, vi } from 'vitest'
import { bearerToken, cookieToken, devTokenUser, isLocalDev, platformClaims, resolveUser } from './identity'

const req = (headers: Record<string, string> = {}) => new Request('https://tripmaker.test/api/trips', { headers })

const identityApi = (status: number, body: unknown = {}) =>
  vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => Response.json(body, { status }))

describe('resolveUser (Netlify Identity on the server)', () => {
  it('uses claims Netlify already verified from the bearer token', async () => {
    const fetch = identityApi(500)
    const user = await resolveUser(req({ authorization: 'Bearer t' }), { verifiedClaims: { sub: 'u1', email: 'a@b.c' }, fetch })
    expect(user).toEqual({ id: 'u1', email: 'a@b.c' })
    expect(fetch).not.toHaveBeenCalled()
  })

  it('checks a bearer token with the Identity service', async () => {
    const fetch = identityApi(200, { id: 'u2', email: 'x@y.z' })
    const user = await resolveUser(req({ authorization: 'Bearer abc' }), { fetch })
    expect(user).toEqual({ id: 'u2', email: 'x@y.z' })
    const [url, init] = fetch.mock.calls[0]
    expect(String(url)).toBe('https://tripmaker.test/.netlify/identity/user')
    expect(new Headers(init?.headers).get('authorization')).toBe('Bearer abc')
  })

  it('falls back to the nf_jwt cookie (image requests cannot send headers)', async () => {
    const fetch = identityApi(200, { id: 'u3' })
    const user = await resolveUser(req({ cookie: 'theme=dark; nf_jwt=tok%2Ben; other=1' }), { fetch })
    expect(user).toEqual({ id: 'u3', email: undefined })
    expect(new Headers(fetch.mock.calls[0][1]?.headers).get('authorization')).toBe('Bearer tok+en')
  })

  it('rejects requests without a token, with an invalid token, or when the service is down', async () => {
    expect(await resolveUser(req(), { fetch: identityApi(200, { id: 'x' }) })).toBeNull()
    expect(await resolveUser(req({ authorization: 'Bearer bad' }), { fetch: identityApi(401) })).toBeNull()
    expect(await resolveUser(req({ authorization: 'Bearer ok' }), { fetch: identityApi(200, { email: 'no-id' }) })).toBeNull()
    const down = vi.fn(async () => {
      throw new Error('network')
    })
    expect(await resolveUser(req({ authorization: 'Bearer ok' }), { fetch: down })).toBeNull()
  })

  it('parses tokens defensively', () => {
    expect(bearerToken(req({ authorization: 'Basic abc' }))).toBeNull()
    expect(bearerToken(req({ authorization: 'bearer  xyz ' }))).toBe('xyz')
    expect(cookieToken(req({ cookie: 'nf_jwt=%E0%A4%A' }))).toBeNull()
    expect(cookieToken(req({ cookie: 'not_nf_jwt=1' }))).toBeNull()
  })

  it('reads platform claims from the Netlify global when present', () => {
    expect(platformClaims()).toBeNull()
    ;(globalThis as Record<string, unknown>).netlifyIdentityContext = { user: { sub: 'p1' } }
    expect(platformClaims()).toEqual({ sub: 'p1' })
    delete (globalThis as Record<string, unknown>).netlifyIdentityContext
  })
})

describe('local test accounts on the server (netlify dev only)', () => {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url')
  const devToken = `${b64({ alg: 'none', typ: 'TM-DEV' })}.${b64({ sub: 'dev-1', email: 'd@e.v' })}.local`
  const localReq = (headers: Record<string, string>) => new Request('http://localhost:8888/api/trips', { headers })

  it('accepts a local token only when dev tokens are allowed', async () => {
    const fetch = identityApi(401)
    expect(await resolveUser(localReq({ authorization: `Bearer ${devToken}` }), { allowDevTokens: true, fetch })).toEqual({ id: 'dev-1', email: 'd@e.v' })
    expect(await resolveUser(localReq({ cookie: `nf_jwt=${devToken}` }), { allowDevTokens: true, fetch })).toEqual({ id: 'dev-1', email: 'd@e.v' })
    expect(await resolveUser(localReq({ authorization: `Bearer ${devToken}` }), { fetch })).toBeNull()
  })

  it('reads tokens made by the browser (src/lib/dev-auth.ts)', async () => {
    const { devToken: browserToken } = await import('../src/lib/dev-auth')
    expect(devTokenUser(browserToken({ id: 'dev-9', email: 'z@z.z' }))).toEqual({ id: 'dev-9', email: 'z@z.z' })
  })

  it('rejects tokens that are not local test tokens', () => {
    expect(devTokenUser('abc')).toBeNull()
    expect(devTokenUser(`${b64({ typ: 'JWT' })}.${b64({ sub: 'dev-1' })}.x`)).toBeNull()
    expect(devTokenUser(`${b64({ typ: 'TM-DEV' })}.${b64({ sub: 'real-user' })}.x`)).toBeNull()
  })

  it('allows them only under netlify dev on localhost', () => {
    expect(isLocalDev(localReq({}), { NETLIFY_DEV: 'true' })).toBe(true)
    expect(isLocalDev(localReq({}), {})).toBe(false)
    expect(isLocalDev(req(), { NETLIFY_DEV: 'true' })).toBe(false)
  })
})
