# Product Requirements Document (PRD)
# Multi-Agent Autonomous Travel Planner

**Version:** 1.1.0  
**Status:** Approved for Engineering  
**Last Updated:** 2026-11-23 (added §11 Testing Strategy, §12 Risks & Mitigations)  
**Authors:** Principal Engineering Team  

---

## Table of Contents

1. [Executive Summary & Vision](#1-executive-summary--vision)
2. [User Personas](#2-user-personas)
3. [User Input Schema](#3-user-input-schema)
4. [Core Functional Requirements](#4-core-functional-requirements)
5. [Multi-Agent Collaboration Model](#5-multi-agent-collaboration-model)
6. [Expected Output Schema](#6-expected-output-schema)
7. [Edge Cases & Failure Modes](#7-edge-cases--failure-modes)
8. [Acceptance Criteria & KPIs](#8-acceptance-criteria--kpis)
9. [Non-Functional Requirements](#9-non-functional-requirements)
10. [Out of Scope](#10-out-of-scope-v10)
11. [Testing Strategy](#11-testing-strategy)
12. [Risks & Mitigations](#12-risks--mitigations)

---

## 1. Executive Summary & Vision

### 1.1 Product Overview

The **Multi-Agent Autonomous Travel Planner** (codename: **TripMaker**) is a production-grade, AI-powered system that autonomously generates exhaustive, personalized, end-to-end travel itineraries. Unlike conventional travel planning tools that surface disconnected search results, TripMaker acts as a team of specialized AI experts — each owning a critical domain of travel logistics — coordinated by a lead orchestrator agent that synthesizes their outputs into a single, coherent, conflict-free day-by-day plan.

The system is designed to eliminate the hours users currently spend stitching together flights, hotels, attractions, and budget calculations from disparate websites, apps, and spreadsheets. TripMaker produces a complete, actionable trip plan in a single interaction.

### 1.2 Business Problem

Conventional travel planning is:
- **Fragmented:** Users jump between Google Flights, Booking.com, TripAdvisor, Google Maps, and Excel spreadsheets.
- **Time-intensive:** The average leisure traveler spends 8–14 hours planning a one-week international trip.
- **Inconsistent:** Manual assembly leads to logical errors — flights that land after check-out time, hotel locations far from booked attractions, budgets that are underestimated by 20–30%.
- **Impersonalized:** Algorithmic recommendation engines optimize for commission revenue, not user preference alignment.

### 1.3 Solution Vision

TripMaker's multi-agent architecture mirrors the structure of a real professional travel agency with specialized consultants:

| Human Role | AI Agent Equivalent |
|---|---|
| Senior Travel Consultant (Project Lead) | Lead Orchestrator Agent |
| Airline & Accommodation Specialist | Flights & Hotels Agent |
| Destination Experience Curator | Attractions & Routes Agent |
| Financial Advisor / Accountant | Budget Management Agent |

Each agent operates autonomously within its domain, uses live external APIs and tools, and communicates structured data to the orchestrator, which resolves conflicts, enforces constraints, and produces the final unified itinerary.

### 1.4 Strategic Value

- **For end users:** A single-prompt experience that returns a complete, financially accurate, geographically consistent travel plan.
- **For the platform:** Demonstrable differentiation over LLM chatbots (ChatGPT, Gemini) through structured multi-agent reasoning, live data, and deterministic budget enforcement.
- **For partners:** Clear integration points for affiliate revenue from flight/hotel bookings.

---

## 2. User Personas

### Persona A — "The Busy Professional" (Primary)
- **Name:** Marcus, 34, Software Engineer
- **Travel Style:** Mid-range to luxury; prioritizes comfort over cost savings
- **Frequency:** 3–4 trips per year, mostly weekend and week-long trips
- **Pain Points:** No time to plan; distrusts AI suggestions because they feel generic; needs a plan that works logistically without hand-holding
- **Goal:** Tell the system once, receive a plan he can book directly

### Persona B — "The Budget Backpacker" (Secondary)
- **Name:** Priya, 26, Graduate Student
- **Travel Style:** Shoestring budget; hostel-first; values authentic experiences over luxury
- **Frequency:** 1–2 long trips per year during academic breaks
- **Pain Points:** Overspending; missing cheaper alternatives; complex multi-city planning on limited funds
- **Goal:** Maximize experience per dollar, including public transport routing

### Persona C — "The Family Coordinator" (Tertiary)
- **Name:** Chen & Diana, 40s, Parents of two children (ages 8 and 12)
- **Travel Style:** Mid-range, family-friendly, safety-conscious
- **Frequency:** 1–2 trips per year
- **Pain Points:** Balancing adult and child interests; finding age-appropriate activities; managing group logistics
- **Goal:** A plan that works for all four family members without requiring expertise

### Persona D — "The Honeymoon Planner" (Niche)
- **Name:** Alex, 29, Marrying partner Sam
- **Travel Style:** Luxury; romantic; experience-driven
- **Frequency:** One-off for now; high-stakes planning
- **Pain Points:** Very high quality bar; fear of making a mistake on an important occasion
- **Goal:** Premium, curated, seamless luxury experience

---

## 3. User Input Schema

All user inputs are captured in a single structured form (CLI prompts or JSON payload). Every field below maps to the `UserPreferences` Pydantic model (see `Architecture.md`).

### 3.1 Required Fields

| Field | Type | Description | Example |
|---|---|---|---|
| `origin_city` | `str` | IATA city or airport code of departure | `"NYC"` / `"New York"` |
| `destination_city` | `str` | IATA city or airport code of primary destination | `"BCN"` / `"Barcelona"` |
| `departure_date` | `date` | Exact departure date (ISO 8601) | `"2027-03-15"` |
| `return_date` | `date` | Exact return date (ISO 8601) | `"2027-03-22"` |
| `num_travelers` | `int` | Total number of travelers (adults + children) | `2` |
| `budget_ceiling_usd` | `float` | Absolute maximum total spend in USD | `3500.00` |
| `traveler_profile` | `enum` | Travel group type | `"COUPLE"` |
| `budget_style` | `enum` | Spending preference | `"MID_RANGE"` |

### 3.2 Optional / Enrichment Fields

| Field | Type | Default | Description | Example |
|---|---|---|---|---|
| `num_children` | `int` | `0` | Children in group | `2` |
| `children_ages` | `list[int]` | `[]` | Ages of children for activity filtering | `[8, 12]` |
| `interests` | `list[str]` | `[]` | Activity preferences | `["museums", "hiking", "local food"]` |
| `dietary_restrictions` | `list[str]` | `[]` | Food constraints | `["vegetarian", "gluten-free"]` |
| `mobility_constraints` | `list[str]` | `[]` | Accessibility requirements | `["wheelchair_accessible"]` |
| `accommodation_preference` | `enum` | inferred from `budget_style` | Lodging type | `"HOTEL"` / `"HOSTEL"` / `"AIRBNB"` |
| `flight_class` | `enum` | `"ECONOMY"` | Cabin class | `"BUSINESS"` |
| `avoid_activities` | `list[str]` | `[]` | Exclusions | `["extreme_sports", "nightclubs"]` |
| `must_visit` | `list[str]` | `[]` | Mandatory landmarks | `["Sagrada Familia", "Park Güell"]` |
| `pace_preference` | `enum` | `"MODERATE"` | Density of daily activities | `"RELAXED"` / `"MODERATE"` / `"PACKED"` |
| `currency_preference` | `str` | `"USD"` | Display currency for budget output | `"EUR"` |

### 3.3 Derived / Computed Fields

These are **not provided by the user** but computed internally by the system:

| Field | Computed By | Description |
|---|---|---|
| `trip_duration_days` | Input Validator | `return_date - departure_date` |
| `budget_per_day_usd` | Budget Agent | `budget_ceiling_usd / trip_duration_days` |
| `budget_per_person_usd` | Budget Agent | `budget_ceiling_usd / num_travelers` |
| `season` | Orchestrator | Derived from `departure_date` and `destination_city` |
| `weather_context` | Weather Tool | Live or seasonal forecast at destination |

### 3.4 Enum Definitions

```python
class TravelerProfile(str, Enum):
    SOLO = "SOLO"
    COUPLE = "COUPLE"
    FRIENDS_GROUP = "FRIENDS_GROUP"
    FAMILY_WITH_KIDS = "FAMILY_WITH_KIDS"
    SENIOR = "SENIOR"

class BudgetStyle(str, Enum):
    BACKPACKER = "BACKPACKER"       # Hostels, street food, free attractions
    MID_RANGE = "MID_RANGE"         # 3-star hotels, casual dining, paid attractions
    LUXURY = "LUXURY"               # 4-5 star hotels, fine dining, premium experiences
    ULTRA_LUXURY = "ULTRA_LUXURY"   # Suites, private transfers, exclusive access

class AccommodationPreference(str, Enum):
    HOSTEL = "HOSTEL"
    HOTEL = "HOTEL"
    BOUTIQUE_HOTEL = "BOUTIQUE_HOTEL"
    AIRBNB = "AIRBNB"
    RESORT = "RESORT"
    VILLA = "VILLA"

class PacePreference(str, Enum):
    RELAXED = "RELAXED"     # 1-2 attractions per day
    MODERATE = "MODERATE"   # 2-4 attractions per day
    PACKED = "PACKED"       # 4-6 attractions per day

class FlightClass(str, Enum):
    ECONOMY = "ECONOMY"
    PREMIUM_ECONOMY = "PREMIUM_ECONOMY"
    BUSINESS = "BUSINESS"
    FIRST = "FIRST"
```

---

## 4. Core Functional Requirements

### FR-001: Trip Parameter Ingestion & Validation
- The system MUST accept all required fields before initiating any agent workflow.
- If required fields are missing, the system MUST return a structured validation error specifying the missing field names and their required types.
- `departure_date` MUST be at minimum 3 days in the future at time of request.
- `return_date` MUST be strictly after `departure_date`.
- `budget_ceiling_usd` MUST be > 0.
- `num_travelers` MUST be >= 1.
- If `num_children > 0`, `children_ages` MUST be populated.
- `origin_city` and `destination_city` MUST NOT be identical.

### FR-002: Flight Search & Recommendation
- The system MUST search for real-time (or near-real-time) flight options for the specified route and dates.
- The system MUST return at minimum 1 and at most 3 flight options ranked by a composite score (price, duration, stops).
- Flight options MUST include: carrier, flight number, departure/arrival airport codes, departure/arrival datetime (local time), total duration, number of stops, and price per person in USD.
- The system MUST enforce that selected flight cost per person x num_travelers fits within the overall budget ceiling.
- The system MUST handle round-trip itineraries; outbound and return flights MUST be sourced.
- If no direct flights exist, the system MUST surface the lowest-stop alternative.

### FR-003: Hotel Search & Recommendation
- The system MUST search for accommodation for the full trip duration (`departure_date` to `return_date`).
- Hotel options MUST be filtered by `accommodation_preference` (if provided) or inferred from `budget_style`.
- Star rating aligned with `budget_style` (Backpacker: 1-2 star, Mid-Range: 3 star, Luxury: 4-5 star).
- The system MUST return 1–3 ranked hotel options including name, address, star rating, nightly rate (USD), total cost, amenities highlights, and distance to city center.
- Hotel check-in date MUST be the flight arrival date (or next day if arrival is after midnight).
- Hotel check-out date MUST align with return flight departure date (allowing at least 4 hours before flight).

### FR-004: Attractions & Daily Route Planning
- The system MUST generate one complete daily schedule for every day of the trip.
- Each daily schedule MUST contain morning, afternoon, and evening activity slots.
- At minimum 1 meal recommendation per meal period on full destination days.
- Attractions MUST be geographically clustered per day (no cross-city commutes within a single day).
- `must_visit` items MUST appear in the itinerary with optimal scheduling.
- `avoid_activities` MUST be strictly honored.
- Activities MUST be appropriate for the `traveler_profile`.
- Weather context from the forecast tool MUST be considered for indoor/outdoor scheduling.

### FR-005: Budget Allocation & Enforcement
- The system MUST maintain a real-time running total of all cost items: flights + accommodation + activities + meals + transport.
- The Budget Agent MUST compute and return a `BudgetAuditReport` before the final itinerary is synthesized.
- If the running total exceeds `budget_ceiling_usd`, the Budget Agent MUST:
  1. Identify the highest-cost line items.
  2. Emit a structured `BudgetViolationAlert` back to the orchestrator.
  3. Trigger a replanning cycle.
- A mandatory **10% contingency buffer** MUST be reserved from the usable planning budget.
- Currency conversion MUST be applied if `currency_preference` differs from USD.

### FR-006: Conflict Resolution
- The orchestrator MUST detect and resolve:
  - **Temporal conflicts:** Two activities scheduled at overlapping times.
  - **Geographic conflicts:** Consecutive activities requiring >90 min of intra-city transit.
  - **Budget conflicts:** Line items exceeding the budget ceiling.
  - **Preference conflicts:** Activities contradicting `avoid_activities` or `traveler_profile` rules.
- All conflict resolutions MUST be logged in the `conflict_resolution_log`.

### FR-007: Final Itinerary Synthesis
- The orchestrator MUST merge all agent outputs into a single, unified `FinalTripPlan` object.
- The final plan MUST be internally consistent (flights, hotels, activities cannot conflict).
- The plan MUST be rendered in both human-readable Markdown and machine-readable JSON.
- The plan MUST include a summary: total cost, total days, flight summary, hotel summary, and top highlights.

---

## 5. Multi-Agent Collaboration Model

### 5.1 Invocation Flow

```
User Input → Validation → Orchestrator
    ├── [Parallel] Flights & Hotels Agent
    │       └── search_flights() → FlightOption[]
    │       └── search_hotels() → HotelOption[]
    │
    ├── [Sequential after Hotels] Attractions & Routes Agent
    │       └── fetch_attractions() → ActivityItem[]
    │       └── get_weather_forecast() → WeatherContext
    │       └── plan_daily_routes() → DailyPlan[]
    │
    └── [Sequential after all costs] Budget Agent
            └── calculate_budget_variance() → BudgetAuditReport
            └── [if violation] trigger_replanning() → back to Orchestrator
```

### 5.2 Agent Communication Protocol

- Agents communicate via structured Pydantic messages exclusively.
- No agent directly invokes another; all inter-agent communication flows through the Orchestrator.
- The Orchestrator maintains the global trip state (`TripPlanState`) throughout the session.
- Each agent receives a **task packet** from the Orchestrator and returns a **result packet** — never raw text.

---

## 6. Expected Output Schema

### 6.1 Summary Header

```
=== TripMaker Itinerary ===
Trip: New York → Barcelona | March 15–22, 2027
Travelers: 2 (Couple) | Budget Style: Mid-Range
Total Cost: $2,847 / $3,500 budget (81.3%)
Generated At: 2027-01-10T14:23:01Z
```

### 6.2 Flight Summary Block

```
OUTBOUND FLIGHT
  ✈ AA 100 | JFK → BCN | Mar 15, 2027
    Departs: 22:05 EST → Arrives: 12:30 CET (+1 day)
    Duration: 8h 25m | Nonstop | Economy
    Cost: $420/person × 2 = $840 total

RETURN FLIGHT
  ✈ IB 3172 | BCN → JFK | Mar 22, 2027
    Departs: 14:10 CET → Arrives: 17:45 EST
    Duration: 9h 35m | Nonstop | Economy
    Cost: $385/person × 2 = $770 total
```

### 6.3 Budget Audit Report

```
=== BUDGET AUDIT REPORT ===
Budget Ceiling:            $3,500.00
Contingency Buffer (10%):    -$350.00
Usable Budget:             $3,150.00

LINE ITEMS:
  Flights (Outbound):       $840.00  (26.7%)
  Flights (Return):         $770.00  (24.4%)
  Accommodation (6 nights): $1,170.00  (37.1%)
  Activities & Entrance:    $230.00   (7.3%)
  Meals:                    $280.00   (8.9%)
  Local Transport:          $120.00   (3.8%)
  Miscellaneous:             $57.00   (1.8%)
                           ──────────
TOTAL SPENT:              $3,467.00
REMAINING BUDGET:            $33.00
STATUS: ✅ WITHIN BUDGET
```

### 6.4 Conflict Resolution Log

```
=== CONFLICT RESOLUTION LOG ===
[CONFLICT-001] Budget Violation
  Trigger: Initial hotel (Grand Hyatt, $280/night) exceeded budget by $660
  Resolution: Replaced with Hotel Arts ($195/night). Replanning cycle #1.
  Status: Resolved ✅
```

---

## 7. Edge Cases & Failure Modes

### 7.1 Budget-Related Edge Cases

| Scenario | System Behavior |
|---|---|
| Budget below minimum viable trip cost | Emit `BudgetInfeasibleError` with minimum estimate |
| Budget covers flights but leaves <$50/day | Warn user; offer to extend budget or shorten trip |
| Currency conversion rate unavailable | Use cached/fallback rate; declare in audit report |
| Zero buffer remaining after valid plan | Add `LOW_BUFFER_WARNING` flag to output |

### 7.2 API & Data Failure Modes

| Failure Mode | Fallback Strategy |
|---|---|
| Flight API returns 0 results | Retry once after 5s; fall back to web search; if still empty, return `NO_FLIGHTS_FOUND` |
| Hotel API rate limited (429) | Exponential backoff: 2s, 4s, 8s max 3 retries; fallback to web search |
| Weather API unavailable | Use seasonal averages; mark forecast as `ESTIMATED` |
| Complete API outage | Return `DEGRADED_MODE_PLAN` using LLM knowledge; clearly labeled "unverified" |

### 7.3 Input Conflict Edge Cases

| Scenario | System Behavior |
|---|---|
| `must_visit` item doesn't exist at destination | Flag item; ask for clarification or remove |
| `num_children > 0` but `children_ages` empty | Default to ages [6, 10]; add `ASSUMPTION_MADE` flag |
| `departure_date` = `return_date` | Raise `InvalidDateRangeError` |
| Origin = Destination (after normalization) | Raise `IdenticalOriginDestinationError` |

---

## 8. Acceptance Criteria & KPIs

### 8.1 Functional Acceptance Criteria

| Criterion | Pass Threshold |
|---|---|
| Itinerary Completeness | 100% of trip days have morning + afternoon slots |
| Budget Precision | Final total ≤ `budget_ceiling_usd`; 0% overages |
| Geographic Consistency | No single day requires >90 min intra-city transit |
| Flight Logical Consistency | Hotel check-in ≥ 2hrs after flight arrival |
| `must_visit` Coverage | 100% appear unless flagged unschedulable |
| `avoid_activities` Compliance | 100% compliance |
| Meal Coverage | ≥ 2 meal recommendations per full destination day |
| Budget Audit Presence | 100% of plans include `BudgetAuditReport` |

### 8.2 Performance KPIs

| Metric | Target | Maximum |
|---|---|---|
| End-to-End Latency (7-day trip) | < 45 seconds | 90 seconds |
| Flight Search Latency | < 8 seconds | 15 seconds |
| Hotel Search Latency | < 8 seconds | 15 seconds |
| Attractions Fetch Latency | < 10 seconds | 20 seconds |
| Budget Calculation Latency | < 1 second | 2 seconds |
| Replanning Cycles | ≤ 2 cycles | 3 max before escalation |
| API Success Rate | > 95% | > 85% with fallback |

### 8.3 Quality KPIs

| Metric | Target |
|---|---|
| User Satisfaction Score | ≥ 4.2 / 5.0 |
| Itinerary Feasibility (user-verified) | ≥ 90% rated "bookable immediately" |
| Budget Accuracy vs. Actual Travel Cost | Within ±15% |
| Zero hallucinated attractions | 100% — all places must be real and verifiable |

---

## 9. Non-Functional Requirements

### 9.1 Security
- No user PII stored beyond the session (stateless design in v1.0).
- API keys loaded from environment variables; never hardcoded.
- No payment data handled by TripMaker; booking links redirect to third-party platforms.

### 9.2 Reliability
- The system MUST degrade gracefully — a partial plan is better than a crashed session.
- All agent failures MUST be caught and surfaced as structured `AgentError` objects.

### 9.3 Extensibility
- New agents MUST be addable without modifying existing agent logic.
- New tool integrations MUST be addable via tool registry without modifying agent core logic.

### 9.4 Observability
- Every agent invocation MUST emit structured logs: agent name, tool calls, latency, and result status.
- The orchestrator MUST produce an `execution_trace` in the final output for debugging.

---

## 10. Out of Scope (v1.0)

| Feature | Planned Version |
|---|---|
| Real-time booking execution | Not in scope (links only) |
| Visa & entry requirements | v1.2 |
| Travel insurance recommendations | v1.3 |
| Mobile application | v2.0 |
| Multi-destination / multi-city trips | v1.5 |
| Loyalty program optimization | v2.0 |
| User authentication & saved trips | v2.0 |

---

## 11. Testing Strategy

Testing is treated as a product requirement, not an afterthought. Every functional requirement (§4) and every edge case (§7) MUST be traceable to at least one automated test.

### 11.1 Test Levels (Test Pyramid)

| Level | What is tested | How | Runs on | Share of tests |
|---|---|---|---|---|
| **Unit** | Pydantic models, deterministic tools (`calculate_budget_variance`, ranking, ISO-duration parsing), parsers of raw API payloads | `pytest`, HTTP mocked with `respx`, no network, no LLM | Every commit | ~70% |
| **Integration** | One agent + its tools; orchestrator state transitions; replanning loop | Real Agno agents with a **mocked or local LLM** (Ollama) and recorded API fixtures | Every PR | ~20% |
| **End-to-End (E2E)** | Full run: `UserPreferences` → `FinalTripPlan` for fixed scenarios (couple/Barcelona, family/Rome, backpacker/Bangkok) | CLI invoked in tests; output validated against §8 acceptance criteria | Nightly / before release | ~10% |
| **Live API smoke** | Keys valid, providers reachable, response shapes unchanged | `scripts/validate_apis.py` | Manually / weekly | — |
| **Client demo (UI)** | Form validation, rendering of itinerary and budget from mock data | Vitest + React Testing Library | Every commit of `demo/` | — |

### 11.2 Requirement → Test Traceability

| Requirement | Example test cases |
|---|---|
| **FR-001** Validation | departure < today+3 rejected · `return_date <= departure_date` rejected · origin = destination (case-insensitive) rejected · `num_children > 0` with no ages → default `[6, 10]` + `ASSUMPTION_MADE` flag · `budget_ceiling_usd <= 0` rejected |
| **FR-002** Flights | 5 offers → top 3 returned, sorted by composite score, only #1 has `is_recommended=True` · ranking is deterministic for equal input · provider error / 0 results → fallback provider called · timeout → empty list, no exception |
| **FR-003** Hotels | star filter matches `budget_style` · `max_nightly_rate_usd` respected during replanning · hotels farther than `max_distance_km_center` are excluded |
| **FR-004** Daily plans | every trip day has a `DailyPlan` · no overlapping `ScheduledActivity` times · all `must_visit` scheduled or listed in `unscheduled_must_visit` · zero items matching `avoid_activities` |
| **FR-005** Budget | exact arithmetic with fixed inputs (OK / LOW_BUFFER / OVER_BUDGET) · contingency = ceiling × `DEFAULT_CONTINGENCY_PCT` · top cost drivers identified · currency fallback marked `is_estimated=True` |
| **FR-006** Conflicts | budget violation triggers replan · replanning stops after `MAX_REPLAN_CYCLES` · every resolution is written to `conflict_resolution_log` |
| **FR-007** Synthesis | `FinalTripPlan` validates against schema · Markdown and JSON outputs are both produced · summary totals equal the budget report totals |
| **§7.2** API failures | 429 → backoff then fallback · weather down → `ESTIMATED` forecast · full outage → `DEGRADED_MODE` flag |

### 11.3 Testing Non-Deterministic (LLM) Behavior
LLM output cannot be asserted with exact string equality. Instead:
- **Schema assertions** — every agent result MUST parse into its Pydantic packet; a parse failure is a test failure.
- **Property assertions** — check invariants, not wording: total ≤ ceiling, no time overlaps, all places came from a tool result (no hallucinated places).
- **Mocked LLM** for unit/integration tests so they are fast, free and repeatable; `temperature=0` where a real model is used.
- **Local models via Ollama** for integration runs, so tests do not consume paid API quota.
- **Golden scenarios** — a small set of saved inputs whose outputs are reviewed manually when prompts change.

### 11.4 Coverage Targets & Tooling

| Area | Target | Tool |
|---|---|---|
| `models/`, `tools/` | ≥ 85% line coverage | `pytest-cov` (coverage.py) |
| `core/` (orchestrator) | ≥ 75% | `pytest-cov` |
| `calculate_budget_variance` | 100% line + branch | `pytest --cov-branch` |
| Client demo (`demo/`) | ≥ 70% | Vitest + `@vitest/coverage-v8` |

Command: `pytest --cov=tripmaker --cov-branch --cov-report=term-missing --cov-report=html`
The build MUST fail if coverage drops below target (`--cov-fail-under=85`).

### 11.5 Test Data & Isolation Rules
- Unit and integration tests MUST NOT call real external APIs or need real keys; dummy keys are injected via environment fixtures.
- Recorded API responses are stored as JSON fixtures under `tests/fixtures/`.
- Date-dependent tests compute dates relative to `date.today()` so they never expire.
- Module-level caches (e.g. auth tokens) are reset between tests.

### 11.6 Definition of Done (per feature)
1. Unit tests written and passing · 2. Coverage target met · 3. `ruff` and `mypy` clean · 4. Traceability row in §11.2 updated.

---

## 12. Risks & Mitigations

Likelihood (L) and Impact (I): **H**igh / **M**edium / **L**ow.

| ID | Risk | L | I | Mitigation / Workaround | Status |
|---|---|---|---|---|---|
| **R-01** | **Primary flight/hotel API unavailable.** Amadeus shut down its Self-Service API portal on 17 July 2026; self-service keys no longer work and only contract-based Enterprise access remains. | — | H | Switch primary source to **SerpAPI (Google Flights / Google Hotels)**; keep web search as fallback. Hide providers behind a common `FlightProvider` / `HotelProvider` interface so a provider can be swapped without touching agents. Update ADR-005. | 🔴 **Materialized** — must be handled before Phase 3 |
| **R-02** | Free-tier quotas exhausted (e.g. SerpAPI ~100 searches/month, Tavily ~1,000 calls/month) | H | M | Cache responses per (route, dates) for the session; mock all APIs in tests; run live calls only in smoke tests; track calls in `execution_trace.api_calls_made`. | 🟡 Open |
| **R-03** | LLM hallucinates places, prices or opening hours | M | H | Agents may only use places returned by tools; output validated against tool results; LLM-only content tagged *UNVERIFIED*; all money computed in Python (ADR-003). | 🟡 Mitigated by design |
| **R-04** | LLM API cost or key unavailable (quota, billing, outage) | M | M | Provider-agnostic model config (OpenAI / Anthropic); **Ollama** local model as development and fallback option. | 🟡 Open |
| **R-05** | Flaky tests due to non-deterministic LLM output | H | M | Mock the LLM in unit/integration tests; assert schemas and invariants, not text (§11.3). | 🟡 Mitigated by design |
| **R-06** | End-to-end latency above 45 s target | M | M | Run flight and hotel searches in parallel; cap replanning at 3 cycles; set per-request timeouts (`REQUEST_TIMEOUT_SECONDS`). | 🟡 Open |
| **R-07** | Breaking changes in fast-moving dependencies (Agno, OpenAI SDK) | M | M | Pin compatible version ranges in `pyproject.toml`; lock file; upgrade deliberately with tests. | 🟡 Open |
| **R-08** | Schema drift between documentation, models and tools (field names diverge) | H | M | `Architecture.md §5` is the single source of truth; models implemented exactly from it; tests build models from documented examples. | 🟢 Fixed (Nov 2026) |
| **R-09** | Endless or oscillating replanning loop (cheaper hotel → farther → more transport cost → over budget) | M | M | Hard limit `MAX_REPLAN_CYCLES`; each cycle must reduce total cost or the loop stops and returns the best plan with an `UNRESOLVED` conflict entry. | 🟡 Open |
| **R-10** | Prices change between search and booking | H | L | Show "price at search time" + timestamp; link to provider for final price; keep 10% contingency buffer. | 🟢 Accepted |
| **R-11** | API keys leaked to Git | L | H | `.env` git-ignored; keys loaded only via `Settings`; no keys in code; secret scanning in CI. | 🟢 Mitigated |
| **R-12** | Scope too large for the course timeline | M | H | Deliver in thin vertical slices: client-only demo first, then tools, then one agent end-to-end, then the rest. | 🟡 Open |

### 12.1 Early Validation Plan
Risks involving external services MUST be checked as early as possible, before agents depend on them:
1. Run `scripts/validate_apis.py` with real keys for every provider and record the result.
2. Make one real call per provider and save the raw JSON as a test fixture (verifies the response shape the parser expects).
3. For any provider that fails, choose and document the replacement in `Decision_Log.md` before continuing.
