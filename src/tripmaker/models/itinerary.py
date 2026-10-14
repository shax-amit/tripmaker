"""Itinerary related data models for final output and execution trace."""

import uuid
from datetime import date
from typing import List, Optional

from pydantic import BaseModel, Field, confloat, validator

from .activities import DailyPlan
from .budget import BudgetAuditReport, BudgetViolationAlert
from .flights import FlightOption
from .hotels import HotelOption
from .user_preferences import UserPreferences, OrchestratorPhase


class ConflictResolutionEntry(BaseModel):
    issue: str
    resolution_action: str
    resolved_by: str  # agent name
    timestamp: Optional[date] = None


class ExecutionTrace(BaseModel):
    phases: List[OrchestratorPhase]
    started_at: Optional[date] = None
    completed_at: Optional[date] = None
    conflict_log: List[ConflictResolutionEntry] = []

    @validator("phases")
    def unique_phases(cls, v):
        if len(set(v)) != len(v):
            raise ValueError("Duplicate phases in execution trace")
        return v


class FinalTripPlan(BaseModel):
    user_preferences: UserPreferences
    flight_option: FlightOption
    hotel_option: HotelOption
    daily_plans: List[DailyPlan]
    budget_report: BudgetAuditReport
    execution_trace: ExecutionTrace
    status: str = Field(default="completed")
    generated_at: Optional[date] = None

    @validator("status")
    def check_status(cls, v):
        if v not in {"completed", "degraded", "failed"}:
            raise ValueError("Invalid final plan status")
        return v

    class Config:
        json_encoders = {uuid.UUID: lambda u: str(u)}
