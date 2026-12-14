import { useState } from 'react'
import type { FormEvent } from 'react'
import { authErrorMessage } from '../lib/auth'
import type { SessionUser } from '../lib/auth'

interface Props {
  user: SessionUser | null
  ready: boolean
  /** Local test accounts (localhost), not Netlify Identity. */
  local?: boolean
  onSignIn: (email: string, password: string) => Promise<void>
  onSignUp: (email: string, password: string) => Promise<boolean>
  onSignOut: () => Promise<void>
}

type Mode = 'signin' | 'signup'

export function AuthPanel({ user, ready, local = false, onSignIn, onSignUp, onSignOut }: Props) {
  const [mode, setMode] = useState<Mode | null>(null)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ tone: 'error' | 'ok'; text: string } | null>(null)

  if (!ready) return <div className="auth" aria-hidden="true" />

  if (user) {
    return (
      <div className="auth">
        <span className="auth-email">
          Signed in as <strong>{user.email ?? 'you'}</strong>
        </span>
        <button type="button" className="link" onClick={() => void onSignOut()}>
          Sign out
        </button>
      </div>
    )
  }

  const open = (m: Mode) => {
    setMode(m)
    setMessage(null)
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setMessage(null)
    try {
      if (mode === 'signin') {
        await onSignIn(email.trim(), password)
        setMode(null)
      } else {
        const active = await onSignUp(email.trim(), password)
        if (active) setMode(null)
        else setMessage({ tone: 'ok', text: `Almost there. Open the link we sent to ${email.trim()} to confirm your account, then sign in.` })
      }
    } catch (err) {
      setMessage({ tone: 'error', text: authErrorMessage(err, mode ?? 'signin') })
    } finally {
      setBusy(false)
    }
  }

  if (mode === null) {
    return (
      <div className="auth">
        <button type="button" className="auth-open" onClick={() => open('signin')}>
          Sign in
        </button>
        <button type="button" className="auth-open auth-open-primary" onClick={() => open('signup')}>
          Create account
        </button>
      </div>
    )
  }

  const signup = mode === 'signup'
  return (
    <div className="auth">
      <form className="auth-card" onSubmit={submit} aria-labelledby="auth-title">
        <h2 id="auth-title" className="auth-title">
          {signup ? 'Create your account' : 'Sign in'}
        </h2>
        <p className="auth-sub">Save your trips and plan any city with the AI agents.</p>
        {local && (
          <p className="auth-local">
            Local test mode: on this computer, accounts are kept only in this browser. The live site uses real accounts.
          </p>
        )}
        <label className="field">
          <span>Email</span>
          <input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label className="field">
          <span>Password</span>
          <input
            type="password"
            autoComplete={signup ? 'new-password' : 'current-password'}
            required
            minLength={8}
            aria-describedby={signup ? 'password-hint' : undefined}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        {signup && (
          <small id="password-hint" className="auth-hint">
            At least 8 characters.
          </small>
        )}
        {message && (
          <p className={`notice notice-${message.tone === 'error' ? 'error' : 'ok'}`} role={message.tone === 'error' ? 'alert' : 'status'}>
            {message.text}
          </p>
        )}
        <button type="submit" className="primary" disabled={busy}>
          {busy ? 'Please wait…' : signup ? 'Create account' : 'Sign in'}
        </button>
        <p className="auth-switch">
          {signup ? 'Already have an account?' : 'No account yet?'}{' '}
          <button type="button" className="link" onClick={() => open(signup ? 'signin' : 'signup')}>
            {signup ? 'Sign in instead' : 'Create one'}
          </button>
          <span aria-hidden="true"> · </span>
          <button type="button" className="link muted-link" onClick={() => setMode(null)}>
            Cancel
          </button>
        </p>
      </form>
    </div>
  )
}
