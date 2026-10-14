"""User preferences data model and related enumerations."""

import datetime
from enum import Enum
from typing import List, Optional

from pydantic import BaseModel, Field, model_validator, ValidationError


class TravelerProfile(str, Enum):
    SOLO = "solo"
    FAMILY = "family"
    COUPLE = "couple"
    BUSINESS = "business"


class BudgetStyle(str, Enum):
    ECONOMY = "economy"
    MODERATE = "moderate"
    LUXURY = "luxury"


class AccommodationPreference(str, Enum):
    HOTEL = "hotel"
    HOSTEL = "hostel"
    AIRBNB = "airbnb"
    ANY = "any"


class PacePreference(str, Enum):
    RELAXED = "relaxed"
    MODERATE = "moderate"
    ADVENTUROUS = "adventurous"


class FlightClass(str, Enum):
    ECONOMY = "economy"
    PREMIUM_ECONOMY = "premium_economy"
    BUSINESS = "business"
    FIRST = "first"


class ActivityCategory(str, Enum):
    CULTURAL = "cultural"
    OUTDOOR = "outdoor"
    FOOD = "food"
    NIGHTLIFE = "nightlife"
    RELAXATION = "relaxation"


class BudgetAuditStatus(str, Enum):
    OK = "ok"
    VIOLATION = "violation"


class OrchestratorPhase(str, Enum):
    PHASE_1 = "phase_1"
    PHASE_2 = "phase_2"
    PHASE_3 = "phase_3"
    PHASE_4 = "phase_4"
    FINAL = "final"


class UserPreferences(BaseModel):
    origin_city: str
    destination_city: str
    departure_date: datetime.date
    return_date: datetime.date
    num_travelers: int = Field(..., gt=0)
    num_children: int = 0
    children_ages: List[int] = []
    traveler_profile: TravelerProfile = TravelerProfile.SOLO
    budget_style: BudgetStyle = BudgetStyle.ECONOMY
    accommodation_preference: AccommodationPreference = AccommodationPreference.ANY
    pace_preference: PacePreference = PacePreference.RELAXED
    flight_class: FlightClass = FlightClass.ECONOMY
    activity_category: ActivityCategory = ActivityCategory.CULTURAL
    # Computed field (read‑only)
    trip_duration_days: Optional[int] = None

    @model_validator(mode="after")
    def validate_and_compute(cls, values: "UserPreferences") -> "UserPreferences":
        today = datetime.date.today()
        # departure at least 3 days from today
        if (values.departure_date - today).days < 3:
            raise ValidationError([
                {
                    "loc": ("departure_date",),
                    "msg": "Departure date must be at least 3 days from today",
                    "type": "value_error",
                }
            ], cls)
        # return after departure
        if values.return_date <= values.departure_date:
            raise ValidationError([
                {
                    "loc": ("return_date",),
                    "msg": "Return date must be after departure date",
                    "type": "value_error",
                }
            ], cls)
        # origin != destination
        if values.origin_city.strip().lower() == values.destination_city.strip().lower():
            raise ValidationError([
                {
                    "loc": ("destination_city",),
                    "msg": "Origin and destination cities must differ",
                    "type": "value_error",
                }
            ], cls)
        # compute duration
        values.trip_duration_days = (values.return_date - values.departure_date).days
        # default children ages if needed
        if values.num_children > 0 and not values.children_ages:
            default = [6, 10]
            values.children_ages = default[: values.num_children]
        return values
