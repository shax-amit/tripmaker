# Step-by-Step Implementation Roadmap
# Multi-Agent Autonomous Travel Planner (TripMaker)

**Version:** 1.0.0  
**Status:** Active Development  
**Last Updated:** 2026-10-14  
**Authors:** Principal Engineering Team  

---

## Overview

This roadmap defines the exact sequence of implementation steps from an empty repository to a fully tested, production-grade multi-agent travel planner. Work is organized into 5 phases with clear acceptance criteria at each milestone. No phase should begin until its predecessor's milestone criteria are verified.

**Total Estimated Effort:** 40–60 hours of focused engineering work  
**Stack:** Python 3.11+, Agno framework, Pydantic v2, httpx, structlog, pytest

---

## Phase 1: Environment Setup, Configuration & API Validation

**Goal:** A clean Python project where every API key is configured, authenticated, and verified with a live test call. No agent code yet — just infrastructure.

### Milestone 1.1 — Project Scaffolding

- [ ] Initialize project with `uv init tripmaker`
- [ ] Create `pyproject.toml` with all dependencies:
  - agno, openai, anthropic, pydantic, pydantic-settings, httpx, typer, rich, structlog, python-dotenv
  - dev: pytest, pytest-asyncio, respx, pytest-cov
- [ ] Run `uv sync` — verify zero dependency conflicts
- [ ] Create `src/tripmaker/` directory structure as specified in `Architecture.md §7`
- [ ] Create `__init__.py` in all package directories
- [ ] Create `.env.example` with all required environment variable keys (no values)
- [ ] Create `.gitignore` (exclude `.env`, `__pycache__/`, `.pytest_cache/`, `.venv/`)
- [ ] Verify: `python -c "import agno; print(agno.__version__)"` prints a valid version

**Acceptance Criteria:**  
✅ `uv sync` completes without errors  
✅ All package directories exist with `__init__.py`  
✅ `.env.example` matches all keys in `settings.py`

---

### Milestone 1.2 — Settings & Configuration

- [ ] Implement `src/tripmaker/config/settings.py` using `pydantic-settings` (see `Tools_and_APIs.md §1.2`)
- [ ] Populate `.env` file (not committed) with real API keys for all 6 services:
  - `OPENAI_API_KEY`
  - `AMADEUS_API_KEY` + `AMADEUS_API_SECRET` (register at developers.amadeus.com)
  - `SERPAPI_KEY` (register at serpapi.com)
  - `TAVILY_API_KEY` (register at tavily.com)
  - `OPENWEATHERMAP_API_KEY` (register at openweathermap.org)
  - `EXCHANGERATE_API_KEY` (register at exchangerate-api.com)
- [ ] Write `tests/unit/test_config.py` — verify Settings loads without errors
- [ ] Verify: `python -c "from tripmaker.config.settings import settings; print(settings.openai_model)"`

**Acceptance Criteria:**  
✅ `Settings()` instantiates without `ValidationError`  
✅ All API keys resolve to non-empty strings  
✅ `pytest tests/unit/test_config.py -v` passes

---

### Milestone 1.3 — Live API Key Validation

Run a minimal live test for each API to confirm authentication and connectivity.

- [ ] **OpenAI:** Simple chat completion ping (`gpt-4o`, message: "Say hello")
- [ ] **Amadeus:** OAuth2 token fetch via `/v1/security/oauth2/token`
- [ ] **Amadeus Flight Search:** Real search: `JFK → BCN, 2027-03-15, 2027-03-22, 2 adults`
- [ ] **Amadeus Hotel Search:** Real search: `BCN, check-in 2027-03-16, check-out 2027-03-22, 2 guests`
- [ ] **Tavily:** Search: `"Top attractions Barcelona Spain"`
- [ ] **OpenWeatherMap:** Geocode `"Barcelona, ES"` and fetch daily forecast
- [ ] **ExchangeRate-API:** Convert `1000 USD` to `EUR`

Create `scripts/validate_apis.py` — standalone script that runs all 7 checks and prints ✅ or ❌ for each.

**Acceptance Criteria:**  
✅ `python scripts/validate_apis.py` prints 7 green checkmarks  
✅ Amadeus OAuth token is non-empty  
✅ Flight search returns at least 1 offer  
✅ Hotel search returns at least 1 property  
✅ Weather forecast returns at least 3 daily entries

---

## Phase 2: Standalone Tool Development & Unit Tests

