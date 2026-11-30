import { useState } from 'react'
import type { FormEvent } from 'react'
import { authErrorMessage } from '../lib/auth'
import type { SessionUser } from '../lib/auth'

interface Props {
  user: SessionUser | null
  ready: boolean
  onSignIn: (email: string, password: string) => Promise<void>
  onSignUp: (email: string, password: string) => Promise<boolean>
  onSignOut: () => Promise<void>
}

export function AuthPanel({ user, ready, onSignIn, onSignUp, onSignOut }: Props) {
  const [open, setOpen] = useState(false)
  const [mode, setMode] = useState<'signin' | 'signup'>('signin')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ tone: 'error' | 'ok'; text: string } | null>(null)

  if (!ready) return <div className="auth" aria-hidden="true" />

  if (user) {
    return (
      <div className="auth">
        <span className="auth-email">{user.email ?? 'Signed in'}</span>
        <button type="button" className="link" onClick={() => void onSignOut()}>
          Sign out
        </button>
      </div>
    )
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setMessage(null)
    try {
      if (mode === 'signin') {
        await onSignIn(email.trim(), password)
        setOpen(false)
      } else {
        const active = await onSignUp(email.trim(), password)
        if (active) setOpen(false)
        else setMessage({ tone: 'ok', text: `Almost there. Open the link we sent to ${email.trim()} to confirm your account.` })
      }
    } catch (err) {
      setMessage({ tone: 'error', text: authErrorMessage(err) })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="auth">
      {!open && (
        <button type="button" className="auth-open" onClick={() => setOpen(true)}>
          Sign in to save trips
        </button>
      )}
      {open && (
        <form className="auth-form" onSubmit={submit} aria-label={mode === 'signin' ? 'Sign in' : 'Create account'}>
          <label className="field">
            <span>Email</span>
            <input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          <label className="field">
            <span>Password</span>
            <input
              type="password"
              autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          <div className="auth-actions">
            <button type="submit" className="primary small" disabled={busy}>
              {busy ? 'Please wait…' : mode === 'signin' ? 'Sign in' : 'Create account'}
            </button>
            <button
              type="button"
              className="link"
              onClick={() => {
                setMode(mode === 'signin' ? 'signup' : 'signin')
                setMessage(null)
              }}
            >
              {mode === 'signin' ? 'New here? Create an account' : 'Have an account? Sign in'}
            </button>
            <button type="button" className="link muted-link" onClick={() => setOpen(false)}>
              Cancel
            </button>
          </div>
          {message && (
            <p className={`notice notice-${message.tone === 'error' ? 'error' : 'ok'}`} role={message.tone === 'error' ? 'alert' : 'status'}>
              {message.text}
            </p>
          )}
        </form>
      )}
    </div>
  )
}
