"""Flight data models (Architecture.md §5.3)."""

from datetime import datetime
from uuid import uuid4

from pydantic import BaseModel, Field

from .user_preferences import FlightClass


class Coordinates(BaseModel):
    lat: float = Field(..., ge=-90.0, le=90.0)
    lon: float = Field(..., ge=-180.0, le=180.0)


class FlightSegment(BaseModel):
    flight_number: str
    carrier: str
    carrier_code: str
    origin_airport: str  # IATA airport code
    destination_airport: str  # IATA airport code
    departure_datetime_local: datetime
    arrival_datetime_local: datetime
    duration_minutes: int = Field(..., ge=0)
    aircraft_type: str | None = None


class FlightOption(BaseModel):
    option_id: str = Field(default_factory=lambda: str(uuid4()))
    segments: list[FlightSegment]
    total_duration_minutes: int = Field(..., ge=0)
    num_stops: int = Field(..., ge=0)
    price_per_person_usd: float = Field(..., ge=0.0)
    total_price_usd: float = Field(..., ge=0.0)
    flight_class: FlightClass
    booking_url: str | None = None
    source: str  # 'amadeus', 'serpapi', 'web_search'
    composite_score: float = 0.0  # Lower is better
    is_recommended: bool = False