**Goal:** Implement all 6 tools as tested, independently runnable Python functions. No agents yet. Each tool must pass unit tests with mocked HTTP responses.

### Milestone 2.1 — Data Models Implementation

Implement all Pydantic model files:

- [ ] `src/tripmaker/models/user_preferences.py` — UserPreferences + all enums
- [ ] `src/tripmaker/models/flights.py` — Coordinates, FlightSegment, FlightOption
- [ ] `src/tripmaker/models/hotels.py` — HotelOption
- [ ] `src/tripmaker/models/activities.py` — ActivityItem, MealRecommendation, ScheduledActivity, DailyPlan
- [ ] `src/tripmaker/models/budget.py` — BudgetLineItem, BudgetAuditReport, BudgetViolationAlert
- [ ] `src/tripmaker/models/itinerary.py` — FinalTripPlan, ConflictResolutionEntry, ExecutionTrace
- [ ] `src/tripmaker/models/packets.py` — all inter-agent task/result packets, TripPlanState

Write unit tests `tests/unit/test_models/test_user_preferences.py`:

- [ ] Valid construction with all required fields
- [ ] `model_validator` rejects past departure dates
- [ ] `model_validator` rejects `return_date <= departure_date`
- [ ] `model_validator` rejects identical origin/destination
- [ ] `trip_duration_days` is correctly computed
- [ ] `children_ages` default injection when `num_children > 0` and `children_ages` empty

**Acceptance Criteria:**  
✅ All model files import without errors  
✅ `pytest tests/unit/test_models/ -v` — all tests pass  
✅ `UserPreferences` validation raises on all 4 invalid input cases

---

### Milestone 2.2 — Flight Tools

Implement `src/tripmaker/tools/flight_tools.py`:

- [ ] `get_amadeus_token()` with 29-minute caching
- [ ] `search_flights()` with full Amadeus integration
- [ ] `_parse_amadeus_offer()` — raw offer dict to FlightOption
- [ ] `_parse_iso_duration()` — ISO 8601 duration to minutes
- [ ] `_rank_flight_options()` — composite score (50% price + 30% duration + 20% stops)
- [ ] `_search_flights_fallback_serpapi()` — SerpAPI fallback

Write unit tests `tests/unit/test_tools/test_flight_tools.py` using `respx` mock HTTP:

- [ ] Token caching: second call within 29 min does not re-authenticate
- [ ] 5 Amadeus offers → top 3 returned, ranked correctly, first has `is_recommended=True`
- [ ] Amadeus 429 → exponential backoff then SerpAPI fallback
- [ ] Timeout → empty list returned, no exception
- [ ] Zero Amadeus results → SerpAPI fallback triggered
- [ ] `_parse_iso_duration("PT8H25M")` returns 505
- [ ] Ranking is deterministic and reproducible

**Acceptance Criteria:**  
✅ `pytest tests/unit/test_tools/test_flight_tools.py -v` — all tests pass  
✅ Token caching confirmed  
✅ Composite score ranking is deterministic

---

### Milestone 2.3 — Hotel Tools

Implement `src/tripmaker/tools/hotel_tools.py`:

- [ ] `search_hotels()` with full Amadeus Hotel API integration
- [ ] `_parse_amadeus_hotel()` — raw hotel dict to HotelOption
- [ ] `_rank_hotel_options()` — 60% price + 40% distance value scorer
- [ ] Star rating filtering by `BudgetStyle` enum
- [ ] `max_nightly_rate_usd` hard cap for replanning cycles

Write unit tests `tests/unit/test_tools/test_hotel_tools.py`:

- [ ] 8 hotels → top 3 returned, first has `is_recommended=True`
- [ ] `max_distance_km_center` filter excludes hotels beyond threshold
- [ ] `max_nightly_rate_usd` cap excludes over-budget hotels
- [ ] `BACKPACKER` style → ratings param is "1,2"
- [ ] `LUXURY` style → ratings param is "4,5"
- [ ] 429 error → empty list returned
- [ ] Empty API response → empty list returned

**Acceptance Criteria:**  
✅ `pytest tests/unit/test_tools/test_hotel_tools.py -v` — all tests pass  
✅ Star rating filtering confirmed for all BudgetStyle values  
✅ `max_nightly_rate_usd` correctly excludes over-cap hotels

---

### Milestone 2.4 — Budget Tools

Implement `src/tripmaker/tools/budget_tools.py`:

