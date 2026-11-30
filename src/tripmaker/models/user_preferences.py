"""User preferences input model and core enumerations (Architecture.md §5.1–5.2)."""

from datetime import date, timedelta
from enum import Enum

from pydantic import BaseModel, Field, model_validator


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


# Default ages assumed when num_children > 0 but no ages were given (flagged in output).
DEFAULT_CHILDREN_AGES = [6, 10]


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
    accommodation_preference: AccommodationPreference | None = None
    flight_class: FlightClass = FlightClass.ECONOMY
    avoid_activities: list[str] = Field(default_factory=list)
    must_visit: list[str] = Field(default_factory=list)
    pace_preference: PacePreference = PacePreference.MODERATE
    currency_preference: str = Field(default="USD", min_length=3, max_length=3)

    # Computed on validation
    trip_duration_days: int = Field(default=0)

    @model_validator(mode="after")
    def validate_and_compute(self) -> "UserPreferences":
        today = date.today()
        if self.departure_date < today + timedelta(days=3):
            raise ValueError("departure_date must be at least 3 days from today")
        if self.return_date <= self.departure_date:
            raise ValueError("return_date must be after departure_date")
        if self.origin_city.strip().upper() == self.destination_city.strip().upper():
            raise ValueError("origin and destination cannot be the same")
        if self.num_children > 0 and not self.children_ages:
            self.children_ages = DEFAULT_CHILDREN_AGES[: self.num_children] + [DEFAULT_CHILDREN_AGES[-1]] * max(
                0, self.num_children - len(DEFAULT_CHILDREN_AGES)
            )
        self.currency_preference = self.currency_preference.upper()
        self.trip_duration_days = (self.return_date - self.departure_date).days
        return self
