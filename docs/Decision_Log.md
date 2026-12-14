# Architectural Decision Records (ADR)
# Multi-Agent Autonomous Travel Planner (TripMaker)

**Version:** 1.0.0  
**Status:** Ratified  
**Last Updated:** 2026-11-30  
**Authors:** Principal Engineering Team  

---

## Overview

This document records the key architectural decisions made during the design of TripMaker. Each ADR captures the context of the decision, the options considered, the chosen approach, its trade-offs, and the consequences. This log should be updated whenever a significant architectural decision is revisited or reversed.

---

## ADR-001: Framework Selection — Why Agno for Multi-Agent Architecture

**Status:** Accepted  
**Date:** 2026-10-14  
**Decision Makers:** Principal Engineering Team

### Context

We needed a Python framework capable of:
1. Orchestrating multiple specialized AI agents, each owning specific domains.
2. Supporting structured output (Pydantic models) as first-class output types.
3. Enabling tool use / function calling with strong type safety.
4. Being model-agnostic (allowing swaps between OpenAI, Anthropic, and others).
5. Supporting both synchronous and asynchronous execution.
6. Maintaining active development and production-grade stability.

### Options Considered

| Framework | Strengths | Weaknesses |
|---|---|---|
| **Agno (formerly Phidata)** | Native multi-agent teams, Pydantic structured output, model-agnostic, active dev, lightweight | Smaller ecosystem than LangChain |
| **LangChain + LangGraph** | Massive ecosystem, graph-based orchestration, many integrations | Complex setup, heavy abstractions, inconsistent API across versions |
| **AutoGen (Microsoft)** | Strong multi-agent conversation loops | Less production-ready, limited structured output |
| **CrewAI** | Role-based agent design, easy setup | Less flexibility in structured output, fewer model integrations |
| **Custom (raw OpenAI function calling)** | Full control, zero abstraction overhead | High implementation cost, no orchestration primitives |
| **Semantic Kernel** | Microsoft-backed, multi-language | Python support lagging, overly enterprise-focused |

### Decision

**Selected: Agno (formerly Phidata)**

### Rationale

1. **Native structured output:** Agno supports `response_model=PydanticModel` on every Agent, which is central to our inter-agent communication design. This eliminates custom output parsers.

2. **Multi-agent teams:** Agno's `Team` and nested `Agent` patterns natively support the hierarchical orchestrator → specialist agent design without requiring complex graph configuration.

3. **Model agnostic:** We can switch between `OpenAIChat`, `AnthropicChat`, or other models at the Agent level without changing tool definitions or orchestration logic.

4. **Tool registration is Pythonic:** Tools are standard Python functions with type annotations and docstrings. Agno auto-generates the JSON Schema from type hints — no manual schema authoring required.

5. **Lightweight abstractions:** Agno does not over-abstract. When we need fine-grained control (e.g., custom `TripPlanState`), we can bypass framework primitives and use raw Python.

6. **Active development:** Agno has a rapid release cadence and strong production adoption signals as of 2026.

### Trade-offs Accepted

- **Smaller ecosystem:** Agno has fewer pre-built integrations than LangChain. We accept this because we build all tool integrations from scratch anyway.
- **Maturing documentation:** Agno docs are improving but not as comprehensive as LangChain. Mitigated by thorough internal documentation (this document set).

### Consequences

- All agents are Agno `Agent` instances.
- The Orchestrator uses Agno's team coordination primitives.
- Tool functions are standard Python async functions registered for Agno.
- Response models are Pydantic v2 models (Agno requires Pydantic v2).

---

## ADR-002: Orchestration Pattern — Hierarchical Coordinator vs. Pipeline vs. Autonomous Team

**Status:** Accepted  
**Date:** 2026-10-14  
**Decision Makers:** Principal Engineering Team

### Context

There are three primary orchestration patterns for multi-agent systems:

1. **Sequential Pipeline:** Agents run in a fixed sequence. Output of Agent A is input to Agent B.
2. **Autonomous Agent Team:** Agents communicate peer-to-peer; any agent can message any other.
3. **Hierarchical Coordinator:** A lead orchestrator delegates to specialists, collects results, and synthesizes the final output.

### Options Considered

#### Option A: Sequential Pipeline
```
User → Validator → FlightsAgent → HotelsAgent → AttractionsAgent → BudgetAgent → Output
```
- **Pros:** Simple to implement and reason about.
- **Cons:** No parallelism; failure at any stage breaks the entire pipeline; replanning requires custom backtracking.

#### Option B: Autonomous Agent Team (Peer-to-Peer)
```
All agents share a message bus; any agent can call any other.
```
- **Pros:** Maximum flexibility; agents self-organize.
- **Cons:** Extremely difficult to debug; circular dependencies possible; non-deterministic execution order; conflict resolution becomes emergent and unpredictable.

#### Option C: Hierarchical Coordinator (Selected)
```
User → Orchestrator → [FlightsHotelsAgent, AttractionsAgent] → BudgetAgent → Orchestrator → Output
```
- A single Lead Orchestrator controls execution; sub-agents communicate only through the orchestrator.
- **Pros:** Deterministic execution; replanning is explicit and controllable; conflict resolution centralized; execution trace is readable and debuggable.
- **Cons:** Orchestrator is a single point of failure; slightly more complex than a simple pipeline.

### Decision

**Selected: Option C — Hierarchical Coordinator**

### Rationale

1. **Replanning requirement:** Our system needs to loop back when the Budget Agent detects an overage. In a hierarchical design, the orchestrator simply re-issues a task packet with adjusted constraints — a natural fit. A pipeline would require custom backtracking.

2. **Conflict resolution centralization:** Geographic and temporal conflicts can only be resolved by an entity with global context. The Orchestrator holds the full `TripPlanState` and is the only entity qualified to make cross-domain decisions.

3. **Execution trace readability:** The `execution_trace` field in `FinalTripPlan` requires knowing exactly which agents were invoked, in what order, and how many replan cycles ran. A peer-to-peer system makes this nearly impossible to reconstruct reliably.

4. **Testability:** The hierarchical design allows each sub-agent to be tested in complete isolation (Phase 3 of the roadmap) before integration. Peer-to-peer agents have implicit dependencies that make isolated testing impractical.

5. **Failure isolation:** If the `attractions_routes_agent` fails, the orchestrator can still produce a partial plan with flights, hotel, and budget only — degrading gracefully.

### Parallelism Note

Although hierarchical, **Flights & Hotels** search and **Weather fetching** run in parallel (Phase A of `decompose_task`). The orchestrator issues both task packets simultaneously and awaits both results before proceeding to Attractions planning. This achieves partial parallelism within the hierarchical framework.

### Trade-offs Accepted

- The Orchestrator is a single point of failure. Accepted because:
  - The Orchestrator contains no external API calls (it delegates those to agents).
  - Its logic is pure Python orchestration — robust and deterministic.
  - A failing Orchestrator propagates a clean `AgentError` to the user.

### Consequences

- `TripPlanState` is owned exclusively by the Orchestrator.
- Sub-agents are stateless — they receive a task packet and return a result packet.
- No sub-agent stores state between invocations or across sessions.
- The replanning loop has a hard maximum of 3 cycles to prevent infinite loops.

---

## ADR-003: Deterministic vs. Probabilistic Calculations — Budget Arithmetic

**Status:** Accepted  
**Date:** 2026-10-14  
**Decision Makers:** Principal Engineering Team

### Context

The Budget Agent needs to aggregate costs from multiple sources and compare the total against the user's budget ceiling. This can be done in two ways:

1. **LLM-native arithmetic:** Ask the LLM to sum the values and compute the overage.
2. **Deterministic Python tool:** Write a pure Python function to perform the arithmetic, register it as a tool, and instruct the Budget Agent to always call the tool.