- [ ] `calculate_budget_variance()` — pure Python deterministic arithmetic
- [ ] `_reduction_recommendation()` — actionable cost reduction messages
- [ ] `convert_currency()` — ExchangeRate-API with static fallback table

Write unit tests `tests/unit/test_tools/test_budget_tools.py`:

- [ ] Total $2,800 on $3,500 budget → `BudgetAuditReport` status `OK`
- [ ] Total $3,450 on $3,500 budget → status `LOW_BUFFER`
- [ ] Total $3,850 on $3,500 budget → `BudgetViolationAlert`, `overage_usd=350.0`
- [ ] Percentage accuracy: all `BudgetLineItem.percentage_of_total` sum to ~100%
- [ ] Contingency: `contingency_buffer_usd = budget_ceiling * 0.10` exactly
- [ ] Total exactly equal to ceiling → `LOW_BUFFER` (remaining = 0 < 5% threshold)
- [ ] Currency conversion happy path (mocked API)
- [ ] Currency conversion fallback (API 500 → static rate, `is_estimated=True`)

**Acceptance Criteria:**  
✅ `pytest tests/unit/test_tools/test_budget_tools.py -v` — all tests pass  
✅ Overage detection is exact (even $0.01 over budget = violation)  
✅ No floating-point rounding errors on test values

---

### Milestone 2.5 — Weather & Attraction Tools

Implement `src/tripmaker/tools/weather_tools.py`:

- [ ] `get_weather_forecast()` with OpenWeatherMap integration
- [ ] `_geocode_city()` via OWM geocoding
- [ ] `_classify_owm_condition()` — weather code to condition string
- [ ] `_build_seasonal_estimate()` — fallback for 4 seasons
- [ ] `WeatherContext` + `DailyWeather` Pydantic models (defined inline in this module)

Implement `src/tripmaker/tools/attraction_tools.py`:

- [ ] `fetch_attractions()` with Tavily integration
- [ ] `_parse_tavily_results()` — Tavily results to ActivityItem list
- [ ] `_detect_category()` — keyword-based category classifier
- [ ] `plan_daily_routes()` — deterministic scheduling algorithm
- [ ] `_assign_time_slots()` — time assignment per activity
- [ ] `_generate_meals()` — placeholder meal generation
- [ ] `_largest_remaining_district()` — district cluster selector

Implement `src/tripmaker/tools/search_tools.py`:

- [ ] `web_search()` — generic Tavily fallback wrapper

Write unit tests:

- [ ] `tests/unit/test_tools/test_weather_tools.py`
  - [ ] Mock OWM response → `DailyWeather` constructed for each day
  - [ ] `_classify_owm_condition()` for all 5 condition ranges
  - [ ] OWM failure → seasonal estimate returned with `is_estimated=True`
  - [ ] `_build_seasonal_estimate()` for months 1, 4, 7, 10 (4 seasons)

- [ ] `tests/unit/test_tools/test_attraction_tools.py`
  - [ ] Mock Tavily → 5 results → `ActivityItem` list with correct categories
  - [ ] `FAMILY_WITH_KIDS` profile → no NIGHTLIFE items in results
  - [ ] `avoid_activities=["extreme_sports"]` → matching items excluded
  - [ ] `must_visit` items appear first with `is_must_visit=True`
  - [ ] Tavily 429 → empty list returned
  - [ ] `plan_daily_routes` with 10 activities, 5 days, MODERATE pace → max 4/full day
  - [ ] Arrival day with `arrival_day_start_time=14:00` → only afternoon/evening slots
  - [ ] Departure day with `departure_day_cutoff_time` → activities end before cutoff

**Acceptance Criteria:**  
✅ `pytest tests/unit/test_tools/ -v` — all tool tests pass  
✅ Weather seasonal fallback covers all 12 months  
✅ `plan_daily_routes` never exceeds `max_per_day` for any day

---

## Phase 3: Individual Agno Agent Prompts, Configurations & Isolated Testing

**Goal:** Build and test each Agno agent in isolation. Each agent must accept a task packet and return the correct result packet type.

### Milestone 3.1 — Flights & Hotels Agent

- [ ] Implement `src/tripmaker/agents/flights_hotels_agent.py`:
  - [ ] Define `flights_hotels_agent` Agno `Agent`
  - [ ] Register `search_flights` and `search_hotels` as tools
  - [ ] Set `response_model=FlightHotelResultPacket`
  - [ ] Write full system instructions (from Architecture.md §3.2)
  - [ ] `show_tool_calls=True` for debugging

