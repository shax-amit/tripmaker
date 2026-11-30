# TripMaker — One Pager
**Multi-Agent Autonomous Travel Planner** · v1.0 · Last updated: 2026-11-23

---

### The Problem
Planning a one-week international trip takes the average traveler **8–14 hours** spread across Google Flights, Booking.com, TripAdvisor, Google Maps and a spreadsheet. The result is still error-prone: flights that land after check-in closes, hotels far from the day's attractions, and budgets underestimated by 20–30%. Generic LLM chatbots don't fix this — they produce plausible-sounding plans with no live prices and no arithmetic guarantees.

### The Solution
TripMaker is a **team of specialized AI agents** that works like a small travel agency. The user fills in one form; the system returns a complete, conflict-free, day-by-day itinerary with flights, hotel, attractions, meals and a **verified budget report**.

| Agent | Responsibility |
|---|---|
| **Lead Orchestrator** | Splits the task, routes data between agents, resolves conflicts, assembles the final plan |
| **Flights & Hotels** | Searches live flight and hotel offers, ranks them (price / duration / stops / location) |
| **Attractions & Routes** | Finds attractions, checks the weather, builds geographically clustered daily routes |
| **Budget Manager** | Audits every cost with deterministic Python (never LLM math); triggers re-planning if over budget |

### Who It's For
- **Busy professional** — no time to plan, wants a bookable plan from one request
- **Budget backpacker** — maximum experience per dollar
- **Family coordinator** — age-appropriate activities, safety, group logistics
- **Honeymoon planner** — high quality bar, zero room for mistakes

### How It Works
1. **Input** — origin, destination, dates, travelers, budget ceiling, style, interests, must-visit places
2. **Flights & hotels** are searched and ranked
3. **Daily plans** are built around the chosen hotel's location and the weather forecast
4. **Budget audit** — if the total exceeds the ceiling, the orchestrator re-plans (max 3 cycles), e.g. a cheaper hotel
5. **Output** — Markdown + JSON itinerary, budget report, and a log of every conflict that was resolved

### What Makes It Different
- **Structured, not chatty** — agents exchange typed Pydantic packets, so output is validated, not free text
- **Deterministic money** — all sums are calculated in code; a 10% contingency buffer is always reserved
- **Self-correcting** — a budget/time/geography conflict triggers a re-plan instead of a broken plan
- **Graceful degradation** — every external API has a fallback; a partial plan beats a crash

### Technology
Python 3.11 · **Agno** (multi-agent framework) · OpenAI / Anthropic LLMs (optional local models via **Ollama**) · Pydantic v2 · httpx · Typer CLI · pytest + coverage
External data: SerpAPI (Google Flights / Hotels) · Tavily (attractions) · OpenWeatherMap · ExchangeRate-API

### Success Metrics
| Metric | Target |
|---|---|
| End-to-end time for a 7-day trip | < 45 s |
| Budget precision | 0% over the ceiling |
| Itinerary completeness | 100% of days have morning + afternoon plans |
| `must_visit` / `avoid_activities` compliance | 100% |
| Hallucinated places | 0 — every place must be real and verifiable |
| Unit-test coverage (tools & models) | ≥ 85% |

### Key Risks
- **External API availability** — Amadeus Self-Service (original flight/hotel source) was shut down in July 2026 → moved to SerpAPI as primary, with web search as fallback
- **LLM hallucinations** — invented attractions or prices → only data from tools is trusted; LLM-only output is tagged *UNVERIFIED*
- **Free-tier limits** (e.g. SerpAPI 100 searches/month) → response caching and mocked tests
- **Latency of multi-agent runs** → parallel flight/hotel search, capped re-plan cycles

### Scope
**v1.0 (in scope):** single destination, round trip, CLI, plan + booking links.
**Out of scope:** actual booking/payment, visas, insurance, multi-city trips, user accounts, mobile app.

### Deliverables & Status
PRD ✅ · Architecture & ADRs ✅ · Data models ✅ · Core tools 🟡 in progress · Agents ⬜ · Client-side demo (Netlify) 🟡
