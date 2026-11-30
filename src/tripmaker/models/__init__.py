"""TripMaker data models package.

```python
from tripmaker.models import UserPreferences, FlightOption, HotelOption, ...
```
"""

from .activities import (
    ActivityItem,
    DailyPlan,
    MealRecommendation,
    ScheduledActivity,
    TimeSlot,
)
from .budget import BudgetAuditReport, BudgetLineItem, BudgetViolationAlert
from .flights import Coordinates, FlightOption, FlightSegment
from .hotels import HotelOption
from .itinerary import ConflictResolutionEntry, ExecutionTrace, FinalTripPlan
from .packets import (
    AgentError,
    AttractionsResultPacket,
    AttractionsTaskPacket,
    BudgetTaskPacket,
    FlightHotelResultPacket,
    FlightHotelTaskPacket,
    TripPlanState,
)
from .user_preferences import (
    AccommodationPreference,
    ActivityCategory,
    BudgetAuditStatus,
    BudgetStyle,
    FlightClass,
    OrchestratorPhase,
    PacePreference,
    TravelerProfile,
    UserPreferences,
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