- [ ] Integration test `tests/integration/test_agents/test_flights_hotels_agent.py`:
  - [ ] With mocked tools, invoke with valid `FlightHotelTaskPacket`
  - [ ] Response is valid `FlightHotelResultPacket`
  - [ ] `recommended_outbound_flight` and `recommended_hotel` are populated
  - [ ] `subtotal_cost_usd` is non-zero
  - [ ] `errors` list is empty on success

**Acceptance Criteria:**  
✅ Agent returns structured `FlightHotelResultPacket` (not raw text)  
✅ `is_recommended=True` on recommended option  
✅ Integration test passes with mocked tools

---

### Milestone 3.2 — Attractions & Routes Agent

- [ ] Implement `src/tripmaker/agents/attractions_routes_agent.py`:
  - [ ] Register `get_weather_forecast`, `fetch_attractions`, `plan_daily_routes` as tools
  - [ ] Set `response_model=AttractionsResultPacket`
  - [ ] Write full system instructions (from Architecture.md §3.3)

- [ ] Integration test with valid `AttractionsTaskPacket`:
  - [ ] `daily_plans` list has exactly `trip_days` entries
  - [ ] `must_visit` items appear in at least one `DailyPlan.activities`
  - [ ] `weather_context` is populated
  - [ ] No day has > max_per_day activities (based on pace)

**Acceptance Criteria:**  
✅ Agent returns valid `AttractionsResultPacket`  
✅ Day count matches trip duration  
✅ must_visit items present in daily plans

---

### Milestone 3.3 — Budget Agent

- [ ] Implement `src/tripmaker/agents/budget_agent.py`:
  - [ ] Register `calculate_budget_variance` and `convert_currency` as tools
  - [ ] Write full system instructions (from Architecture.md §3.4)
  - [ ] Instructions explicitly state: "NEVER perform arithmetic yourself"

- [ ] Integration test with valid `BudgetTaskPacket`:
  - [ ] Within budget → `BudgetAuditReport` with status `OK`
  - [ ] Over budget → `BudgetViolationAlert` with non-zero `overage_usd`
  - [ ] Agent ALWAYS calls `calculate_budget_variance` (verified in tool call trace)
  - [ ] Agent never returns a hardcoded arithmetic result

**Acceptance Criteria:**  
✅ Agent calls `calculate_budget_variance` on every invocation  
✅ Correct return type for both within-budget and over-budget scenarios  
✅ `overage_usd` matches exact tool arithmetic

---

## Phase 4: Multi-Agent Team Orchestration, Context Handoffs & Feedback Loops

**Goal:** Wire all agents under the Lead Orchestrator. The full end-to-end pipeline must run with mocked external APIs, including at least one replanning cycle.

### Milestone 4.1 — Core Orchestration Infrastructure

- [ ] Implement `src/tripmaker/core/state_manager.py`:
  - [ ] `TripPlanState` lifecycle management
  - [ ] Phase transition logic
  - [ ] `replan_cycles` increment and max cycle guard

- [ ] Implement `src/tripmaker/core/conflict_resolver.py`:
  - [ ] `detect_geographic_conflicts(daily_plans)` using haversine distance
  - [ ] `detect_temporal_conflicts(daily_plans)` using time overlap detection
  - [ ] `resolve_geographic_conflict(conflict, daily_plans)` — swap to better day
  - [ ] `resolve_temporal_conflict(conflict, daily_plans)` — adjust start times

- [ ] Implement `src/tripmaker/core/validator.py`:
  - [ ] `validate_user_input(raw_dict) -> UserPreferences` with friendly error messages

- [ ] Implement `src/tripmaker/core/synthesizer.py`:
  - [ ] `synthesize_final_plan(state: TripPlanState) -> FinalTripPlan`
  - [ ] Generates `trip_highlights` (top 5 activities by significance)
  - [ ] Generates `summary_markdown` string

Write unit tests:

- [ ] `tests/unit/test_core/test_conflict_resolver.py`
  - [ ] `detect_geographic_conflicts` flags activities > 45 min transit apart
  - [ ] `detect_temporal_conflicts` flags overlapping time windows
  - [ ] Conflict-free daily plan returns empty lists

- [ ] `tests/unit/test_core/test_synthesizer.py`
  - [ ] Produces valid `FinalTripPlan` from complete state
  - [ ] `trip_highlights` has <= 5 items

