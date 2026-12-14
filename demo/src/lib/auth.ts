// Thin React wrapper around Netlify Identity (@netlify/identity).
// Identity only works on a deployed site. On your own computer (localhost, `netlify dev`) the app
// uses local test accounts instead (dev-auth.ts), so sign-up, sign-in and saved trips can be tried locally.

import { getUser, handleAuthCallback, login, logout, onAuthChange, signup } from '@netlify/identity'
import { useCallback, useEffect, useState } from 'react'
import { createDevAuth, devAuthEnabled, DevAuthError } from './dev-auth'

export interface SessionUser {
  id: string
  email?: string
}

const toSession = (u: { id: string; email?: string } | null): SessionUser | null => (u ? { id: u.id, email: u.email } : null)

/** A short, plain explanation of a sign-in or sign-up failure. */
export function authErrorMessage(e: unknown, mode: 'signin' | 'signup' = 'signin'): string {
  if (e instanceof DevAuthError) return e.message
  const status = (e as { status?: number } | null)?.status
  const raw = e instanceof Error ? e.message : ''
  if (status === 404 || /not found|not available|MissingIdentity/i.test(raw) || (e as Error | null)?.name === 'MissingIdentityError') {
    return 'Sign-in is not available on this site: Netlify Identity is not enabled.'
  }
  if (e instanceof TypeError || /failed to fetch|network/i.test(raw)) return 'Could not reach the sign-in service. Check your connection and try again.'
  if (/already/i.test(raw)) return 'An account with this email already exists. Sign in instead.'
  if (/email not confirmed/i.test(raw)) return 'Confirm your email first: open the link we sent you.'
  if (mode === 'signup' && /password/i.test(raw)) return 'Choose a longer password (at least 8 characters).'
  if (mode === 'signup' && /email/i.test(raw)) return 'Enter a valid email address.'
  if (status === 400 || status === 401 || /invalid_grant|password/i.test(raw)) return 'Email or password is incorrect.'
  if (status === 429) return 'Too many attempts. Wait a minute and try again.'
  return raw || 'Something went wrong. Please try again.'
}

export function useAuth() {
  const [local] = useState(devAuthEnabled)
  const [dev] = useState(() => (local ? createDevAuth() : null))
  const [user, setUser] = useState<SessionUser | null>(null)
  const [ready, setReady] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  // Bumped on every auth change, so data that depends on the session reloads even when the
  // user id stays the same (signup() emits 'login' before a session exists; login() follows).
  const [version, setVersion] = useState(0)

  useEffect(() => {
    if (dev) {
      // Reading the local session is the external sync this effect exists for.
      // oxlint-disable-next-line react/set-state-in-effect
      setUser(dev.current())
      setReady(true)
      return
    }
    let cancelled = false
    const unsubscribe = onAuthChange((_event, u) => {
      if (cancelled) return
      setUser(toSession(u))
      setVersion((v) => v + 1)
    })
    ;(async () => {
      try {
        // Completes email-confirmation and recovery links (#confirmation_token=...).
        const result = await handleAuthCallback()
        if (result?.type === 'confirmation') setNotice('Your email is confirmed. You are signed in.')
      } catch {
        if (!cancelled) setNotice('That link has expired or was already used.')
      }
      let u = null
      try {
        u = await getUser()
      } catch {
        u = null
      }
      if (!cancelled) {
        setUser(toSession(u))
        setReady(true)
      }
    })()
    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [dev])

  const signIn = useCallback(
    async (email: string, password: string) => {
      const u = dev ? await dev.signIn(email, password) : toSession(await login(email, password))
      setUser(u)
      setVersion((v) => v + 1)
      setNotice(null)
    },
    [dev],
  )

  /** Returns true when the account is active now, false when it waits for email confirmation. */
  const signUp = useCallback(
    async (email: string, password: string) => {
      if (dev) {
        setUser(await dev.signUp(email, password))
        setVersion((v) => v + 1)
        setNotice('Your account is ready and you are signed in.')
        return true
      }
      const u = await signup(email, password)
      if (!u.confirmedAt) return false
      // With autoconfirm on, signup() reports the user as confirmed but does not store a session
      // (no nf_jwt cookie), so the API would answer 401. Log in to create the session.
      const session = await login(email, password)
      setUser(toSession(session))
      setVersion((v) => v + 1)
      setNotice('Your account is ready and you are signed in.')
      return true
    },
    [dev],
  )

  const signOut = useCallback(async () => {
    try {
      if (dev) dev.signOut()
      else await logout()
    } finally {
      setUser(null)
    }
  }, [dev])

  return { user, ready, local, version, notice, clearNotice: () => setNotice(null), signIn, signUp, signOut }
}
