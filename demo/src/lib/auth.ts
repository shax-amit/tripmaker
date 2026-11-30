// Thin React wrapper around Netlify Identity (@netlify/identity).
// Identity only works on a deployed site (not under `npm run dev`); locally you stay signed out
// and the demo plans trips in the browser as before.

import { getUser, handleAuthCallback, login, logout, onAuthChange, signup } from '@netlify/identity'
import { useCallback, useEffect, useState } from 'react'

export interface SessionUser {
  id: string
  email?: string
}

const toSession = (u: { id: string; email?: string } | null): SessionUser | null => (u ? { id: u.id, email: u.email } : null)

export function authErrorMessage(e: unknown): string {
  const status = (e as { status?: number } | null)?.status
  const raw = e instanceof Error ? e.message : ''
  if (status === 400 || /invalid_grant|password/i.test(raw)) return 'Email or password is incorrect.'
  if (status === 422 || /already/i.test(raw)) return 'An account with this email already exists. Sign in instead.'
  if (/not enabled|identity/i.test(raw)) return 'Sign-in is not available on this site yet.'
  return raw || 'Something went wrong. Please try again.'
}

export function useAuth() {
  const [user, setUser] = useState<SessionUser | null>(null)
  const [ready, setReady] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  // Bumped on every auth change, so data that depends on the session reloads even when the
  // user id stays the same (signup() emits 'login' before a session exists; login() follows).
  const [version, setVersion] = useState(0)

  useEffect(() => {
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
      const u = await getUser()
      if (!cancelled) {
        setUser(toSession(u))
        setReady(true)
      }
    })()
    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [])

  const signIn = useCallback(async (email: string, password: string) => {
    const u = await login(email, password)
    setUser(toSession(u))
    setVersion((v) => v + 1)
  }, [])

  /** Returns true when the account is active now, false when it waits for email confirmation. */
  const signUp = useCallback(async (email: string, password: string) => {
    const u = await signup(email, password)
    if (!u.confirmedAt) return false
    // With autoconfirm on, signup() reports the user as confirmed but does not store a session
    // (no nf_jwt cookie), so the API would answer 401. Log in to create the session.
    const session = await login(email, password)
    setUser(toSession(session))
    setVersion((v) => v + 1)
    return true
  }, [])

  const signOut = useCallback(async () => {
    try {
      await logout()
    } finally {
      setUser(null)
    }
  }, [])

  return { user, ready, version, notice, clearNotice: () => setNotice(null), signIn, signUp, signOut }
}
