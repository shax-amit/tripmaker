// In-memory fakes for the repo and photo store. Used by server and UI tests (no database needed).

import type { PhotoStore, StoredPhoto, TripRecord, TripRepo } from './types'

export function memoryRepo(): TripRepo & { rows: Map<string, TripRecord> } {
  const rows = new Map<string, TripRecord>()
  let n = 0
  const now = () => new Date(Date.UTC(2027, 0, 1, 0, 0, n++)).toISOString()
  return {
    rows,
    async list(userId) {
      return [...rows.values()].filter((r) => r.userId === userId).reverse()
    },
    async get(id, userId) {
      const r = rows.get(id)
      return r && r.userId === userId ? r : null
    },
    async getForPlanning(id) {
      return rows.get(id) ?? null
    },
    async create({ userId, title, preferences }) {
      const id = `00000000-0000-4000-8000-${String(rows.size + 1).padStart(12, '0')}`
      const t = now()
      const rec: TripRecord = { id, userId, title, status: 'queued', preferences, plan: null, error: null, photoKey: null, createdAt: t, updatedAt: t }
      rows.set(id, rec)
      return rec
    },
    async markPlanning(id) {
      const r = rows.get(id)
      if (!r || r.status !== 'queued') return false
      r.status = 'planning'
      return true
    },
    async complete(id, plan) {
      Object.assign(rows.get(id)!, { status: 'done', plan, error: null })
    },
    async fail(id, error) {
      Object.assign(rows.get(id)!, { status: 'failed', error })
    },
    async delete(id, userId) {
      const r = rows.get(id)
      if (!r || r.userId !== userId) return null
      rows.delete(id)
      return r
    },
    async setPhoto(id, userId, photoKey) {
      const r = rows.get(id)
      if (!r || r.userId !== userId) return false
      r.photoKey = photoKey
      return true
    },
  }
}

export function memoryPhotos(): PhotoStore & { items: Map<string, StoredPhoto> } {
  const items = new Map<string, StoredPhoto>()
  return {
    items,
    async put(key, data, contentType) {
      items.set(key, { data, contentType })
    },
    async get(key) {
      return items.get(key) ?? null
    },
    async delete(key) {
      items.delete(key)
    },
  }
}
