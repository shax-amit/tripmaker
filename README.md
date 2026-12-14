# TripMaker

**Multi-agent AI travel planner.** You fill in one form; a team of agents (orchestrator, flights & hotels, attractions & routes, budget) builds a complete, conflict-free, day-by-day trip plan with a verified budget.

**Live app:** https://tripmaker-un4l.netlify.app

## What is in this repository

| Folder | Contents |
|---|---|
| [`demo/`](demo/) | The deployed web app: React front end + Netlify backend (Functions, Database, Blobs, Identity). See [demo/README.md](demo/README.md) |
| [`docs/`](docs/) | One Pager, PRD (incl. testing strategy and risks), architecture, decision log (ADRs), roadmap, PlantUML diagrams. Hebrew versions end in `.he.md` |
| [`src/tripmaker/`](src/tripmaker/) | Python reference implementation: Pydantic models and deterministic tools from the original design |
| [`tests/`](tests/) | Python unit tests (pytest, respx) |

## Architecture in one picture

```
Browser ──► Netlify Functions (/api/*) ──► Netlify Database (trips)
   │              │                    └─► Netlify Blobs (trip photos)
   │              └─► Background Function: AI agents (Claude via Netlify AI Gateway) + planner
   └─► Netlify Identity (sign up / sign in)
```

Why the backend is TypeScript and not Python: [ADR-006](docs/Decision_Log.md). How the AI agents work: [ADR-007](docs/Decision_Log.md).

## Development workflow

1. Changes are made on a branch and opened as a pull request.
2. Netlify builds a **Deploy Preview** for every pull request (with its own database branch).
3. After review, the pull request is merged into `main`.
4. Netlify deploys `main` to production automatically.

## Run and test

**Web app**
```bash
cd demo
npm install
npm run dev        # http://localhost:5173 (front end only)
cd .. && npx netlify-cli dev   # front end + functions together on http://localhost:8888
npm test           # Vitest
npm run coverage
```

**Python reference code**
```bash
pip install -e ".[test]"
pytest --cov       # coverage threshold 85%
```

## Status

| Area | Status |
|---|---|
| PRD, architecture, ADRs, diagrams | ✅ |
| Client demo on Netlify, continuous deployment from GitHub | ✅ |
| Backend: accounts, saved trips, photos, server-side planning | ✅ |
| AI agents for any city (Claude via Netlify AI Gateway), free-text From/To | ✅ |
| Live flight and hotel APIs (real fares and availability) | ⬜ next |
