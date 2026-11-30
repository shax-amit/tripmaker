// In-memory stand-in for @netlify/identity used by every UI test (see test-setup.ts).
type User = { id: string; email?: string; confirmedAt?: string }
type Listener = (event: string, user: User | null) => void

const state: {
  user: User | null
  listeners: Set<Listener>
  callback: unknown
  autoconfirm: boolean
  accounts: Map<string, string>
} = {
  user: null,
  listeners: new Set(),
  callback: null,
  autoconfirm: true,
  accounts: new Map(),
}

const emit = (event: string, user: User | null = state.user) => state.listeners.forEach((l) => l(event, user))

export const identityMock = {
  reset() {
    state.user = null
    state.listeners.clear()
    state.callback = null
    state.autoconfirm = true
    state.accounts.clear()
  },
  hasSession() {
    return state.user !== null
  },
  setUser(u: User | null) {
    state.user = u
  },
  setCallback(result: unknown) {
    state.callback = result
  },
  setAutoconfirm(v: boolean) {
    state.autoconfirm = v
  },
}

export const getUser = async () => state.user
export const handleAuthCallback = async () => {
  if (state.callback instanceof Error) throw state.callback
  return state.callback
}
export const onAuthChange = (l: Listener) => {
  state.listeners.add(l)
  return () => state.listeners.delete(l)
}
export const login = async (email: string, password: string) => {
  const known = state.accounts.get(email)
  if (password !== 'correct-horse' && password !== known) throw Object.assign(new Error('invalid_grant'), { status: 400 })
  state.user = { id: known ? 'u-2' : 'u-1', email, confirmedAt: '2026-01-01' }
  emit('login')
  return state.user
}
// Like the real library: signup() never creates a session, even when autoconfirm is on.
export const signup = async (email: string, password: string) => {
  if (email === 'taken@example.com') throw Object.assign(new Error('A user with this email address has already been registered'), { status: 422 })
  state.accounts.set(email, password)
  const user = { id: 'u-2', email, confirmedAt: state.autoconfirm ? '2026-01-01' : undefined }
  // The real library emits 'login' here although no session (cookie) exists yet.
  if (state.autoconfirm) emit('login', user)
  return user
}
export const logout = async () => {
  state.user = null
  emit('logout')
}
