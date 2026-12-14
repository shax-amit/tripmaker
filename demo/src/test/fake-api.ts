// Routes window.fetch('/api/...') to the real server handlers with in-memory storage,
// so UI tests exercise the same API code that runs in Netlify Functions.
import { vi } from 'vitest'
import { handlePhoto, handleTrips, runPlan } from '../../server/handlers'
import { memoryPhotos, memoryRepo } from '../../server/testing'
import type { AuthUser, Deps } from '../../server/types'

export function installFakeApi(opts: { user: () => AuthUser | null; planImmediately?: boolean; research?: Deps['research'] }) {
  const repo = memoryRepo()
  const photos = memoryPhotos()
  const deps: Deps = {
    getUser: async () => opts.user(),
    repo,
    photos,
    enqueuePlan: async (id) => {
      if (opts.planImmediately !== false) await runPlan(id, { repo, research: opts.research })
    },
    research: opts.research,
  }
  const calls: string[] = []
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), 'https://tripmaker.test')
    const req = new Request(url, init)
    calls.push(`${req.method} ${url.pathname}`)
    const photo = url.pathname.match(/^\/api\/trips\/([^/]+)\/photo$/)
    if (photo) return handlePhoto(req, photo[1], deps)
    const one = url.pathname.match(/^\/api\/trips\/([^/]+)$/)
    if (one) return handleTrips(req, one[1], deps)
    if (url.pathname === '/api/trips') return handleTrips(req, undefined, deps)
    return new Response('Not found', { status: 404 })
  })
  vi.stubGlobal('fetch', fetchMock)
  return { repo, photos, calls, fetchMock, runPlan: (id: string) => runPlan(id, { repo, research: opts.research }) }
}