### The Problem with LLM Arithmetic

Large language models are probabilistic next-token predictors. Even the best models exhibit systematic arithmetic errors on multi-step float addition, particularly when:
- Values have many decimal places.
- There are 6+ addends.
- The model is simultaneously processing large amounts of contextual information.

**Documented failure mode:**
```
Budget ceiling: $3,500.00
Line items: Flights $1,640 + Hotel $1,170 + Activities $230 + Meals $280 + Transport $120 + Misc $57
Correct total: $3,497.00
LLM response (example): "$3,510.00"  ← off by $13; causes false positive budget violation
```

A false positive overage of $13 would trigger an unnecessary replanning cycle, degrading user experience and consuming additional API quota.

### Decision

**Delegate all arithmetic to a deterministic Python tool: `calculate_budget_variance()`**

The Budget Agent's system instructions **explicitly prohibit** LLM arithmetic:

```
CRITICAL RULES:
- NEVER perform arithmetic yourself. ALWAYS use the calculate_budget_variance tool.
  The tool is deterministic Python. LLM arithmetic is unreliable.
- NEVER round numbers. Use exact float values from tool output.
```

### Generalization of the Principle

This principle extends to **all deterministic logic in TripMaker**:

| Logic | Implementation | Rationale |
|---|---|---|
| Budget aggregation | Pure Python (`calculate_budget_variance`) | Arithmetic must be exact |
| Temporal conflict detection | Pure Python (`detect_temporal_conflicts`) | Time comparisons must be exact |
| Geographic conflict detection | Pure Python + haversine formula | Distance math must be exact |
| Activity scheduling | Pure Python (`plan_daily_routes`) | Scheduling must be deterministic |
| ISO duration parsing | Pure Python regex | String parsing must be exact |
| Currency conversion | API call + Python arithmetic | Rates from authoritative source |

LLMs are used **only** for tasks requiring language understanding:
- Interpreting user preferences into structured packets.
- Synthesizing natural language summaries.
- Classifying activity categories from raw web text.
- Generating contextual conflict resolution log descriptions.

### Trade-offs Accepted

- **Slightly more code:** Each deterministic logic block requires a standalone Python function and unit tests. Acceptable — these functions are small, fast, and 100% testable.
- **Tool call overhead:** Every budget calculation routes through the agent's tool call mechanism. Latency is negligible (< 1ms for the Python arithmetic itself).

### Consequences

- `calculate_budget_variance` has 100% test coverage with exact numerical assertions.
- Any future arithmetic MUST be implemented as a Python tool, never delegated to the LLM.
- Budget-related bugs are deterministic and reproducible — no flakiness from LLM randomness.

---

## ADR-004: Structured Output Strategy — Pydantic for Inter-Agent Communication

**Status:** Accepted  
**Date:** 2026-10-14  
**Decision Makers:** Principal Engineering Team

### Context

In a multi-agent system, agents need to pass data to each other. This can be done via:

1. **Unstructured text / free-form JSON strings:** Agents communicate via natural language or loosely-typed JSON; the receiving agent parses the message.
2. **Strict Pydantic schemas:** All inter-agent messages conform to strongly-typed Pydantic models, enforced by Agno's `response_model`.

### The Problem with Unstructured Communication

- Receiving agents must parse and validate messages — adding an extra LLM inference pass or brittle regex parser.
- Schema drift: subtle changes in one agent's output format silently break another agent's input parsing.
- Debugging is hard: format issues are indistinguishable from logic issues.
- Testing is unreliable: mocks must match an informal, undocumented format.

### Decision

**All inter-agent communication uses strictly-typed Pydantic v2 models.**

### Implementation

Every agent-to-agent exchange uses a dedicated Pydantic model pair:

