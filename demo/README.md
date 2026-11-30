# TripMaker — web app (front end + Netlify backend)

The deployed TripMaker app. Signed out, it is a browser-only demo: the four agents from
`docs/Architecture.md` are simulated in TypeScript over sample data and nothing is saved.
Signed in, trips are planned **on the server** and saved to your account.

## Architecture (ADR-006)

```
Browser (React + Vite)
  │  @netlify/identity  ── sign up / sign in / sign out (session cookie nf_jwt)
  │  fetch /api/...      ── same-origin, cookie sent automatically
  ▼
Netlify Functions (the only way into the backend)
  trips.mts        GET/POST /api/trips, GET/DELETE /api/trips/:id
  trip-photo.mts   GET/PUT/DELETE /api/trips/:id/photo
  plan-trip.mts    Background Function: plans a queued trip (up to 15 min)
  │                     │
  ▼                     ▼
Netlify Database      Netlify Blobs
(Postgres, table      (store "trip-photos",
 "trips")              cover photos)
```

How a signed-in plan runs:
1. `POST /api/trips` validates the request (same FR-001 rules as the form), saves it as `queued`, and starts the background function. Answers `202`.
2. `plan-trip` claims the trip (`queued → planning`), runs the planner, and saves the plan (`done`) or the error (`failed`). A retried call never plans twice.
3. The browser polls `GET /api/trips/:id` every second until it is `done`, then replays the agents' log.

Every handler checks the signed-in user and only returns that user's trips and photos.

| Path | What it is |
|---|---|
| `src/` | Front end. `src/lib/planner.ts` is the planner, shared with the server |
| `server/handlers.ts` | All API logic, as plain functions (unit-tested without Netlify) |
| `server/preferences.ts` | Parses and validates untrusted request bodies |
| `server/netlify-deps.ts` | Production wiring: Identity, Database, Blobs |
| `netlify/functions/` | Function entry points (thin wrappers) |
| `netlify/database/migrations/` | Postgres schema, applied by Netlify on each deploy |

## One-time setup in Netlify

1. **Identity:** *Manage → Users and sign-in → Enable Identity.*
   Registration *Open* lets anyone sign up. Turning on *Autoconfirm* skips the confirmation email (handy for a class demo).
2. **Database:** nothing to do. Because `@netlify/database` is a dependency, Netlify creates the database
   on the first deploy and applies the migration. (Requires a credit-based plan; the database uses credits.)
3. **Blobs:** nothing to do. The `trip-photos` store is created on first upload.
4. **Visibility:** *Manage → Who can see it → Public*, so other people can open the site.

Sign-in only works on deployed sites (production or Deploy Previews), not on `localhost`.

## Run locally

```bash
cd demo
npm install
npm run dev        # front end only, http://localhost:5173 — signed-out demo mode
```

To run the functions, database and blobs locally as well, use the Netlify CLI from the repo root:

```bash
npx netlify-cli dev     # serves the site and /api/* together; starts a local Postgres
```

## Tests and coverage

```bash
npm test           # Vitest: planner, validation, budget, API handlers, UI (with the real handlers + in-memory storage)
npm run coverage   # coverage report, thresholds enforced
```

## Changing the database

Never edit a migration that has been deployed. Add a new file instead:

```bash
npx netlify-cli database migrations new -d "add trip notes"
```

## Deploy

Pushing to `main` deploys to production. Every pull request gets a Deploy Preview with its own database branch.
The root `netlify.toml` sets base `demo`, build command `npm ci && npm run build`, publish `dist`.
