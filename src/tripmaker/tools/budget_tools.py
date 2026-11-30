"""Budget calculation and currency conversion (Tools_and_APIs.md §4).

``calculate_budget_variance`` is the single source of arithmetic truth (ADR-003):
agents must call it and never add numbers themselves.
"""

from typing import Any

import httpx
import structlog

from ..config.settings import get_settings
from ..models.budget import BudgetAuditReport, BudgetLineItem, BudgetViolationAlert
from ..models.user_preferences import BudgetAuditStatus

logger = structlog.get_logger()

LOW_BUFFER_PCT = 0.05


def calculate_budget_variance(
    budget_ceiling_usd: float | None = None,
    contingency_pct: float | None = None,
    outbound_flight_cost_usd: float = 0.0,
    return_flight_cost_usd: float = 0.0,
    hotel_cost_usd: float = 0.0,
    activities_cost_usd: float = 0.0,
    meals_cost_usd: float = 0.0,
    local_transport_cost_usd: float = 0.0,
    misc_buffer_usd: float = 0.0,
    replan_cycle: int = 0,
) -> BudgetAuditReport | BudgetViolationAlert:
    """Audit all trip costs against the budget ceiling.

    * ``contingency_pct`` defaults to ``DEFAULT_CONTINGENCY_PCT`` from settings (10%).
    * Over the ceiling → ``BudgetViolationAlert`` with the top two cost drivers.
    * Within the ceiling but less than 5% left → ``BudgetAuditReport`` with status ``LOW_BUFFER``.
    * ``budget_ceiling_usd=None`` → unconstrained budget, status ``OK``.
    """
    if contingency_pct is None:
        contingency_pct = get_settings().default_contingency_pct
    if not 0.0 <= contingency_pct < 1.0:
        raise ValueError("contingency_pct must be in [0, 1)")
    if budget_ceiling_usd is not None and budget_ceiling_usd <= 0:
        raise ValueError("budget_ceiling_usd must be > 0")

    raw_items = [
        ("FLIGHTS_OUTBOUND", "Outbound flight (all travelers)", outbound_flight_cost_usd),
        ("FLIGHTS_RETURN", "Return flight (all travelers)", return_flight_cost_usd),
        ("ACCOMMODATION", "Hotel accommodation (full stay)", hotel_cost_usd),
        ("ACTIVITIES", "Attractions and entrance fees (all travelers)", activities_cost_usd),
        ("MEALS", "Meals and dining (all travelers, all days)", meals_cost_usd),
        ("LOCAL_TRANSPORT", "Local transport (metro, taxi, bus)", local_transport_cost_usd),
        ("MISC", "Miscellaneous (tips, souvenirs)", misc_buffer_usd),
    ]
    for category, _, amount in raw_items:
        if amount < 0:
            raise ValueError(f"{category} cost cannot be negative")

    total_spent = round(sum(amount for _, _, amount in raw_items), 2)
    line_items = [
        BudgetLineItem(
            category=cat,
            description=desc,
            amount_usd=round(amount, 2),
            percentage_of_total=round(amount / total_spent * 100, 1) if total_spent > 0 else 0.0,
        )
        for cat, desc, amount in raw_items
    ]

    if budget_ceiling_usd is None:
        return BudgetAuditReport(
            budget_ceiling_usd=0.0,
            contingency_buffer_usd=0.0,
            usable_budget_usd=0.0,
            line_items=line_items,
            total_spent_usd=total_spent,
            remaining_budget_usd=0.0,
            contingency_used_usd=0.0,
            status=BudgetAuditStatus.OK,
        )

    if total_spent > budget_ceiling_usd:
        overage = round(total_spent - budget_ceiling_usd, 2)
        top_2 = sorted(line_items, key=lambda i: i.amount_usd, reverse=True)[:2]
        return BudgetViolationAlert(
            overage_usd=overage,
            top_cost_drivers=[
                {
                    "category": item.category,
                    "cost_usd": item.amount_usd,
                    "percentage": item.percentage_of_total,
                    "recommendation": _reduction_recommendation(item.category, item.amount_usd, overage),
                }
                for item in top_2
            ],
            replan_cycle=replan_cycle,
            suggested_reductions=[
                f"Reduce {top_2[0].category} by at least ${overage:.2f} to fit budget",
                f"Switch {top_2[0].category} to a lower tier option",
            ],
        )

    contingency_buffer = round(budget_ceiling_usd * contingency_pct, 2)
    usable_budget = round(budget_ceiling_usd - contingency_buffer, 2)
    remaining = round(budget_ceiling_usd - total_spent, 2)
    status = (
        BudgetAuditStatus.LOW_BUFFER
        if remaining < round(budget_ceiling_usd * LOW_BUFFER_PCT, 2)
        else BudgetAuditStatus.OK
    )
    return BudgetAuditReport(
        budget_ceiling_usd=budget_ceiling_usd,
        contingency_buffer_usd=contingency_buffer,
        usable_budget_usd=usable_budget,
        line_items=line_items,
        total_spent_usd=total_spent,
        remaining_budget_usd=remaining,
        contingency_used_usd=max(0.0, round(total_spent - usable_budget, 2)),
        status=status,
    )