| Communication | Input | Output |
|---|---|---|
| Orchestrator → Flights & Hotels Agent | `FlightHotelTaskPacket` | `FlightHotelResultPacket` |
| Orchestrator → Attractions Agent | `AttractionsTaskPacket` | `AttractionsResultPacket` |
| Orchestrator → Budget Agent | `BudgetTaskPacket` | `BudgetAuditReport` or `BudgetViolationAlert` |
| Orchestrator → Final Output | `TripPlanState` | `FinalTripPlan` |

Agno enforces `response_model` by:
1. Generating a JSON Schema from the Pydantic model.
2. Passing the schema to the LLM via function-calling or structured output API.
3. Validating the LLM's output against the schema before returning it.
4. Raising `ValidationError` if the output does not conform.

### Design Principles for Packet Models

- **Immutable after creation:** Packets are DTOs (Data Transfer Objects) with no business logic.
- **No cross-references between packets:** Each packet is self-contained.
- **Optional fields have explicit defaults:** All optional fields have `None` defaults or `Field(default_factory=list)`.
- **Errors are always a list:** Every result packet includes `errors: list[AgentError]` for partial success states.

### Benefits Realized

1. **Type safety at runtime:** `result_packet.recommended_hotel.nightly_rate_usd` is immediately accessible without parsing or null-checking.
2. **Self-documenting contracts:** Each packet model is the living specification of what agents need from each other.
3. **Testability:** Inputs and expected outputs are Pydantic instances — no string fixtures needed.
4. **Refactoring safety:** Field renames are caught by `mypy` across the entire codebase immediately.
5. **Serialization:** Every model serializes to JSON via `model_dump_json()` for output and logging.

### Trade-offs Accepted

- **Schema evolution requires updates:** Changing a Pydantic field requires updating all test fixtures and mocks. Small maintenance cost for large reliability gain.
- **Occasional LLM validation failures:** In rare cases, the LLM may fail to conform to the schema. Agno retries once automatically; if still failing, an `AgentError` is returned.

### Consequences

- All `models/` files are the canonical source of truth for data shapes.
- No raw dictionaries passed between agents or between agent and orchestrator.
- `FinalTripPlan` Pydantic model is the complete specification of the system's output contract.
- Future agents MUST define their own Pydantic task and result packet models before implementation begins.

---

## ADR-005: API Selection — Amadeus as Primary Flight/Hotel Data Source

**Status:** Accepted  
**Date:** 2026-10-14  
**Decision Makers:** Principal Engineering Team

### Context

We needed a reliable, structured source for flight and hotel data.

### Options Considered

| Option | Data Quality | API Structure | Free Tier | Legal Risk |
|---|---|---|---|---|
| **Amadeus API** | High (GDS data) | REST, well-documented | Yes (test env) | None |
| **Skyscanner API** | High | REST | Partner only | Low |
| **SerpAPI (Google Flights scraping)** | Medium | JSON (scraped) | Limited | Medium |
| **Direct airline APIs** | Very high | Varies per airline | No | None |
| **Kayak scraping** | Medium | HTML scraping | None | High |

### Decision

**Primary: Amadeus API. Secondary/Fallback: SerpAPI**

### Rationale for Amadeus

1. **GDS data:** Amadeus is one of three major Global Distribution Systems worldwide. Its flight data is used by airlines and travel agencies globally — the most authoritative API-accessible source.
2. **Structured, typed responses:** Clean JSON with consistent schemas. Parsing is straightforward.
3. **Free test environment:** Full-featured test environment at no cost for development and testing.
4. **Hotel data included:** Single authentication mechanism for both flights and hotels.
5. **No legal risk:** Official API with clear terms of service.

### Rationale for SerpAPI as Fallback

1. **Broader coverage:** When Amadeus test data returns zero results, SerpAPI provides Google Flights data with broader coverage.
2. **Rate limit hedge:** When Amadeus monthly quota is exhausted, SerpAPI serves as the fallback.

