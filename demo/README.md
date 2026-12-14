# TripMaker — web app (front end + Netlify backend)

The deployed TripMaker app. "From" and "To" are free text: type any city.
Signed out, it is a browser-only demo over sample data (Tel Aviv, New York or London to Barcelona, Rome or Paris)
and nothing is saved. Signed in, **AI agents** research any city on the server, and the trip is saved to your account.

## Architecture (ADR-006)

```
Browser (React + Vite)
  │  @netlify/identity  ── sign up / sign in / sign out (session cookie nf_jwt)
  │  fetch /api/...      ── same-origin, cookie sent automatically
  ▼
Netlify Functions (the only way into the backend)
  trips.mts        GET/POST /api/trips, GET/DELETE /api/trips/:id
  trip-photo.mts   GET/PUT/DELETE /api/trips/:id/photo
  plan-trip.mts    Background Function: AI agents research the trip, the planner builds it (up to 15 min)
  │                     │                       │
  ▼                     ▼                       ▼
Netlify Database      Netlify Blobs
(Postgres, table      (store "trip-photos",    Netlify AI Gateway → Claude
 "trips")              cover photos)            (no API key in the project)
```

How a signed-in plan runs:
1. `POST /api/trips` validates the request (same FR-001 rules as the form), saves it as `queued`, and starts the background function. Answers `202`.
2. `plan-trip` claims the trip (`queued → planning`). Two AI agents research it in parallel (`server/agents.ts`):
   **Flights & Hotels** (airports, time zones, typical flights, two hotels per budget tier) and
   **Attractions & Routes** (attractions by neighbourhood, restaurants, weather, transport cost).
   Each answers through a forced tool call with a JSON schema, and the answer is validated and cleaned.
   The deterministic planner then picks flights and a hotel, builds the days, and the Budget agent audits and replans.
   The plan (`done`) or the error (`failed`) is saved. A retried call never plans twice.
3. The browser polls `GET /api/trips/:id` every second until it is `done`, then replays the agents' log.

Every handler checks the signed-in user and only returns that user's trips and photos.

| Path | What it is |
|---|---|
| `src/` | Front end. `src/lib/planner.ts` is the planner, shared with the server |
| `server/handlers.ts` | All API logic, as plain functions (unit-tested without Netlify) |
| `server/agents.ts` | The AI agents: prompts, tool schemas, validation of the model's answers |
| `server/llm.ts` | Claude through Netlify AI Gateway (`@anthropic-ai/sdk`) |
| `src/lib/places.ts` | Free-text city matching for the sample cities (names, codes, Hebrew names) |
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
4. **AI Gateway:** on by default on credit-based plans; it starts working after the first production deploy.
   The default model is `claude-haiku-5-5` (fast, and about 20 times cheaper than Sonnet, which matters on the
   Free plan's 300 credits a month). Set the environment variable `TRIPMAKER_AI_MODEL` to use another, for example
   `claude-sonnet-5-5`. Without AI Gateway, only the sample cities can be planned.
5. **Visibility:** *Manage → Who can see it → Public*, so other people can open the site.

Netlify Identity only works on deployed sites (production or Deploy Previews). On `localhost` the app uses
**local test accounts** instead (`src/lib/dev-auth.ts`): "Create account" and "Sign in" work, the accounts live only
in that browser, and the local functions accept them only under `netlify dev` (`server/identity.ts`).

**AI agents on your computer.** Link the folder to the Netlify site once (`npx netlify-cli login`, then
`npx netlify-cli link`). Known limits of local AI Gateway calls:
- On the **Free plan**, AI Gateway refuses calls from your computer (`free_direct_disabled`); the agents run only
  on deployed sites (production or Deploy Previews). Locally, sample cities then fall back to sample data.
- If it reports `mismatched_client_ip`, start with IPv4 first (PowerShell):
  `$env:NODE_OPTIONS="--dns-result-order=ipv4first"; npx netlify-cli dev`.
- Do not create a `.env` with `ANTHROPIC_API_KEY` from `.env.example`: a key you set replaces AI Gateway's key.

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
