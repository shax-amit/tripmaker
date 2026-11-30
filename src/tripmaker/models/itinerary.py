"""Final output models (Architecture.md §5.8)."""

from datetime import UTC, datetime
from uuid import uuid4

from pydantic import BaseModel, Field

from .activities import DailyPlan
from .budget import BudgetAuditReport
from .flights import FlightOption
from .hotels import HotelOption
from .user_preferences import UserPreferences


def _utcnow() -> datetime:
    return datetime.now(UTC)


class ConflictResolutionEntry(BaseModel):
    conflict_id: str
    conflict_type: str  # BUDGET, TEMPORAL, GEOGRAPHIC, PREFERENCE
    description: str
    resolution: str
    replan_cycle: int | None = None
    status: str  # RESOLVED, UNRESOLVED, PARTIAL


class ExecutionTrace(BaseModel):
    total_duration_seconds: float = Field(..., ge=0.0)
    orchestrator_cycles: int = Field(..., ge=0)
    replan_cycles: int = Field(..., ge=0)
    agents_invoked: list[str]
    tools_called: list[str]
    api_calls_made: int = Field(..., ge=0)
    api_errors: int = Field(..., ge=0)
    warnings: list[str]


class FinalTripPlan(BaseModel):
    plan_id: str = Field(default_factory=lambda: str(uuid4()))
    generated_at: datetime = Field(default_factory=_utcnow)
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
