import { useRef, useState } from 'react'
import { api } from '../lib/api'
import type { Trip } from '../lib/api'

const MAX_BYTES = 4 * 1024 * 1024
const TYPES = ['image/jpeg', 'image/png', 'image/webp']

interface Props {
  trip: Trip
  onChange: (hasPhoto: boolean) => void
}

/** Cover photo for a saved trip, stored in Netlify Blobs through /api/trips/:id/photo. */
export function TripPhoto({ trip, onChange }: Props) {
  const input = useRef<HTMLInputElement>(null)
  const [version, setVersion] = useState(trip.updatedAt)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const upload = async (file: File) => {
    setError(null)
    if (!TYPES.includes(file.type)) return setError('Choose a JPEG, PNG or WebP image.')
    if (file.size > MAX_BYTES) return setError('Photos can be up to 4 MB.')
    setBusy(true)
    try {
      await api.uploadPhoto(trip.id, file)
      setVersion(String(Date.now()))
      onChange(true)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Upload failed.')
    } finally {
      setBusy(false)
      if (input.current) input.current.value = ''
    }
  }

  const remove = async () => {
    setBusy(true)
    setError(null)
    try {
      await api.deletePhoto(trip.id)
      onChange(false)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not remove the photo.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="trip-photo">
      {trip.hasPhoto && <img src={api.photoUrl(trip.id, version)} alt={`Cover photo for ${trip.title}`} />}
      <div className="trip-photo-actions">
        <label className="link file-label">
          {busy ? 'Saving…' : trip.hasPhoto ? 'Replace photo' : 'Add a cover photo'}
          <input
            ref={input}
            type="file"
            accept={TYPES.join(',')}
            disabled={busy}
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) void upload(f)
            }}
          />
        </label>
        {trip.hasPhoto && (
          <button type="button" className="link muted-link" onClick={() => void remove()} disabled={busy}>
            Remove photo
          </button>
        )}
        <span className="muted">Saved with your trip. JPEG, PNG or WebP, up to 4 MB.</span>
      </div>
      {error && (
        <p className="notice notice-error" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}
