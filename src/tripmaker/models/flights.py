"""Flight related data models."""

import uuid
from typing import List
from pydantic import BaseModel, Field, conint, confloat, validator


class Coordinates(BaseModel):
    latitude: confloat(ge=-90, le=90)
    longitude: confloat(ge=-180, le=180)

    @validator("latitude", "longitude")
    def round_coords(cls, v):
        return round(v, 6)


class FlightSegment(BaseModel):
    flight_number: str
    airline: str
    departure_airport: str
    arrival_airport: str
    departure_time: str  # ISO 8601 datetime string
    arrival_time: str    # ISO 8601 datetime string
    duration_minutes: int


class FlightOption(BaseModel):
    option_id: uuid.UUID = Field(default_factory=uuid.uuid4)
    segments: List[FlightSegment]
    total_price_usd: confloat(gt=0)
    total_duration_minutes: int
    composite_score: float = 0.0
    is_recommended: bool = False

    class Config:
        json_encoders = {uuid.UUID: lambda u: str(u)}