### Trade-offs Accepted

- **Amadeus test data is limited:** The test environment has synthetic data; some routes may return zero results during development. SerpAPI fallback mitigates this.
- **Rate limits:** Amadeus free tier is 2,000 calls/month. Heavy testing may require upgrade.
- **SerpAPI is scraping-based:** If Google changes its page structure, SerpAPI may temporarily break. Treated as fallback only.

### Consequences

- `search_flights` and `search_hotels` always try Amadeus first.
- SerpAPI is called only on Amadeus failure (empty results, rate limit, timeout).
- Amadeus OAuth2 token is cached for 29 minutes to minimize authentication overhead.
- Production upgrade path: Amadeus Production API (requires formal application and agreement).

---

## ADR-006: Backend on Netlify in TypeScript (Functions, Database, Blobs, Identity)

**Status:** Accepted
**Date:** 2026-11-30
**Supersedes in part:** ADR-001 (Agno) and ADR-003 (Python tools) for the deployed product; see Consequences.

### Context

The course requires the product to be deployed on Netlify with continuous deployment from GitHub, using Netlify Database (Postgres), Netlify Blobs for files, Netlify Identity for users, and Netlify Functions as the only way to reach the backend. Netlify Functions run TypeScript/JavaScript or Go only; there is no Python runtime, and Netlify does not host long-running servers. The original design (ADR-001) runs the agents in Python with Agno.

### Options Considered

| Option | Summary | Main drawback |
|---|---|---|
| A. All on Netlify, TypeScript | API and planner as Netlify Functions; long planning runs in a Background Function (up to 15 minutes) | Python/Agno code is not used in production |
| B. Hybrid | Python agents on another host (Render, Railway); Netlify Functions proxy to it | A second platform to deploy, secure and pay for; extra latency and cold starts |

### Decision

Option A. The backend is written in TypeScript inside `demo/`:

- `netlify/functions/trips.mts`: `GET/POST /api/trips`, `GET/DELETE /api/trips/:id`
- `netlify/functions/trip-photo.mts`: `GET/PUT/DELETE /api/trips/:id/photo` (Netlify Blobs store `trip-photos`)
- `netlify/functions/plan-trip.mts`: Background Function that plans a queued trip and saves the result
- `netlify/database/migrations/`: Postgres schema (table `trips`), applied by Netlify on every deploy
- Netlify Identity: users sign up and sign in in the browser (`@netlify/identity`); functions read the user from the session cookie with `getUser()`
- `server/handlers.ts` holds all logic as plain functions with injected dependencies, so it is unit-tested without Netlify.

### Rationale

1. One platform, matching the course requirements and the GitHub → Netlify continuous-deployment flow.
2. The browser demo already contains the deterministic planner in TypeScript, so the backend reuses it unchanged (top-down approach).
3. Background Functions remove the synchronous-timeout problem for multi-agent runs (PRD R-06).
4. Every pull request gets a Deploy Preview with its own database branch, so changes are tested end to end before merge.

### Trade-offs Accepted

- The Python models, tools and tests remain as the reference implementation and specification, but are not deployed.
- The LLM agents must be implemented in TypeScript (for example with the OpenAI/Anthropic SDKs or Netlify AI Gateway) instead of Agno.
- Netlify Identity only works on deployed sites, not under local `netlify dev`.

### Consequences

- Next step: replace the deterministic planner inside the Background Function with LLM-backed agents, keeping all money arithmetic in deterministic code (ADR-003 still applies in spirit).
- Architecture.md and the Roadmap must be updated to reflect the TypeScript runtime.
- Preview deploys get database branches that may contain copied user data; preview links should not be shared publicly.

## ADR-007: AI research agents with Claude through Netlify AI Gateway; free-text cities

**Status:** Accepted
**Date:** 2026-12-14
**Implements:** the "next step" of ADR-006.

### Context

