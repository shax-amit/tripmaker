-- Trips saved by signed-in users (Netlify Identity user id).
-- Applied automatically by Netlify on deploy. Never edit after it has been deployed:
-- add a new migration instead (netlify database migrations new -d "<purpose>").

CREATE TABLE IF NOT EXISTS trips (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      text        NOT NULL,
  title        text        NOT NULL,
  status       text        NOT NULL DEFAULT 'queued'
               CHECK (status IN ('queued', 'planning', 'done', 'failed')),
  preferences  jsonb       NOT NULL,
  plan         jsonb,
  error        text,
  photo_key    text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS trips_user_created_idx ON trips (user_id, created_at DESC);
