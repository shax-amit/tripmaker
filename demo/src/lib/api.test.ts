import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, api, identityToken, waitForPlan } from './api'

afterEach(() => {
  vi.unstubAllGlobals()
  document.cookie = 'nf_jwt=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/'
  localStorage.removeItem('gotrue.user')
})

describe('api client', () => {
  it('sends the Identity token as a Bearer header when signed in', async () => {
    document.cookie = 'nf_jwt=abc.def; path=/'
    expect(identityToken()).toBe('abc.def')
    const fetchMock = vi.fn(async () => Response.json({ trips: [] }))
    vi.stubGlobal('fetch', fetchMock)
    await api.listTrips()
    const init = (fetchMock.mock.calls[0] as unknown[])[1] as RequestInit
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer abc.def')
  })

  it('uses the saved Identity session when the cookie is blocked (site inside a frame)', () => {
    localStorage.setItem('gotrue.user', JSON.stringify({ email: 'a@b.c', token: { access_token: 'from.storage', refresh_token: 'r' } }))
    expect(identityToken()).toBe('from.storage')
    document.cookie = 'nf_jwt=from.cookie; path=/'
    expect(identityToken()).toBe('from.cookie')
    localStorage.setItem('gotrue.user', '{not json')
    document.cookie = 'nf_jwt=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/'
    expect(identityToken()).toBeNull()
  })

  it('sends no Authorization header when signed out', async () => {
    expect(identityToken()).toBeNull()
    const fetchMock = vi.fn(async () => Response.json({ trips: [] }))
    vi.stubGlobal('fetch', fetchMock)
    await api.listTrips()
    const init = (fetchMock.mock.calls[0] as unknown[])[1] as RequestInit
    expect(new Headers(init.headers).has('authorization')).toBe(false)
  })

  it('turns error responses (JSON or not) into ApiError', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('oops', { status: 502 })))
    await expect(api.getTrip('x')).rejects.toMatchObject({ status: 502, message: 'Request failed (502).' })
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ error: 'Nope', details: { a: 'b' } }, { status: 400 })))
    await expect(api.getTrip('x')).rejects.toBeInstanceOf(ApiError)
  })

  it('gives up polling after the timeout', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ id: 'x', status: 'planning' })))
    await expect(waitForPlan('x', { interval: 10, timeout: 30, sleep: async () => {} })).rejects.toMatchObject({ status: 504 })
  })
})
