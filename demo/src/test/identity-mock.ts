// In-memory stand-in for @netlify/identity used by every UI test (see test-setup.ts).
type User = { id: string; email?: string; confirmedAt?: string }
type Listener = (event: string, user: User | null) => void

const state: { user: User | null; listeners: Set<Listener>; callback: unknown; autoconfirm: boolean } = {
  user: null,
  listeners: new Set(),
  callback: null,
  autoconfirm: true,
}

const emit = (event: string) => state.listeners.forEach((l) => l(event, state.user))

export const identityMock = {
  reset() {
    state.user = null
    state.listeners.clear()
    state.callback = null
    state.autoconfirm = true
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
  if (password !== 'correct-horse') throw Object.assign(new Error('invalid_grant'), { status: 400 })
  state.user = { id: 'u-1', email, confirmedAt: '2026-01-01' }
  emit('login')
  return state.user
}
export const signup = async (email: string) => {
  if (email === 'taken@example.com') throw Object.assign(new Error('A user with this email address has already been registered'), { status: 422 })
  const user = { id: 'u-2', email, confirmedAt: state.autoconfirm ? '2026-01-01' : undefined }
  if (state.autoconfirm) {
    state.user = user
    emit('login')
  }
  return user
}
export const logout = async () => {
  state.user = null
  emit('logout')
}