def _reduction_recommendation(category: str, current_cost: float, overage: float) -> str:
    """Specific, actionable reduction advice for one cost category (10% safety margin)."""
    target = max(0.0, round(current_cost - overage * 1.1, 2))
    recs = {
        "ACCOMMODATION": f"Target hotel at ${target:.0f} total (lower nightly rate or fewer stars)",
        "FLIGHTS_OUTBOUND": f"Consider 1-stop outbound under ${target:.0f} total",
        "FLIGHTS_RETURN": f"Adjust return flight; target under ${target:.0f} total",
        "ACTIVITIES": f"Remove 1-2 paid attractions; target activities under ${target:.0f}",
        "MEALS": f"Replace 1-2 restaurant dinners with local markets; target under ${target:.0f}",
    }
    return recs.get(category, f"Reduce {category} to under ${target:.0f}")


# Static approximation rates used only when ExchangeRate-API is unavailable.
FALLBACK_RATES: dict[str, float] = {
    "USD": 1.0,
    "EUR": 0.92,
    "GBP": 0.79,
    "JPY": 149.5,
    "AUD": 1.53,
    "CAD": 1.36,
    "ILS": 3.7,
}


async def convert_currency(amount_usd: float, target_currency: str) -> dict[str, Any]:
    """Convert USD to ``target_currency`` via ExchangeRate-API v6.

    Never raises. If the API is unavailable a static rate is used and ``is_estimated=True``;
    for an unknown currency the amount is returned unchanged with ``exchange_rate=None``.
    """
    code = target_currency.upper()
    if code == "USD":
        return {
            "amount_usd": amount_usd,
            "target_currency": code,
            "converted_amount": round(amount_usd, 2),
            "exchange_rate": 1.0,
            "rate_date": "",
            "is_estimated": False,
        }
    try:
        settings = get_settings()
        async with httpx.AsyncClient(timeout=settings.request_timeout_seconds) as client:
            response = await client.get(
                f"https://v6.exchangerate-api.com/v6/{settings.exchangerate_api_key.get_secret_value()}"
                f"/pair/USD/{code}/{amount_usd}"
            )
            response.raise_for_status()
            data = response.json()
        return {
            "amount_usd": amount_usd,
            "target_currency": code,
            "converted_amount": round(float(data["conversion_result"]), 2),
            "exchange_rate": float(data["conversion_rate"]),
            "rate_date": data.get("time_last_update_utc", ""),
            "is_estimated": False,
        }
    except Exception as e:
        logger.warning("convert_currency: using static fallback rate", error=str(e))
        rate = FALLBACK_RATES.get(code)
        return {
            "amount_usd": amount_usd,
            "target_currency": code if rate else "USD",
            "converted_amount": round(amount_usd * rate, 2) if rate else round(amount_usd, 2),
            "exchange_rate": rate,
            "rate_date": "STATIC_FALLBACK",
            "is_estimated": True,
        }
