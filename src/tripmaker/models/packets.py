"""Packet models for inter‑agent communication."""

import uuid
from datetime import date
from typing import List, Optional

from pydantic import BaseModel, Field, validator

from .user_preferences import UserPreferences, OrchestratorPhase, ActivityCategory
from .itinerary import FinalTripPlan
from .flights import FlightOption, FlightSegment
from .hotels import HotelOption
from .activities import ActivityItem, DailyPlan
from .budget import BudgetAuditReport, BudgetViolationAlert, BudgetLineItem


class AgentError(BaseModel):
    agent_name: str
    error_message: str
    timestamp: Optional[date] = None


# Flight & Hotels packets
class FlightHotelTaskPacket(BaseModel):
    origin: str
    destination: str
    departure_date: date
    return_date: date
    num_travelers: int
    budget_style: str
    accommodation_preference: str


class FlightHotelResultPacket(BaseModel):
    flight_options: List[FlightOption]
    hotel_options: List[HotelOption]
    errors: List[AgentError] = []


# Attractions packets
class AttractionsTaskPacket(BaseModel):
    user_preferences: UserPreferences
    flight_hotel_packet: FlightHotelResultPacket
    # The geo‑anchor (hotel location) can be derived from selected hotel later


class AttractionsResultPacket(BaseModel):
    daily_plans: List[DailyPlan]
    errors: List[AgentError] = []


# Budget packets
class BudgetTaskPacket(BaseModel):
    user_preferences: UserPreferences
    flight_hotel_packet: FlightHotelResultPacket
    attractions_packet: AttractionsResultPacket


class TripPlanState(BaseModel):
    user_preferences: UserPreferences
    current_phase: OrchestratorPhase = OrchestratorPhase.PHASE_1
    flight_hotel_result: Optional[FlightHotelResultPacket] = None
    attractions_result: Optional[AttractionsResultPacket] = None
    budget_report: Optional[BudgetAuditReport] = None
    final_plan: Optional[FinalTripPlan] = None
    errors: List[AgentError] = []

    @validator("current_phase")
    def valid_phase(cls, v):
        if v not in OrchestratorPhase:
            raise ValueError("Invalid orchestrator phase")
        return v

    class Config:
        json_encoders = {uuid.UUID: lambda u: str(u)}