**Acceptance Criteria:**  
✅ `pytest tests/unit/test_core/ -v` — all tests pass  
✅ Haversine distance verified against known coordinates  
✅ Temporal conflict detection catches 1-minute overlaps

---

### Milestone 4.2 — Lead Orchestrator Agent

- [ ] Implement `src/tripmaker/agents/orchestrator.py`:
  - [ ] `run_orchestration(prefs: UserPreferences) -> FinalTripPlan` async function
  - [ ] Phase 1: Invoke Flights & Hotels Agent
  - [ ] Phase 2: Invoke Attractions & Routes Agent (with hotel geo-anchor)
  - [ ] Phase 3: Invoke Budget Agent
  - [ ] Phase 4: Detect and resolve conflicts
  - [ ] Phase 5: Synthesize and return `FinalTripPlan`
  - [ ] Replanning loop (max 3 cycles)
  - [ ] `execution_trace` populated with latency and tool call counts

- [ ] Integration test `tests/integration/test_agents/test_orchestrator.py` (all HTTP mocked):
  - [ ] Happy path: all agents succeed → valid `FinalTripPlan` returned
  - [ ] Replanning: Budget Agent returns violation on cycle 1, OK on cycle 2
  - [ ] `conflict_resolution_log` entries for each resolved conflict
  - [ ] `execution_trace.replan_cycles` equals actual replan count
  - [ ] Max cycles exceeded → `DEGRADED_PLAN` flag in `plan_quality_flags`

**Acceptance Criteria:**  
✅ Full pipeline runs end-to-end with mocked APIs  
✅ Replanning loop triggers and terminates correctly  
✅ `FinalTripPlan` passes Pydantic validation on every run  
✅ `execution_trace` captures all agent invocations

---

### Milestone 4.3 — Output Formatters

- [ ] Implement `src/tripmaker/formatters/markdown_formatter.py`:
  - [ ] `format_final_plan_markdown(plan: FinalTripPlan) -> str`
  - [ ] Sections: header, flights, hotel, day-by-day schedule, budget audit, conflict log

- [ ] Implement `src/tripmaker/formatters/json_formatter.py`:
  - [ ] `format_final_plan_json(plan: FinalTripPlan) -> str` via `model_dump_json`

- [ ] Unit tests:
  - [ ] Markdown output contains all required sections
  - [ ] JSON output round-trips through `FinalTripPlan.model_validate_json()`

**Acceptance Criteria:**  
✅ Markdown renders correctly in terminal  
✅ JSON round-trips cleanly

---

## Phase 5: End-to-End Testing, Edge Case Hardening & CLI/UI Implementation

**Goal:** Full system validation with real APIs, edge case stress tests, and a polished CLI.

### Milestone 5.1 — CLI Entry Point

- [ ] Implement `src/tripmaker/main.py` using `typer` and `rich`:
  - [ ] `plan` command with all required and optional arguments
  - [ ] `rich` progress spinner during execution
  - [ ] `rich`-formatted final output with color coding
  - [ ] `--output-file` option to save result to a file
  - [ ] `--format` option: `markdown` (default) or `json`

- [ ] Manual test with a real end-to-end invocation:
  ```bash
  python -m tripmaker plan \
    --origin NYC --destination BCN \
    --departure 2027-03-15 --return 2027-03-22 \
    --travelers 2 --budget 3500 \
    --profile COUPLE --style MID_RANGE
  ```

**Acceptance Criteria:**  
✅ CLI runs without error  
✅ Progress spinner displays during execution  
✅ Final output renders as Markdown or JSON  
✅ `--output-file` saves plan to disk

---

### Milestone 5.2 — End-to-End Tests (Live APIs)

> **Note:** These tests consume API quota. Run selectively, not in CI.

Write `tests/integration/test_e2e/test_full_pipeline.py`:

- [ ] **E2E Test 1 — Solo Mid-Range (NYC → Barcelona, 7 days):**
  - Assert: `budget_audit.total_spent_usd <= 2500`
  - Assert: `len(daily_plans) == 7`
  - Assert: `budget_audit.status in ["OK", "LOW_BUFFER"]`

- [ ] **E2E Test 2 — Family with Kids (LAX → Tokyo, 10 days, 4 travelers):**
  - Assert: No NIGHTLIFE activities in any daily plan
  - Assert: `len(daily_plans) == 10`

