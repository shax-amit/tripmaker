"""TripMaker data models package.

Exports all model submodules for convenient import:
```python
from tripmaker.models import UserPreferences, FlightOption, HotelOption, ...
```
"""

from .user_preferences import (
    TravelerProfile,
    BudgetStyle,
    AccommodationPreference,
    PacePreference,
    FlightClass,
    ActivityCategory,
    BudgetAuditStatus,
    OrchestratorPhase,
    UserPreferences,
)
from .flights import Coordinates, FlightSegment, FlightOption
from .hotels import HotelOption
from .activities import (
    TimeSlot,
    ActivityItem,
    MealRecommendation,
    ScheduledActivity,
    DailyPlan,
)
from .budget import BudgetLineItem, BudgetAuditReport, BudgetViolationAlert
from .itinerary import ConflictResolutionEntry, ExecutionTrace, FinalTripPlan
from .packets import (
    AgentError,
    FlightHotelTaskPacket,
    FlightHotelResultPacket,
    AttractionsTaskPacket,
    AttractionsResultPacket,
    BudgetTaskPacket,
    TripPlanState,
)

__all__ = [
    # enums & preferences
    "TravelerProfile",
    "BudgetStyle",
    "AccommodationPreference",
    "PacePreference",
    "FlightClass",
    "ActivityCategory",
    "BudgetAuditStatus",
    "OrchestratorPhase",
    "UserPreferences",
    # flight models
    "Coordinates",
    "FlightSegment",
    "FlightOption",
    # hotel models
    "HotelOption",
    # activity models
    "TimeSlot",
    "ActivityItem",
    "MealRecommendation",
    "ScheduledActivity",
    "DailyPlan",
    # budget models
    "BudgetLineItem",
    "BudgetAuditReport",
    "BudgetViolationAlert",
    # itinerary models
    "ConflictResolutionEntry",
    "ExecutionTrace",
    "FinalTripPlan",
    # packet models
    "AgentError",
    "FlightHotelTaskPacket",
    "FlightHotelResultPacket",
    "AttractionsTaskPacket",
    "AttractionsResultPacket",
    "BudgetTaskPacket",
    "TripPlanState",
]
