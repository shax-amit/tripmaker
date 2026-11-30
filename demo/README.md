# TripMaker — client-side demo

A lean, browser-only version of TripMaker for reviewing **what the product does** before any backend exists.
No server, no AI, no database: the four agents from `docs/Architecture.md` are simulated in TypeScript over static sample data.

## What it shows (taken from the PRD)

| PRD requirement | In the demo |
|---|---|
| FR-001 Input validation | Form rejects departure < today + 3 days, return ≤ departure, same origin/destination, budget ≤ 0 |
| FR-002 Flights | Ranked by 50% price + 30% duration + 20% stops; best option recommended |
| FR-003 Hotels | Chosen by budget style; downgraded during budget replanning |
| FR-004 Daily plans | One plan per day, one neighbourhood per day, must-see first, skipped categories never appear, opening-hour rules |
| FR-005 Budget | Port of `calculate_budget_variance`: 10% reserve, OK / LOW_BUFFER / OVER_BUDGET |
| FR-006 Conflicts | Up to 3 replanning cycles, every change logged |
| FR-007 Final plan | Flights, stay, day by day, budget check and conflict log |

Sample data covers flights from **Tel Aviv, New York and London** to **Barcelona, Rome and Paris**.

## Run locally

```bash
cd demo
npm install
npm run dev        # http://localhost:5173
```

## Tests and coverage

```bash
npm test           # Vitest: unit tests for validation, budget and planner + UI tests
npm run coverage   # coverage report (text + coverage/index.html), thresholds enforced
```

## Deploy to Netlify

**Option A — drag and drop (fastest):**
1. `npm run build` (creates `demo/dist/`)
2. Open https://app.netlify.com/drop and drag the `dist` folder onto the page.

**Option B — from GitHub (redeploys on every push):**
1. Push the repo to GitHub.
2. In Netlify: *Add new site → Import an existing project →* pick the repo.
3. The root `netlify.toml` already sets base `demo`, command `npm ci && npm run build`, publish `dist`.

## Structure

```
demo/
  src/lib/types.ts        mirrors the Pydantic models (Architecture.md §5)
  src/lib/data.ts         sample flights, hotels, attractions, meals
  src/lib/validation.ts   FR-001
  src/lib/budget.ts       calculate_budget_variance (Tools_and_APIs.md §4.1)
  src/lib/planner.ts      simulated agents + orchestrator replanning loop
  src/components/         form, agent board, results
```
