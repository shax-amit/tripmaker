"""Budget related data models."""

import uuid
from pydantic import BaseModel, Field, confloat, validator
from typing import List, Optional


class BudgetLineItem(BaseModel):
    item_name: str
    cost_usd: confloat(ge=0)
    category: Optional[str] = None


class BudgetAuditReport(BaseModel):
    status: str = Field(..., description="OK or VIOLATION")
    total_cost_usd: confloat(ge=0)
    variance_usd: confloat(ge=0) = 0.0
    budget_ceiling_usd: Optional[confloat(ge=0)] = None
    line_items: List[BudgetLineItem] = []

    @validator("status")
    def check_status(cls, v):
        if v not in {"ok", "violation"}:
            raise ValueError("status must be 'ok' or 'violation'")
        return v


class BudgetViolationAlert(BaseModel):
    message: str
    overage_usd: confloat(gt=0)
    affected_items: List[BudgetLineItem] = []

    class Config:
        json_encoders = {uuid.UUID: lambda u: str(u)}
