"""Activity related data models."""

import uuid
from enum import Enum
from typing import List, Optional
from datetime import time, date

from pydantic import BaseModel, Field, confloat, validator
from .user_preferences import ActivityCategory


class TimeSlot(str, Enum):
    MORNING = "morning"
    AFTERNOON = "afternoon"
    EVENING = "evening"
    TRAVEL = "travel"


class ActivityItem(BaseModel):
    activity_id: uuid.UUID = Field(default_factory=uuid.uuid4)
    name: str
    district: str
    category: ActivityCategory
    duration_minutes: int = Field(..., gt=0)
    cost_per_person_usd: confloat(ge=0) = 0.0

    class Config:
        json_encoders = {uuid.UUID: lambda u: str(u)}


class MealRecommendation(BaseModel):
    name: str
    cuisine: Optional[str] = None
    cost_per_person_usd: confloat(ge=0) = 0.0


class ScheduledActivity(BaseModel):
    activity: ActivityItem
    timeslot: TimeSlot
    start_time: time
    end_time: time

    @validator("end_time")
    def check_time_order(cls, v, values):
        if "start_time" in values and v <= values["start_time"]:
            raise ValueError("end_time must be after start_time")
        return v


class DailyPlan(BaseModel):
    day_number: int = Field(..., gt=0)
    date: date
    day_type: Optional[str] = None  # e.g., "travel", "rest", "activity"
    activities: List[ScheduledActivity] = []
    meals: List[MealRecommendation] = []
    daily_cost_usd: confloat(ge=0) = 0.0
