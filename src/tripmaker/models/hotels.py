"""Hotel related data models."""

import uuid
from pydantic import BaseModel, Field, confloat, validator
from typing import Optional


class HotelOption(BaseModel):
    option_id: uuid.UUID = Field(default_factory=uuid.uuid4)
    name: str
    latitude: float
    longitude: float
    nightly_rate_usd: confloat(gt=0)
    total_cost_usd: confloat(gt=0)
    is_recommended: bool = False

    @validator("latitude")
    def lat_range(cls, v):
        if not -90 <= v <= 90:
            raise ValueError("latitude must be between -90 and 90")
        return v

    @validator("longitude")
    def lon_range(cls, v):
        if not -180 <= v <= 180:
            raise ValueError("longitude must be between -180 and 180")
        return v

    class Config:
        json_encoders = {uuid.UUID: lambda u: str(u)}
