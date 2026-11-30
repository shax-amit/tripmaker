"""Hotel data models (Architecture.md §5.4)."""

from datetime import date
from uuid import uuid4

from pydantic import BaseModel, Field

from .flights import Coordinates
from .user_preferences import AccommodationPreference

__all__ = ["HotelOption", "AccommodationPreference"]


class HotelOption(BaseModel):
    option_id: str = Field(default_factory=lambda: str(uuid4()))
    name: str
    address: str
    coordinates: Coordinates
    star_rating: float = Field(..., ge=0.0, le=5.0)
    nightly_rate_usd: float = Field(..., ge=0.0)
    total_cost_usd: float = Field(..., ge=0.0)
    check_in_date: date
    check_out_date: date
    num_nights: int = Field(..., ge=1)
    accommodation_type: AccommodationPreference
    amenities: list[str] = Field(default_factory=list)
    distance_to_center_km: float = Field(..., ge=0.0)
    booking_url: str | None = None
    source: str
    is_recommended: bool = False
