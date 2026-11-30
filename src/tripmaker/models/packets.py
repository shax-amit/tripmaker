"""Inter-agent packet models and orchestrator state (Architecture.md §5.9)."""

from datetime import UTC, date, datetime, time
from uuid import uuid4

from pydantic import BaseModel, Field

from .activities import DailyPlan
from .budget import BudgetAuditReport, BudgetViolationAlert
from .flights import Coordinates, FlightOption
from .hotels import HotelOption
from .itinerary import ConflictResolutionEntry
from .user_preferences import (
    AccommodationPreference,
    BudgetStyle,
    FlightClass,
    OrchestratorPhase,
    PacePreference,
    TravelerProfile,
    UserPreferences,
)


def _utcnow() -> datetime:
    return datetime.now(UTC)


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
    num_travelers: int = Field(..., ge=1)
    budget_style: BudgetStyle
    accommodation_preference: AccommodationPreference | None = None
    flight_class: FlightClass
    usable_budget_usd: float  # Already has contingency deducted
    max_hotel_nightly_rate_usd: float | None = None  # Set during replanning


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
    trip_days: int = Field(..., ge=1)
    departure_date: date
    return_date: date
    hotel_coordinates: Coordinates
    traveler_profile: TravelerProfile
    pace_preference: PacePreference
    interests: list[str]
    must_visit: list[str]
    avoid_activities: list[str]
    num_travelers: int = Field(..., ge=1)
    children_ages: list[int]
    dietary_restrictions: list[str]
    arrival_time_local: time | None = None
    departure_day_cutoff_time: time | None = None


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
    contingency_pct: float = Field(default=0.10, ge=0.0, lt=1.0)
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
    user_preferences: UserPreferences | None = None
    flight_hotel_result: FlightHotelResultPacket | None = None
    attractions_result: AttractionsResultPacket | None = None
    budget_audit: BudgetAuditReport | None = None
    budget_violation: BudgetViolationAlert | None = None
    replan_cycles: int = 0
    max_replan_cycles: int = 3
    conflict_log: list[ConflictResolutionEntry] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)
    errors: list[AgentError] = Field(default_factory=list)
    started_at: datetime = Field(default_factory=_utcnow)
