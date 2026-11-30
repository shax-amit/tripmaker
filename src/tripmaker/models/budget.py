"""Budget models (Architecture.md §5.7)."""

from datetime import UTC, datetime

from pydantic import BaseModel, Field

from .user_preferences import BudgetAuditStatus


def _utcnow() -> datetime:
    return datetime.now(UTC)


class BudgetLineItem(BaseModel):
    # FLIGHTS_OUTBOUND, FLIGHTS_RETURN, ACCOMMODATION, ACTIVITIES, MEALS, LOCAL_TRANSPORT, MISC
    category: str
    description: str
    amount_usd: float = Field(..., ge=0.0)
    percentage_of_total: float = 0.0  # Computed post-aggregation


class BudgetAuditReport(BaseModel):
    budget_ceiling_usd: float
    contingency_buffer_usd: float
    usable_budget_usd: float
    line_items: list[BudgetLineItem]
    total_spent_usd: float
    remaining_budget_usd: float
    contingency_used_usd: float
    status: BudgetAuditStatus
    currency_preference: str = "USD"
    conversion_rate: float | None = None
    generated_at: datetime = Field(default_factory=_utcnow)


class BudgetViolationAlert(BaseModel):
    overage_usd: float = Field(..., gt=0.0)
    top_cost_drivers: list[dict]  # [{category, cost_usd, percentage, recommendation}]
    replan_cycle: int = Field(..., ge=0)
    suggested_reductions: list[str]
    status: BudgetAuditStatus = BudgetAuditStatus.OVER_BUDGET
