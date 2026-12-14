// Local test accounts for development on your own computer.
//
// Netlify Identity does not run under `netlify dev` or `npm run dev`, so on localhost the app keeps
// accounts in this browser's localStorage instead. Signing in stores an unsigned "TM-DEV" token in the
// nf_jwt cookie, which the local functions accept only under `netlify dev` (server/identity.ts).
// This file is never active on a deployed site: devAuthEnabled() is false in production builds.

import type { SessionUser } from './auth'

const ACCOUNTS_KEY = 'tripmaker.devAccounts'
const SESSION_KEY = 'tripmaker.devSession'
const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]']

interface StoredAccount {
  id: string
  salt: string
  hash: string
}

export class DevAuthError extends Error {
  code: 'exists' | 'wrong' | 'weak'
  constructor(code: DevAuthError['code'], message: string) {
    super(message)
    this.code = code
  }
}

/** On for the Vite dev server on localhost only (never in a production build or in tests). */
export function devAuthEnabled(): boolean {
  // (typed loosely so this file also type-checks in the server project, which has no Vite types)
  const env = (import.meta as { env?: { DEV?: boolean; MODE?: string } }).env
  if (!env?.DEV || env.MODE === 'test') return false
  return typeof window !== 'undefined' && LOCAL_HOSTS.includes(window.location.hostname)
}

function b64url(obj: unknown): string {
  let bin = ''
  for (const byte of new TextEncoder().encode(JSON.stringify(obj))) bin += String.fromCharCode(byte)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function devToken(user: SessionUser): string {
  return `${b64url({ alg: 'none', typ: 'TM-DEV' })}.${b64url({ sub: user.id, email: user.email })}.local`
}

async function hashPassword(password: string, salt: string): Promise<string> {
  const data = new TextEncoder().encode(`${salt}:${password}`)
  if (globalThis.crypto?.subtle) {
    const digest = await globalThis.crypto.subtle.digest('SHA-256', data)
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
  }
  return `${salt}:${password}` // dev-only fallback where Web Crypto is unavailable
}

const randomId = () =>
  globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `${Date.now().toString(16)}-${Math.random().toString(16).slice(2)}`

export function createDevAuth(storage: Storage = window.localStorage, doc: { cookie: string } = document) {
  const accounts = (): Record<string, StoredAccount> => {
    try {
      return JSON.parse(storage.getItem(ACCOUNTS_KEY) ?? '{}') as Record<string, StoredAccount>
    } catch {
      return {}
    }
  }
  const startSession = (user: SessionUser) => {
    storage.setItem(SESSION_KEY, JSON.stringify(user))
    doc.cookie = `nf_jwt=${encodeURIComponent(devToken(user))}; path=/; SameSite=Lax`
    return user
  }
  const key = (email: string) => email.trim().toLowerCase()

  return {
    current(): SessionUser | null {
      try {
        const u = JSON.parse(storage.getItem(SESSION_KEY) ?? 'null') as SessionUser | null
        return u?.id ? startSession(u) : null // refresh the cookie in case it was cleared
      } catch {
        return null
      }
    },
    async signUp(email: string, password: string): Promise<SessionUser> {
      if (password.length < 8) throw new DevAuthError('weak', 'Use a password of at least 8 characters.')
      const all = accounts()
      if (all[key(email)]) throw new DevAuthError('exists', 'An account with this email already exists. Sign in instead.')
      const salt = randomId()
      const account: StoredAccount = { id: `dev-${randomId()}`, salt, hash: await hashPassword(password, salt) }
      storage.setItem(ACCOUNTS_KEY, JSON.stringify({ ...all, [key(email)]: account }))
      return startSession({ id: account.id, email: key(email) })
    },
    async signIn(email: string, password: string): Promise<SessionUser> {
      const account = accounts()[key(email)]
      if (!account || account.hash !== (await hashPassword(password, account.salt))) {
        throw new DevAuthError('wrong', 'Email or password is incorrect.')
      }
      return startSession({ id: account.id, email: key(email) })
    },
    signOut() {
      storage.removeItem(SESSION_KEY)
      doc.cookie = 'nf_jwt=; path=/; Max-Age=0; SameSite=Lax'
    },
  }
}