- [ ] **E2E Test 3 — Luxury Couple (LHR → Maldives, 5 days, $8,000):**
  - Assert: All hotels are 4-5 star
  - Assert: `budget_audit.status == "OK"`

- [ ] **E2E Test 4 — Budget-Infeasible (NYC → Tokyo, 14 days, 4 travelers, $500):**
  - Assert: `BudgetInfeasibleError` raised OR `DEGRADED_PLAN` flag set
  - Assert: Warning message included in output

- [ ] **E2E Test 5 — Replanning Triggered (SFO → London, 7 days, $1,800 tight budget):**
  - Assert: `execution_trace.replan_cycles >= 1`
  - Assert: Final plan is within budget

**Acceptance Criteria:**  
✅ E2E Tests 1–3 produce valid `FinalTripPlan` objects  
✅ E2E Test 4 handles infeasible budget gracefully  
✅ E2E Test 5 demonstrates replanning loop

---

### Milestone 5.3 — Edge Case Hardening

- [ ] Invalid date inputs → `ValidationError` with clear messages
- [ ] API key for one service missing → `ValidationError` at settings load time
- [ ] All flight API calls fail → `DEGRADED_MODE` flag set, partial plan returned
- [ ] Weather API fails → `WeatherContext.is_estimated=True`
- [ ] `budget_ceiling = 0.01` → rejected at validation with minimum budget recommendation
- [ ] `num_children=2` with empty `children_ages` → default ages injected, `ASSUMPTION_MADE` flag
- [ ] `must_visit` with nonexistent place → `unscheduled_must_visit` populated
- [ ] `avoid_activities` conflicts with 90% of attractions → warning flag added
- [ ] Exotic currency code → static fallback rate used

**Acceptance Criteria:**  
✅ All validation errors produce user-readable messages  
✅ System never crashes (all exceptions caught)  
✅ `ASSUMPTION_MADE` flag appears when children_ages defaulted  
✅ `DEGRADED_MODE` flag appears when all APIs fail

---

### Milestone 5.4 — Observability & Logging

- [ ] Configure `structlog` with JSON output for production, `ConsoleRenderer` for debug
- [ ] Verify all tools emit structured logs: agent, tool, latency_ms, result_count
- [ ] Verify orchestrator emits phase transition logs
- [ ] Verify `execution_trace` in `FinalTripPlan` is fully populated on every run:
  - [ ] `total_duration_seconds` is accurate
  - [ ] `orchestrator_cycles` matches actual cycles run
  - [ ] `tools_called` includes every tool invoked
  - [ ] `api_calls_made` is non-zero for live runs

**Acceptance Criteria:**  
✅ `LOG_LEVEL=DEBUG` produces detailed, structured JSON logs  
✅ `execution_trace` is complete and accurate on all E2E tests  
✅ No API keys or PII appear in logs

---

### Milestone 5.5 — Test Coverage & Code Quality

- [ ] Run `pytest --cov=tripmaker --cov-report=term-missing`:
  - [ ] `tools/` and `models/` coverage ≥ 85%
  - [ ] `core/` coverage ≥ 75%
- [ ] Run `ruff check src/` — zero linting errors
- [ ] Run `mypy src/tripmaker/ --strict` — zero type errors (or documented ignores)
- [ ] Write `README.md`:
  - [ ] Project description and architecture overview
  - [ ] Setup instructions (clone, `uv sync`, configure `.env`)
  - [ ] Usage examples with CLI commands
  - [ ] Links to all docs files

**Acceptance Criteria:**  
✅ Test coverage ≥ 85% on tools and models  
✅ Zero ruff linting errors  
✅ README covers full setup-to-run journey  
✅ `python -m tripmaker plan --help` shows well-formatted help text

---

## Summary Checklist

| Phase | Status |
|---|---|
| Phase 1 — Environment & API Validation | `[ ]` |
| Phase 2 — Tool Development & Unit Tests | `[ ]` |
| Phase 3 — Agent Prompts & Isolated Testing | `[ ]` |
| Phase 4 — Orchestration & Feedback Loops | `[ ]` |
| Phase 5 — E2E Testing, Hardening & CLI | `[ ]` |

---

## Timeline Estimate

| Phase | Effort |
|---|---|
| Phase 1 | ~6 hours |
| Phase 2 | ~16 hours |
| Phase 3 | ~8 hours |
| Phase 4 | ~12 hours |
| Phase 5 | ~10 hours |
| **Total** | **~52 hours** |
