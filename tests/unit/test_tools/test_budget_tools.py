"""Tests for budget tools (PRD FR-005). Exact arithmetic, no LLM."""

import httpx
import pytest
import respx

from tripmaker.models import BudgetAuditReport, BudgetAuditStatus, BudgetViolationAlert
from tripmaker.tools.budget_tools import _reduction_recommendation, calculate_budget_variance, convert_currency

PRD_EXAMPLE = dict(  # numbers from PRD §6.3
    outbound_flight_cost_usd=840,
    return_flight_cost_usd=770,
    hotel_cost_usd=1170,
    activities_cost_usd=230,
    meals_cost_usd=280,
    local_transport_cost_usd=120,
    misc_buffer_usd=57,
)


def test_prd_example_is_low_buffer():
    r = calculate_budget_variance(budget_ceiling_usd=3500, **PRD_EXAMPLE)
    assert isinstance(r, BudgetAuditReport)
    assert r.total_spent_usd == 3467
    assert r.contingency_buffer_usd == 350  # default 10% from settings
    assert r.usable_budget_usd == 3150
    assert r.remaining_budget_usd == 33
    assert r.contingency_used_usd == 317
    assert r.status == BudgetAuditStatus.LOW_BUFFER


def test_ok_when_comfortably_within_budget():
    r = calculate_budget_variance(budget_ceiling_usd=5000, **PRD_EXAMPLE)
    assert r.status == BudgetAuditStatus.OK
    assert r.contingency_used_usd == 0
    assert round(sum(i.percentage_of_total for i in r.line_items)) == 100


def test_violation_lists_top_two_drivers():
    r = calculate_budget_variance(budget_ceiling_usd=3000, replan_cycle=1, **PRD_EXAMPLE)
    assert isinstance(r, BudgetViolationAlert)
    assert r.overage_usd == 467
    assert r.replan_cycle == 1
    assert [d["category"] for d in r.top_cost_drivers] == ["ACCOMMODATION", "FLIGHTS_OUTBOUND"]
    assert "ACCOMMODATION" in r.suggested_reductions[0]


def test_unconstrained_budget():
    r = calculate_budget_variance(budget_ceiling_usd=None, hotel_cost_usd=500)
    assert r.status == BudgetAuditStatus.OK
    assert r.total_spent_usd == 500


def test_contingency_comes_from_settings(monkeypatch):
    from tripmaker.config.settings import get_settings

    monkeypatch.setenv("DEFAULT_CONTINGENCY_PCT", "0.2")
    get_settings.cache_clear()
    r = calculate_budget_variance(budget_ceiling_usd=1000, hotel_cost_usd=100)
    assert r.contingency_buffer_usd == 200
    assert (
        calculate_budget_variance(budget_ceiling_usd=1000, contingency_pct=0, hotel_cost_usd=100).contingency_buffer_usd
        == 0
    )


def test_zero_costs_do_not_divide_by_zero():
    r = calculate_budget_variance(budget_ceiling_usd=100)
    assert all(i.percentage_of_total == 0 for i in r.line_items)


@pytest.mark.parametrize(
    "kwargs",
    [
        {"budget_ceiling_usd": 0},
        {"budget_ceiling_usd": 100, "contingency_pct": 1.0},
        {"budget_ceiling_usd": 100, "hotel_cost_usd": -5},
    ],
)
def test_invalid_input_raises(kwargs):
    with pytest.raises(ValueError):
        calculate_budget_variance(**kwargs)


def test_reduction_recommendation():
    assert "$1000" in _reduction_recommendation("ACCOMMODATION", 1110, 100)
    assert _reduction_recommendation("UNKNOWN", 10, 100).startswith("Reduce UNKNOWN to under $0")


@respx.mock
async def test_convert_currency_success():
    respx.get(url__startswith="https://v6.exchangerate-api.com/v6/test-fx/pair/USD/EUR/").mock(
        return_value=httpx.Response(
            200, json={"conversion_result": 91.5, "conversion_rate": 0.915, "time_last_update_utc": "x"}
        )
    )
    r = await convert_currency(100, "eur")
    assert r == {
        "amount_usd": 100,
        "target_currency": "EUR",
        "converted_amount": 91.5,
        "exchange_rate": 0.915,
        "rate_date": "x",
        "is_estimated": False,
    }


@respx.mock
async def test_convert_currency_fallback_is_marked_estimated():
    respx.get(url__startswith="https://v6.exchangerate-api.com").mock(side_effect=httpx.ConnectError("down"))
    r = await convert_currency(100, "EUR")
    assert r["is_estimated"] is True and r["converted_amount"] == 92.0


@respx.mock
async def test_convert_currency_unknown_currency_keeps_usd():
    respx.get(url__startswith="https://v6.exchangerate-api.com").mock(return_value=httpx.Response(404))
    r = await convert_currency(100, "XYZ")
    assert r["target_currency"] == "USD" and r["converted_amount"] == 100 and r["exchange_rate"] is None


async def test_convert_to_usd_is_identity():
    assert (await convert_currency(42, "usd"))["converted_amount"] == 42