The form only offered three origins and three destinations, because the planner worked over static sample data. Users must be able to type any city. Netlify AI Gateway gives Netlify Functions access to Claude (and OpenAI/Gemini) with no API key stored in the project: it sets `ANTHROPIC_API_KEY` and `ANTHROPIC_BASE_URL`, and usage is billed to the Netlify account's credits. There are still no live flight or hotel APIs (ADR-005 is superseded).

### Decision

- "From" and "To" are free-text fields (any city, any language, or an airport code; up to 80 characters).
- In the Background Function, two LLM agents run in parallel with `@anthropic-ai/sdk` (default model `claude-haiku-5-5` to save credits on the Free plan, overridable with `TRIPMAKER_AI_MODEL`):
  - **Flights & Hotels:** airports, time zones, 2–4 typical flights and two hotels per budget tier.
  - **Attractions & Routes:** attractions grouped by neighbourhood (including the user's must-see places), restaurants, typical weather and local transport cost.
- Each agent must answer through a forced tool call with a JSON schema. `server/agents.ts` validates and cleans every answer (drops invalid items, clamps numbers, fills empty hotel tiers) and turns them into the same `Destination` shape as the sample data.
- The existing deterministic planner then ranks flights, picks the hotel, builds the daily routes and runs the Budget agent's audit and replanning. All money arithmetic stays in code (ADR-003).
- Signed out, the browser demo still plans the sample cities only, and asks the user to sign in for any other city. AI runs only for signed-in users, which protects the AI credits.

### Rationale

1. The model does what it is good at (knowing places, hotels, airlines and typical prices); code does what must be exact (time, money, constraints).
2. Forced tool calls plus validation give a typed, checked result instead of free text.
3. The UI, database schema and API did not change: the plan has the same shape, with `dataSource: 'ai'`.

### Trade-offs Accepted

- Flights, hotels and prices are AI estimates, not live fares or availability. The UI says so on every AI plan.
- AI Gateway only works after the site has had a production deploy, and uses Netlify credits.
- Netlify Identity does not run locally, so `localhost` uses local test accounts. On the Free plan AI Gateway refuses calls from a developer's computer, so the AI path is tested with unit tests (a fake model) and on deployed sites.
- The Free plan has 300 credits a month as a hard limit; at Haiku 5.5 rates a trip costs well under one credit.

---

## Decision Log Summary

| ADR | Decision | Status | Date |
|---|---|---|---|
| ADR-001 | Use Agno as the multi-agent framework | Accepted | 2026-10-14 |
| ADR-002 | Use hierarchical coordinator orchestration pattern | Accepted | 2026-10-14 |
| ADR-003 | Delegate all arithmetic to deterministic Python tools | Accepted | 2026-10-14 |
| ADR-004 | Use Pydantic v2 for all inter-agent communication | Accepted | 2026-10-14 |
| ADR-005 | Use Amadeus as primary flight/hotel API with SerpAPI fallback | Superseded by PRD R-01 (Amadeus Self-Service shut down 2026-07-17) | 2026-10-14 |
| ADR-006 | Backend on Netlify in TypeScript (Functions, Database, Blobs, Identity) | Accepted | 2026-11-30 |
| ADR-007 | AI research agents (Claude via Netlify AI Gateway); free-text cities | Accepted | 2026-12-14 |

---

## How to Add a New ADR

```markdown
## ADR-XXX: [Short Title]

**Status:** Proposed | Accepted | Deprecated | Superseded by ADR-YYY
**Date:** YYYY-MM-DD
**Decision Makers:** [Names or roles]

### Context
[Why is this decision needed? What problem does it solve?]

### Options Considered
[Table or list of alternatives with pros/cons]

### Decision
[Exactly what was decided]

### Rationale
[Why this option over the alternatives]

### Trade-offs Accepted
[What downsides are acceptable and why]

### Consequences
[How does this decision affect the codebase going forward?]
```
