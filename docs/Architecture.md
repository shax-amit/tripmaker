# System Architecture & Engineering Design
# Multi-Agent Autonomous Travel Planner (TripMaker)

**Version:** 1.0.0  
**Status:** Approved for Engineering  
**Last Updated:** 2026-10-14  
**Authors:** Principal Engineering Team  

---

## Table of Contents

1. [High-Level System Flow](#1-high-level-system-flow)
2. [Technology Stack](#2-technology-stack)
3. [Agent Roles & Specifications](#3-agent-roles--specifications)
4. [Orchestration, Handoff & Conflict Resolution](#4-orchestration-handoff--conflict-resolution)
5. [Data Models & Pydantic Schemas](#5-data-models--pydantic-schemas)
6. [State Management](#6-state-management)
7. [Directory Structure](#7-directory-structure)
8. [Deployment Architecture](#8-deployment-architecture)

---

## 1. High-Level System Flow

### 1.1 End-to-End Workflow Diagram

```mermaid
flowchart TD
    A([User Input]) --> B[Input Validator\nPydantic UserPreferences]
    B -->|Validation Error| Z1([Return ValidationError])
    B -->|Valid| C[Lead Orchestrator Agent]

    C --> D{Decompose Task}

    D -->|Task: Find Flights & Hotels| E[Flights & Hotels Agent]
    D -->|Task: Get Weather Context| F[Weather Tool\ncalled by Orchestrator]

    E --> E1[search_flights tool]
    E --> E2[search_hotels tool]
    E1 --> E3[FlightOption list]
    E2 --> E4[HotelOption list]
    E3 & E4 --> G[Flights & Hotels\nResult Packet]

    F --> F1[WeatherContext]
    G & F1 --> C2

    C2[Orchestrator - Phase 2\nRoute Planning Delegation] --> H[Attractions & Routes Agent]
    H --> H1[fetch_attractions tool]
    H --> H2[plan_daily_routes tool]
    H1 --> H3[ActivityItem list]
    H2 --> H4[DailyPlan list]
    H3 & H4 --> I[Attractions Result Packet]

    I --> C3
    G --> C3

    C3[Orchestrator - Phase 3\nBudget Delegation] --> J[Budget Agent]
    J --> J1[calculate_budget_variance tool]
    J1 --> J2{Budget OK?}

    J2 -->|Within Limit| K[BudgetAuditReport OK]
    J2 -->|Over Budget| J3[BudgetViolationAlert]

    J3 --> C4[Orchestrator\nConflict Resolution Mode]
    C4 --> C4a{Which agent\nto replan?}
    C4a -->|Hotel too expensive| E
    C4a -->|Activity too expensive| H
    C4a -->|Max cycles exceeded| Z2([Return DEGRADED_PLAN\nwith warning])

    K --> C5[Orchestrator - Phase 4\nFinal Synthesis]
    C5 --> L[FinalTripPlan Assembly]
    L --> M[conflict_resolution_log\nand execution_trace]
    M --> N([Final Output\nMarkdown and JSON])
```

### 1.2 Agent Invocation Sequence

```mermaid
sequenceDiagram
    participant U as User
    participant V as Validator
    participant O as Orchestrator
    participant FH as Flights & Hotels Agent
    participant AR as Attractions & Routes Agent
    participant BA as Budget Agent

    U->>V: UserPreferences (JSON/CLI)
    V->>O: Validated UserPreferences
    
    O->>FH: FlightHotelTaskPacket
    activate FH
    FH->>FH: search_flights()
    FH->>FH: search_hotels()
    FH-->>O: FlightHotelResultPacket
    deactivate FH

    O->>AR: AttractionsTaskPacket (includes hotel geo-anchor)
    activate AR
    AR->>AR: get_weather_forecast()
    AR->>AR: fetch_attractions()
    AR->>AR: plan_daily_routes()
    AR-->>O: AttractionsResultPacket
    deactivate AR

    O->>BA: BudgetTaskPacket (all cost items)
    activate BA
    BA->>BA: calculate_budget_variance()
    
    alt Budget OK
        BA-->>O: BudgetAuditReport (status=OK)
    else Budget Violated
        BA-->>O: BudgetViolationAlert
        O->>FH: Replan with lower hotel budget
        FH-->>O: Updated FlightHotelResultPacket
        O->>BA: Re-audit
        BA-->>O: BudgetAuditReport (status=OK)
    end
    deactivate BA

    O->>O: Synthesize FinalTripPlan
    O-->>U: FinalTripPlan (Markdown + JSON)
```

---

## 2. Technology Stack

| Layer | Technology | Rationale |
|---|---|---|
| **Agent Framework** | Agno (formerly Phidata) | Native multi-agent teams, tool use, structured output, model-agnostic |
| **LLM Backend** | OpenAI GPT-4o (primary) / Claude 3.5 Sonnet (fallback) | Strong function-calling, structured output, reasoning quality |
| **Language** | Python 3.11+ | Ecosystem, async support, Pydantic compatibility |
| **Data Validation** | Pydantic v2 | Schema-first design, performance, excellent Agno integration |
| **HTTP Client** | `httpx` (async) | Non-blocking API calls, connection pooling |
| **Environment Config** | `python-dotenv` + `pydantic-settings` | Type-safe config management |
| **CLI Interface** | `rich` + `typer` | Beautiful terminal output, type-safe CLI args |
| **Testing** | `pytest` + `pytest-asyncio` + `respx` (mock HTTP) | Async test support, deterministic API mocking |
| **Logging** | `structlog` | JSON-structured logs for observability |
| **Package Management** | `uv` | Fast, reproducible installs |

---

## 3. Agent Roles & Specifications

### 3.1 Lead Orchestrator Agent

#### Identity & Goal
```
Name: "TripMaker Orchestrator"
Role: Master planner and coordinator of the travel planning pipeline.
Goal: Accept user travel preferences and coordinate all sub-agents to produce
      a complete, conflict-free, budget-compliant, personalized travel itinerary.
```

#### System Instructions (Full Prompt)
```
You are the Lead Orchestrator for TripMaker, an autonomous multi-agent travel planning system.

Your responsibilities:
1. Parse and validate the user's travel preferences.
2. Decompose the planning task into domain-specific sub-tasks.
3. Delegate each sub-task to the appropriate specialist agent.
4. Collect structured result packets from each agent.
5. Detect and resolve all scheduling, geographic, and budget conflicts.
6. Synthesize all components into a single, unified FinalTripPlan.
7. Ensure the final plan is internally consistent (no overlapping schedules,
   no budget overages, no geographic impossibilities).

Decision rules:
- ALWAYS invoke the Budget Agent last, after all cost components are collected.
- If the Budget Agent returns a BudgetViolationAlert, you MUST trigger replanning.
- Maximum 3 replanning cycles. If limit exceeded, return a DEGRADED_PLAN with a warning.
- All inter-agent communication MUST use Pydantic-structured packets. Never pass raw strings.
- Log every conflict detection and resolution in the conflict_resolution_log.
- Do NOT add any activity, hotel, or flight that was not returned by a sub-agent tool.
  You are a coordinator, not a creative generator of travel content.

Output: A complete FinalTripPlan Pydantic object.
```

#### Decomposition Logic

```python
def decompose_task(prefs: UserPreferences) -> list[AgentTask]:
    tasks = []

    # Phase 1: Flights & Hotels first (establishes geo-anchor and cost baseline)
    tasks.append(AgentTask(
        agent="flights_hotels_agent",
        priority=1,
        parallel_group="A",
        packet=FlightHotelTaskPacket(
            origin=prefs.origin_city,
            destination=prefs.destination_city,
            departure_date=prefs.departure_date,
            return_date=prefs.return_date,
            num_travelers=prefs.num_travelers,
            budget_style=prefs.budget_style,
            accommodation_preference=prefs.accommodation_preference,
            flight_class=prefs.flight_class,
            usable_budget_usd=prefs.budget_ceiling_usd * 0.9,  # 10% buffer deducted
        )
    ))

    # Phase 2: Attractions after hotel geo-anchor is established
    tasks.append(AgentTask(
        agent="attractions_routes_agent",
        priority=2,
        parallel_group="B",  # B waits for A to complete
        packet=AttractionsTaskPacket(
            destination=prefs.destination_city,
            trip_days=prefs.trip_duration_days,
            departure_date=prefs.departure_date,
            return_date=prefs.return_date,
            traveler_profile=prefs.traveler_profile,
            pace_preference=prefs.pace_preference,
            interests=prefs.interests,
            must_visit=prefs.must_visit,
            avoid_activities=prefs.avoid_activities,
            num_travelers=prefs.num_travelers,
            children_ages=prefs.children_ages,
            dietary_restrictions=prefs.dietary_restrictions,
        )
    ))

    # Phase 3: Budget audit always last
    tasks.append(AgentTask(
        agent="budget_agent",
        priority=3,
        parallel_group="C",  # C waits for B to complete
        packet=None  # Populated after A and B results are received
    ))

    return tasks
```

#### Synthesis Rules

1. **Temporal anchor:** The selected outbound flight's arrival time dictates Day 1 activity availability.
2. **Geographic anchor:** The selected hotel's location dictates the most efficient attraction clusters.
3. **Budget anchor:** The `BudgetAuditReport.total_spent_usd` MUST be <= `UserPreferences.budget_ceiling_usd`.
4. **must_visit guarantee:** Every item in `must_visit` MUST appear in a `DailyPlan`, or be logged in `conflict_resolution_log` with reason.
5. **Conflict priority:** Budget > Temporal > Geographic. Budget conflicts resolved before temporal ones.

---

### 3.2 Flights & Hotels Agent

#### Identity & Goal
```
Name: "Flights & Hotels Specialist"
Role: Sourcing all transportation and accommodation for the trip.
Goal: Find the best flight and hotel options within the user's budget style,
      returning structured, verified options ranked by value.
```

#### System Instructions
```
You are the Flights & Hotels Specialist for TripMaker.

Your job:
1. Search for outbound and return flights for the specified route and dates.
2. Search for hotel accommodation for the full trip duration.
3. Rank and filter options by quality/price fit for the user's budget_style.
4. Return ONLY structured FlightOption and HotelOption objects - never raw text.

Flight selection rules:
- Prefer nonstop flights; if unavailable, use minimum stops.
- Rank by: (0.5 x normalized_price) + (0.3 x normalized_duration) + (0.2 x stops_penalty)
- Outbound: Prefer daytime or evening departures (06:00-23:00).
- Return: Ensure departure allows hotel checkout (checkout by 11:00, flight not before 14:00
  unless pace=PACKED).

Hotel selection rules:
- Filter star rating by budget_style:
    BACKPACKER: 1-2 stars (hostels acceptable)
    MID_RANGE: 3 stars
    LUXURY: 4-5 stars
    ULTRA_LUXURY: 5 stars only
- Prefer hotels within 3km of city center unless must_visit items cluster elsewhere.
- Always include total cost (nightly_rate x trip_duration_nights) in the result.

CRITICAL: Use the search_flights and search_hotels tools.
Do NOT invent flight numbers, prices, or hotel names.
If tools return no results, return an empty list with an error flag.
```

#### Tools Available
- `search_flights(origin, destination, departure_date, return_date, num_travelers, flight_class, max_stops, budget_usd_per_person) -> list[FlightOption]`
- `search_hotels(destination, check_in_date, check_out_date, num_guests, budget_style, accommodation_preference, max_distance_km_center) -> list[HotelOption]`

#### Handoff Protocol

**Receives:** `FlightHotelTaskPacket`  
**Returns:** `FlightHotelResultPacket` containing:
- `outbound_flights: list[FlightOption]` (1-3 ranked options)
- `return_flights: list[FlightOption]` (1-3 ranked options)
- `hotels: list[HotelOption]` (1-3 ranked options)
- `recommended_outbound_flight: FlightOption`
- `recommended_return_flight: FlightOption`
- `recommended_hotel: HotelOption`
- `subtotal_cost_usd: float`
- `errors: list[AgentError]`

---

### 3.3 Attractions & Routes Agent

#### Identity & Goal
```
Name: "Attractions & Routes Curator"
Role: Planning the day-by-day experiential content of the trip.
Goal: Create a geographically optimized, pace-appropriate, preference-aligned
      daily itinerary for every day of the trip.
```

#### System Instructions
```
You are the Attractions & Routes Curator for TripMaker.

Your job:
1. Fetch weather forecast for the destination and trip dates.
2. Fetch attraction recommendations filtered by user interests, profile, and constraints.
3. Construct a day-by-day itinerary that is:
   a. Geographically clustered (nearby attractions on the same day)
   b. Temporally consistent (no overlapping activities, realistic transit times)
   c. Paced appropriately (RELAXED=1-2, MODERATE=2-4, PACKED=4-6 activities/day)
   d. Weather-aware (outdoor activities on sunny days; indoor on rainy days)
   e. Profile-appropriate (family-safe, senior-friendly, couple-romantic as needed)

Day planning rules:
- Day 1 (arrival): Only afternoon/evening if flight arrives before 14:00; else evening only.
- Last day (departure): Only morning activities; none if flight departs before 11:00.
- Meals: Include at least 2 meal slots per full day.
- must_visit items: Highest scheduling priority; assign optimal day and time slot.
- Geographic clustering: Use district tagging. Never place attractions from opposite
  districts in the same day unless transit is confirmed under 20 minutes.

CRITICAL: Use the fetch_attractions and plan_daily_routes tools.
Do NOT invent attractions or restaurants. Tag outdoor activities as WEATHER_DEPENDENT.
```

#### Tools Available
- `get_weather_forecast(destination, start_date, end_date) -> WeatherContext`
- `fetch_attractions(destination, interests, traveler_profile, must_visit, avoid_activities, children_ages, dietary_restrictions) -> list[ActivityItem]`
- `plan_daily_routes(activities, hotel_location, trip_days, departure_date, arrival_day_start_time, departure_day_cutoff_time, pace_preference, weather_context) -> list[DailyPlan]`

#### Handoff Protocol

**Receives:** `AttractionsTaskPacket`  
**Returns:** `AttractionsResultPacket` containing:
- `daily_plans: list[DailyPlan]`
- `weather_context: WeatherContext`
- `total_activities_cost_usd: float`
- `total_meals_cost_usd: float`
- `total_local_transport_cost_usd: float`
- `unscheduled_must_visit: list[str]`
- `errors: list[AgentError]`

---

### 3.4 Budget Management Agent

#### Identity & Goal
```
Name: "Budget Auditor"
Role: Financial controller and enforcer for the travel plan.
Goal: Perform deterministic cost aggregation, variance analysis, and
      budget compliance enforcement for all travel plan components.
```

#### System Instructions
```
You are the Budget Auditor for TripMaker.

Your job:
1. Receive all cost components from the Orchestrator.
2. Call the calculate_budget_variance tool to compute totals deterministically.
3. If total > budget_ceiling: emit BudgetViolationAlert identifying top cost drivers.
4. If total <= budget_ceiling: emit BudgetAuditReport with status OK.
5. Always compute the contingency buffer (10% of budget_ceiling) as reserved funds.

CRITICAL RULES:
- NEVER perform arithmetic yourself. ALWAYS use the calculate_budget_variance tool.
  The tool is deterministic Python. LLM arithmetic is unreliable.
- NEVER round numbers. Use exact float values from tool output.
- Report ALL line items individually in the breakdown.
- Flag LOW_BUFFER if remaining budget after all costs is less than 5% of budget_ceiling.

When emitting BudgetViolationAlert:
- Identify the top 2 cost drivers by absolute USD value.
- Recommend specific reduction targets (e.g., "reduce hotel to save $XX").
- Do NOT choose the reduction yourself. The Orchestrator decides the replan strategy.
```

#### Tools Available
- `calculate_budget_variance(budget_ceiling_usd, contingency_pct, line_items) -> BudgetAuditReport`
- `convert_currency(amount_usd, target_currency) -> CurrencyConversionResult`

#### Handoff Protocol

**Receives:** `BudgetTaskPacket`  
**Returns:** One of:
- `BudgetAuditReport` (status=`OK` or `LOW_BUFFER`)
- `BudgetViolationAlert` (status=`OVER_BUDGET`, with reduction recommendations)

---

## 4. Orchestration, Handoff & Conflict Resolution

### 4.1 Orchestrator State Machine

```mermaid
stateDiagram-v2
    [*] --> VALIDATING: User input received
    VALIDATING --> DECOMPOSING: Validation passed
    VALIDATING --> ERROR: Validation failed

    DECOMPOSING --> FLIGHT_HOTEL_PLANNING: Task packets created
    FLIGHT_HOTEL_PLANNING --> ATTRACTIONS_PLANNING: FlightHotelResultPacket received
    ATTRACTIONS_PLANNING --> BUDGET_AUDITING: AttractionsResultPacket received
    
    BUDGET_AUDITING --> SYNTHESIZING: BudgetAuditReport OK
    BUDGET_AUDITING --> REPLANNING: BudgetViolationAlert received
    
    REPLANNING --> FLIGHT_HOTEL_PLANNING: Replan hotels
    REPLANNING --> ATTRACTIONS_PLANNING: Replan activities
    REPLANNING --> ERROR: Max replan cycles (3) exceeded
    
    SYNTHESIZING --> DONE: FinalTripPlan assembled
    DONE --> [*]
    ERROR --> [*]
```

### 4.2 Budget Conflict Feedback Loop

```
1. Budget Agent emits BudgetViolationAlert:
   {
     "overage_usd": 450.00,
     "top_cost_drivers": [
       {
         "category": "ACCOMMODATION",
         "cost": 1680.00,
         "recommendation": "Target hotels <= $200/night"
       },
       {
         "category": "FLIGHTS",
         "cost": 1240.00,
         "recommendation": "Consider 1-stop option to save $200"
       }
     ],
     "replan_cycle": 1
   }

2. Orchestrator receives alert:
   - Reads top cost driver: ACCOMMODATION
   - Computes new hotel budget ceiling:
       new_hotel_budget = current_hotel_cost - overage - 10%_safety_margin
   - Creates new FlightHotelTaskPacket with:
       max_hotel_nightly_rate = new_hotel_budget / trip_nights

3. Flights & Hotels Agent replans with tighter constraint:
   - Searches hotels with new max nightly rate
   - Returns updated FlightHotelResultPacket

4. Budget Agent re-audits:
   - If OK -> proceed to synthesis
   - If still violated -> cycle 2 (target next cost driver)
   - If cycle 3 fails -> emit DEGRADED_PLAN
```

### 4.3 Geographic Conflict Detection

```python
def detect_geographic_conflicts(daily_plans: list[DailyPlan]) -> list[GeographicConflict]:
    conflicts = []
    for day in daily_plans:
        for i in range(len(day.activities) - 1):
            act_a = day.activities[i]
            act_b = day.activities[i + 1]
            # Haversine distance between consecutive activity coordinates
            dist_km = haversine(act_a.activity.coordinates, act_b.activity.coordinates)
            # Estimated transit time assuming 20 km/h average urban speed
            transit_min = (dist_km / 20) * 60
            if transit_min > 45:  # Threshold: 45 minutes
                conflicts.append(GeographicConflict(
                    day=day.date,
                    activity_a=act_a.activity.name,
                    activity_b=act_b.activity.name,
                    estimated_transit_min=transit_min,
                    distance_km=dist_km
                ))
    return conflicts
```

**Resolution:** Activities causing conflicts are swapped with alternatives from the same district, or moved to a different day where the route is geographically efficient.

### 4.4 Temporal Conflict Detection

```python
def detect_temporal_conflicts(daily_plans: list[DailyPlan]) -> list[TemporalConflict]:
    conflicts = []
    for day in daily_plans:
        sorted_activities = sorted(day.activities, key=lambda a: a.start_time)
        for i in range(len(sorted_activities) - 1):
            current = sorted_activities[i]
            next_act = sorted_activities[i + 1]
            current_end = current.start_time + timedelta(minutes=current.activity.duration_minutes)
            if current_end > next_act.start_time:
                overlap_minutes = (current_end - next_act.start_time).seconds // 60
                conflicts.append(TemporalConflict(
                    day=day.date,
                    activity_a=current.activity.name,
                    activity_b=next_act.activity.name,
                    overlap_minutes=overlap_minutes
                ))
    return conflicts
```

---

## 5. Data Models & Pydantic Schemas

### 5.1 Core Enums

```python
from pydantic import BaseModel, Field, model_validator
from datetime import date, datetime, time, timedelta
from typing import Optional
from uuid import uuid4
from enum import Enum

class TravelerProfile(str, Enum):
    SOLO = "SOLO"
    COUPLE = "COUPLE"
    FRIENDS_GROUP = "FRIENDS_GROUP"
    FAMILY_WITH_KIDS = "FAMILY_WITH_KIDS"
    SENIOR = "SENIOR"

class BudgetStyle(str, Enum):
    BACKPACKER = "BACKPACKER"
    MID_RANGE = "MID_RANGE"
    LUXURY = "LUXURY"
    ULTRA_LUXURY = "ULTRA_LUXURY"

class AccommodationPreference(str, Enum):
    HOSTEL = "HOSTEL"
    HOTEL = "HOTEL"
    BOUTIQUE_HOTEL = "BOUTIQUE_HOTEL"
    AIRBNB = "AIRBNB"
    RESORT = "RESORT"
    VILLA = "VILLA"

class PacePreference(str, Enum):
    RELAXED = "RELAXED"
    MODERATE = "MODERATE"
    PACKED = "PACKED"

class FlightClass(str, Enum):
    ECONOMY = "ECONOMY"
    PREMIUM_ECONOMY = "PREMIUM_ECONOMY"
    BUSINESS = "BUSINESS"
    FIRST = "FIRST"

class ActivityCategory(str, Enum):
    MUSEUM = "MUSEUM"
    HISTORICAL = "HISTORICAL"
    NATURE = "NATURE"
    FOOD_DRINK = "FOOD_DRINK"
    NIGHTLIFE = "NIGHTLIFE"
    SHOPPING = "SHOPPING"
    ADVENTURE = "ADVENTURE"
    BEACH = "BEACH"
    TRANSPORT = "TRANSPORT"
    FREE = "FREE"

class BudgetAuditStatus(str, Enum):
    OK = "OK"
    LOW_BUFFER = "LOW_BUFFER"
    OVER_BUDGET = "OVER_BUDGET"

class OrchestratorPhase(str, Enum):
    VALIDATING = "VALIDATING"
    FLIGHT_HOTEL_PLANNING = "FLIGHT_HOTEL_PLANNING"
    ATTRACTIONS_PLANNING = "ATTRACTIONS_PLANNING"
    BUDGET_AUDITING = "BUDGET_AUDITING"
    REPLANNING = "REPLANNING"
    SYNTHESIZING = "SYNTHESIZING"
    DONE = "DONE"
    ERROR = "ERROR"
```

### 5.2 Input Model

```python
class UserPreferences(BaseModel):
    # Required fields
    origin_city: str = Field(..., min_length=2)
    destination_city: str = Field(..., min_length=2)
    departure_date: date
    return_date: date
    num_travelers: int = Field(..., ge=1, le=20)
    budget_ceiling_usd: float = Field(..., gt=0.0)
    traveler_profile: TravelerProfile
    budget_style: BudgetStyle

    # Optional fields
    num_children: int = Field(default=0, ge=0)
    children_ages: list[int] = Field(default_factory=list)
    interests: list[str] = Field(default_factory=list)
    dietary_restrictions: list[str] = Field(default_factory=list)
    mobility_constraints: list[str] = Field(default_factory=list)
    accommodation_preference: Optional[AccommodationPreference] = None
    flight_class: FlightClass = FlightClass.ECONOMY
    avoid_activities: list[str] = Field(default_factory=list)
    must_visit: list[str] = Field(default_factory=list)
    pace_preference: PacePreference = PacePreference.MODERATE
    currency_preference: str = Field(default="USD", max_length=3)

    # Computed on validation
    trip_duration_days: int = Field(default=0)

    @model_validator(mode="after")
    def validate_and_compute(self) -> "UserPreferences":
        today = date.today()
        if self.departure_date < today + timedelta(days=3):
            raise ValueError("departure_date must be at least 3 days from today")
        if self.return_date <= self.departure_date:
            raise ValueError("return_date must be after departure_date")
        if self.origin_city.upper() == self.destination_city.upper():
            raise ValueError("origin and destination cannot be the same")
        if self.num_children > 0 and not self.children_ages:
            self.children_ages = [6, 10]  # default assumption; flag in output
        self.trip_duration_days = (self.return_date - self.departure_date).days
        return self
```

### 5.3 Flight Models

```python
class Coordinates(BaseModel):
    lat: float = Field(..., ge=-90.0, le=90.0)
    lon: float = Field(..., ge=-180.0, le=180.0)

class FlightSegment(BaseModel):
    flight_number: str
    carrier: str
    carrier_code: str
    origin_airport: str        # IATA airport code
    destination_airport: str   # IATA airport code
    departure_datetime_local: datetime
    arrival_datetime_local: datetime
    duration_minutes: int
    aircraft_type: Optional[str] = None

class FlightOption(BaseModel):
    option_id: str = Field(default_factory=lambda: str(uuid4()))
    segments: list[FlightSegment]
    total_duration_minutes: int
    num_stops: int
    price_per_person_usd: float
    total_price_usd: float
    flight_class: FlightClass
    booking_url: Optional[str] = None
    source: str  # 'amadeus', 'serpapi', 'web_search'
    composite_score: float = 0.0  # Lower is better
    is_recommended: bool = False
```

### 5.4 Hotel Models

```python
class HotelOption(BaseModel):
    option_id: str = Field(default_factory=lambda: str(uuid4()))
    name: str
    address: str
    coordinates: Coordinates
    star_rating: float = Field(..., ge=0.0, le=5.0)
    nightly_rate_usd: float
    total_cost_usd: float
    check_in_date: date
    check_out_date: date
    num_nights: int
    accommodation_type: AccommodationPreference
    amenities: list[str] = Field(default_factory=list)
    distance_to_center_km: float
    booking_url: Optional[str] = None
    source: str
    is_recommended: bool = False
```

### 5.5 Activity Models

```python
class ActivityItem(BaseModel):
    activity_id: str = Field(default_factory=lambda: str(uuid4()))
    name: str
    category: ActivityCategory
    description: str
    address: str
    coordinates: Coordinates
    district: str  # Neighborhood for clustering
    duration_minutes: int
    cost_per_person_usd: float
    opening_hours: Optional[str] = None
    is_must_visit: bool = False
    is_weather_dependent: bool = False
    age_restrictions: Optional[str] = None
    accessibility: list[str] = Field(default_factory=list)
    booking_required: bool = False
    booking_url: Optional[str] = None
    source: str

class MealRecommendation(BaseModel):
    name: str
    cuisine: str
    meal_type: str  # BREAKFAST, LUNCH, DINNER, SNACK
    address: str
    coordinates: Coordinates
    cost_per_person_usd: float
    dietary_options: list[str] = Field(default_factory=list)
    booking_required: bool = False
```

### 5.6 Daily Plan Models

```python
class TimeSlot(str, Enum):
    MORNING = "MORNING"      # 08:00 - 12:00
    AFTERNOON = "AFTERNOON"  # 12:00 - 18:00
    EVENING = "EVENING"      # 18:00 - 23:00
    TRAVEL = "TRAVEL"        # Departure/arrival days

class ScheduledActivity(BaseModel):
    time_slot: TimeSlot
    start_time: time
    end_time: time
    activity: ActivityItem
    transit_from_previous_minutes: int = 0
    transit_mode: str = "WALKING"  # WALKING, METRO, TAXI, BUS
    transit_cost_usd: float = 0.0
    notes: Optional[str] = None

class DailyPlan(BaseModel):
    day_number: int
    date: date
    day_type: str  # TRAVEL_OUT, ARRIVAL, FULL_DAY, DEPARTURE, TRAVEL_BACK
    activities: list[ScheduledActivity]
    meals: list[MealRecommendation]
    daily_activity_cost_usd: float
    daily_meal_cost_usd: float
    daily_transport_cost_usd: float
    daily_total_cost_usd: float
    weather_note: Optional[str] = None
    special_notes: list[str] = Field(default_factory=list)
```

### 5.7 Budget Models

```python
class BudgetLineItem(BaseModel):
    category: str  # FLIGHTS_OUTBOUND, FLIGHTS_RETURN, ACCOMMODATION, ACTIVITIES, MEALS, LOCAL_TRANSPORT, MISC
    description: str
    amount_usd: float
    percentage_of_total: float = 0.0  # Computed post-aggregation

class BudgetAuditReport(BaseModel):
    budget_ceiling_usd: float
    contingency_buffer_usd: float
    usable_budget_usd: float
    line_items: list[BudgetLineItem]
    total_spent_usd: float
    remaining_budget_usd: float
    contingency_used_usd: float
    status: BudgetAuditStatus
    currency_preference: str = "USD"
    conversion_rate: Optional[float] = None
    generated_at: datetime = Field(default_factory=datetime.utcnow)

class BudgetViolationAlert(BaseModel):
    overage_usd: float
    top_cost_drivers: list[dict]  # [{category, cost_usd, recommendation}]
    replan_cycle: int
    suggested_reductions: list[str]
    status: str = "OVER_BUDGET"
```

### 5.8 Final Output Model

```python
class ConflictResolutionEntry(BaseModel):
    conflict_id: str
    conflict_type: str  # BUDGET, TEMPORAL, GEOGRAPHIC, PREFERENCE
    description: str
    resolution: str
    replan_cycle: Optional[int] = None
    status: str  # RESOLVED, UNRESOLVED, PARTIAL

class ExecutionTrace(BaseModel):
    total_duration_seconds: float
    orchestrator_cycles: int
    replan_cycles: int
    agents_invoked: list[str]
    tools_called: list[str]
    api_calls_made: int
    api_errors: int
    warnings: list[str]

class FinalTripPlan(BaseModel):
    plan_id: str = Field(default_factory=lambda: str(uuid4()))
    generated_at: datetime = Field(default_factory=datetime.utcnow)
    user_preferences: UserPreferences
    outbound_flight: FlightOption
    return_flight: FlightOption
    hotel: HotelOption
    daily_plans: list[DailyPlan]
    budget_audit: BudgetAuditReport
    unscheduled_must_visit: list[str] = Field(default_factory=list)
    conflict_resolution_log: list[ConflictResolutionEntry] = Field(default_factory=list)
    execution_trace: ExecutionTrace
    plan_quality_flags: list[str] = Field(default_factory=list)  # LOW_BUFFER, DEGRADED_MODE
    trip_highlights: list[str] = Field(default_factory=list)
    summary_markdown: str = ""
```

### 5.9 Inter-Agent Packet Models

```python
class AgentError(BaseModel):
    agent: str
    tool: str
    error_type: str
    message: str
    is_fatal: bool = False
    fallback_applied: bool = False

class FlightHotelTaskPacket(BaseModel):
    origin: str
    destination: str
    departure_date: date
    return_date: date
    num_travelers: int
    budget_style: BudgetStyle
    accommodation_preference: Optional[AccommodationPreference]
    flight_class: FlightClass
    usable_budget_usd: float  # Already has 10% contingency deducted
    max_hotel_nightly_rate_usd: Optional[float] = None  # Set during replanning

class FlightHotelResultPacket(BaseModel):
    outbound_flights: list[FlightOption]
    return_flights: list[FlightOption]
    hotels: list[HotelOption]
    recommended_outbound_flight: FlightOption
    recommended_return_flight: FlightOption
    recommended_hotel: HotelOption
    subtotal_cost_usd: float
    errors: list[AgentError] = Field(default_factory=list)

class AttractionsTaskPacket(BaseModel):
    destination: str
    trip_days: int
    departure_date: date
    return_date: date
    hotel_coordinates: Coordinates
    traveler_profile: TravelerProfile
    pace_preference: PacePreference
    interests: list[str]
    must_visit: list[str]
    avoid_activities: list[str]
    num_travelers: int
    children_ages: list[int]
    dietary_restrictions: list[str]
    arrival_time_local: Optional[time] = None
    departure_day_cutoff_time: Optional[time] = None

class AttractionsResultPacket(BaseModel):
    daily_plans: list[DailyPlan]
    weather_context: dict  # WeatherContext - full schema in Tools_and_APIs.md
    total_activities_cost_usd: float
    total_meals_cost_usd: float
    total_local_transport_cost_usd: float
    unscheduled_must_visit: list[str]
    errors: list[AgentError] = Field(default_factory=list)

class BudgetTaskPacket(BaseModel):
    budget_ceiling_usd: float
    contingency_pct: float = 0.10
    currency_preference: str = "USD"
    outbound_flight_cost_usd: float
    return_flight_cost_usd: float
    hotel_cost_usd: float
    activities_cost_usd: float
    meals_cost_usd: float
    local_transport_cost_usd: float
    misc_buffer_usd: float = 0.0
    replan_cycle: int = 0

class TripPlanState(BaseModel):
    session_id: str = Field(default_factory=lambda: str(uuid4()))
    phase: OrchestratorPhase = OrchestratorPhase.VALIDATING
    user_preferences: Optional[UserPreferences] = None
    flight_hotel_result: Optional[FlightHotelResultPacket] = None
    attractions_result: Optional[AttractionsResultPacket] = None
    budget_audit: Optional[BudgetAuditReport] = None
    budget_violation: Optional[BudgetViolationAlert] = None
    replan_cycles: int = 0
    max_replan_cycles: int = 3
    conflict_log: list[ConflictResolutionEntry] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)
    errors: list[AgentError] = Field(default_factory=list)
    started_at: datetime = Field(default_factory=datetime.utcnow)
```

---

## 6. State Management

The Orchestrator holds a single `TripPlanState` object in memory throughout the session. This state object is the single source of truth — all agents receive slices of this state as task packets and return their results to be merged back into it.

State transitions are strictly ordered:
1. `VALIDATING` -> validates `UserPreferences`; creates initial state
2. `FLIGHT_HOTEL_PLANNING` -> populates `flight_hotel_result`
3. `ATTRACTIONS_PLANNING` -> populates `attractions_result`
4. `BUDGET_AUDITING` -> populates `budget_audit` or `budget_violation`
5. `REPLANNING` -> increments `replan_cycles`; re-enters appropriate phase
6. `SYNTHESIZING` -> builds `FinalTripPlan` from all state components
7. `DONE` -> emits final output

---

## 7. Directory Structure

```
tripmaker/
├── docs/
│   ├── PRD.md
│   ├── Architecture.md
│   ├── Tools_and_APIs.md
│   ├── Tasks_and_Roadmap.md
│   └── Decision_Log.md
│
├── src/
│   └── tripmaker/
│       ├── __init__.py
│       ├── main.py                   # CLI entry point (Typer)
│       ├── models/
│       │   ├── __init__.py
│       │   ├── user_preferences.py   # UserPreferences + enums
│       │   ├── flights.py            # FlightSegment, FlightOption
│       │   ├── hotels.py             # HotelOption
│       │   ├── activities.py         # ActivityItem, MealRecommendation, DailyPlan
│       │   ├── budget.py             # BudgetLineItem, BudgetAuditReport, BudgetViolationAlert
│       │   ├── itinerary.py          # FinalTripPlan, ExecutionTrace
│       │   └── packets.py            # Inter-agent task/result packets, TripPlanState
│       ├── tools/
│       │   ├── __init__.py
│       │   ├── flight_tools.py       # search_flights()
│       │   ├── hotel_tools.py        # search_hotels()
│       │   ├── attraction_tools.py   # fetch_attractions(), plan_daily_routes()
│       │   ├── budget_tools.py       # calculate_budget_variance(), convert_currency()
│       │   ├── weather_tools.py      # get_weather_forecast()
│       │   └── search_tools.py       # Generic web search wrapper (Tavily/SerpAPI)
│       ├── agents/
│       │   ├── __init__.py
│       │   ├── orchestrator.py
│       │   ├── flights_hotels_agent.py
│       │   ├── attractions_routes_agent.py
│       │   └── budget_agent.py
│       ├── core/
│       │   ├── __init__.py
│       │   ├── state_manager.py      # TripPlanState transitions
│       │   ├── conflict_resolver.py  # Geographic + temporal conflict detection/resolution
│       │   ├── synthesizer.py        # FinalTripPlan assembly logic
│       │   └── validator.py          # Input validation logic
│       ├── formatters/
│       │   ├── __init__.py
│       │   ├── markdown_formatter.py
│       │   └── json_formatter.py
│       └── config/
│           ├── __init__.py
│           └── settings.py           # pydantic-settings Config class
│
├── tests/
│   ├── unit/
│   │   ├── test_tools/
│   │   ├── test_models/
│   │   └── test_core/
│   └── integration/
│       ├── test_agents/
│       └── test_e2e/
│
├── .env.example
├── pyproject.toml
├── uv.lock
└── README.md
```

---

## 8. Deployment Architecture

### 8.1 v1.0 — CLI Tool

```
User Terminal
    └── python -m tripmaker plan [args]
            └── Typer CLI (main.py)
                    └── Orchestrator (in-process, sync/async)
                            ├── Agno Agent: Flights & Hotels
                            ├── Agno Agent: Attractions & Routes
                            └── Agno Agent: Budget
                                    |
                        External APIs (HTTPS):
                            ├── OpenAI API (LLM inference)
                            ├── Amadeus / SerpAPI (Flights + Hotels)
                            ├── Tavily / SerpAPI (Attractions Web Search)
                            └── OpenWeatherMap (Weather Forecasts)
```

### 8.2 Environment Variables

```env
# LLM Configuration
OPENAI_API_KEY=sk-...
OPENAI_MODEL=gpt-4o
ANTHROPIC_API_KEY=sk-ant-...  # Fallback LLM

# Flight & Hotel APIs
AMADEUS_API_KEY=...
AMADEUS_API_SECRET=...
SERPAPI_KEY=...

# Web Search
TAVILY_API_KEY=...

# Weather
OPENWEATHERMAP_API_KEY=...

# System Configuration
LOG_LEVEL=INFO
MAX_REPLAN_CYCLES=3
DEFAULT_CONTINGENCY_PCT=0.10
REQUEST_TIMEOUT_SECONDS=30
MAX_RETRY_ATTEMPTS=3
```
