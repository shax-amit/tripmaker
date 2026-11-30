"""Activity and daily plan models (Architecture.md §5.5–5.6)."""

from datetime import date, time
from enum import Enum
from uuid import uuid4

from pydantic import BaseModel, Field, model_validator

from .flights import Coordinates
from .user_preferences import ActivityCategory


class ActivityItem(BaseModel):
    activity_id: str = Field(default_factory=lambda: str(uuid4()))
    name: str
    category: ActivityCategory
    description: str
    address: str
    coordinates: Coordinates
    district: str  # Neighborhood for clustering
    duration_minutes: int = Field(..., gt=0)
    cost_per_person_usd: float = Field(..., ge=0.0)
    opening_hours: str | None = None
    is_must_visit: bool = False
    is_weather_dependent: bool = False
    age_restrictions: str | None = None
    accessibility: list[str] = Field(default_factory=list)
    booking_required: bool = False
    booking_url: str | None = None
    source: str


class MealRecommendation(BaseModel):
    name: str
    cuisine: str
    meal_type: str  # BREAKFAST, LUNCH, DINNER, SNACK
    address: str
    coordinates: Coordinates
    cost_per_person_usd: float = Field(..., ge=0.0)
    dietary_options: list[str] = Field(default_factory=list)
    booking_required: bool = False


class TimeSlot(str, Enum):
    MORNING = "MORNING"  # 08:00 - 12:00
    AFTERNOON = "AFTERNOON"  # 12:00 - 18:00
    EVENING = "EVENING"  # 18:00 - 23:00
    TRAVEL = "TRAVEL"  # Departure/arrival days


class ScheduledActivity(BaseModel):
    time_slot: TimeSlot
    start_time: time
    end_time: time
    activity: ActivityItem
    transit_from_previous_minutes: int = Field(default=0, ge=0)
    transit_mode: str = "WALKING"  # WALKING, METRO, TAXI, BUS
    transit_cost_usd: float = Field(default=0.0, ge=0.0)
    notes: str | None = None

    @model_validator(mode="after")
    def check_time_order(self) -> "ScheduledActivity":
        if self.end_time <= self.start_time:
            raise ValueError("end_time must be after start_time")
        return self


class DailyPlan(BaseModel):
    day_number: int = Field(..., gt=0)
    date: date
    day_type: str  # TRAVEL_OUT, ARRIVAL, FULL_DAY, DEPARTURE, TRAVEL_BACK
    activities: list[ScheduledActivity]
    meals: list[MealRecommendation]
    daily_activity_cost_usd: float = Field(..., ge=0.0)
    daily_meal_cost_usd: float = Field(..., ge=0.0)
    daily_transport_cost_usd: float = Field(..., ge=0.0)
    daily_total_cost_usd: float = Field(..., ge=0.0)
    weather_note: str | None = None
    special_notes: list[str] = Field(default_factory=list)
