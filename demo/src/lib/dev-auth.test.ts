import { describe, expect, it } from 'vitest'
import { authErrorMessage } from './auth'
import { createDevAuth, devAuthEnabled, devToken } from './dev-auth'

function memoryStorage(): Storage {
  const m = new Map<string, string>()
  return {
    get length() {
      return m.size
    },
    clear: () => m.clear(),
    getItem: (k) => m.get(k) ?? null,
    key: (i) => [...m.keys()][i] ?? null,
    removeItem: (k) => void m.delete(k),
    setItem: (k, v) => void m.set(k, v),
  }
}

describe('local test accounts (dev-auth)', () => {
  it('is off in tests and production builds', () => {
    expect(devAuthEnabled()).toBe(false)
  })

  it('creates an account, signs in and out, and keeps the session', async () => {
    const storage = memoryStorage()
    const doc = { cookie: '' }
    const auth = createDevAuth(storage, doc)
    const u = await auth.signUp('Dana@Example.com ', 'long-enough')
    expect(u.email).toBe('dana@example.com')
    expect(u.id).toMatch(/^dev-/)
    expect(doc.cookie).toMatch(/^nf_jwt=/)
    expect(createDevAuth(storage, doc).current()).toEqual(u)

    auth.signOut()
    expect(auth.current()).toBeNull()
    expect(doc.cookie).toMatch(/Max-Age=0/)

    await expect(auth.signIn('dana@example.com', 'wrong-password')).rejects.toThrow('Email or password is incorrect.')
    expect(await auth.signIn('DANA@example.com', 'long-enough')).toEqual(u)
  })

  it('refuses duplicate emails and short passwords, and never stores the password', async () => {
    const storage = memoryStorage()
    const auth = createDevAuth(storage, { cookie: '' })
    await expect(auth.signUp('a@b.co', 'short')).rejects.toThrow(/at least 8/)
    await auth.signUp('a@b.co', 'long-enough')
    await expect(auth.signUp('A@B.co', 'another-one')).rejects.toThrow(/already exists/)
    expect(storage.getItem('tripmaker.devAccounts')).not.toContain('long-enough')
  })

  it('makes JWT-shaped, unsigned tokens that carry the local user', () => {
    const [header, payload, sig] = devToken({ id: 'dev-123', email: 'dana@example.com' }).split('.')
    const decode = (part: string) => JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/')))
    expect(decode(header)).toEqual({ alg: 'none', typ: 'TM-DEV' })
    expect(decode(payload)).toEqual({ sub: 'dev-123', email: 'dana@example.com' })
    expect(sig).toBe('local')
  })
})

describe('authErrorMessage', () => {
  it('explains common failures in plain words', () => {
    expect(authErrorMessage(Object.assign(new Error('Not Found'), { status: 404 }))).toMatch(/Netlify Identity is not enabled/)
    expect(authErrorMessage(new TypeError('Failed to fetch'))).toMatch(/Could not reach/)
    expect(authErrorMessage(Object.assign(new Error('invalid_grant'), { status: 400 }))).toBe('Email or password is incorrect.')
    expect(authErrorMessage(Object.assign(new Error('Password should be at least 8 characters'), { status: 422 }), 'signup')).toMatch(/longer password/)
    expect(authErrorMessage(Object.assign(new Error('Unable to validate email address'), { status: 422 }), 'signup')).toMatch(/valid email/)
    expect(authErrorMessage(Object.assign(new Error('Email not confirmed'), { status: 401 }))).toMatch(/Confirm your email/)
    expect(authErrorMessage(Object.assign(new Error('x'), { status: 429 }))).toMatch(/Too many/)
    expect(authErrorMessage(null)).toMatch(/Something went wrong/)
  })
})
