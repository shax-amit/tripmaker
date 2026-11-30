"""Construction and constraint tests for the remaining models (Architecture.md §5)."""

import datetime as dt

import pytest
from pydantic import ValidationError

from tripmaker.models import (
    ActivityItem,
    BudgetAuditStatus,
    BudgetViolationAlert,
    Coordinates,
    DailyPlan,
    ExecutionTrace,
    FlightOption,
    OrchestratorPhase,
    ScheduledActivity,
    TripPlanState,
)


def activity(**kw) -> ActivityItem:
    data = dict(
        name="Louvre",
        category="MUSEUM",
        description="Art museum",
        address="Rue de Rivoli",
        coordinates=Coordinates(lat=48.86, lon=2.34),
        district="1er",
        duration_minutes=180,
        cost_per_person_usd=24,
        source="tavily",
    )
    data.update(kw)
    return ActivityItem(**data)


def test_coordinates_range():
    Coordinates(lat=90, lon=-180)
    with pytest.raises(ValidationError):
        Coordinates(lat=91, lon=0)


def test_scheduled_activity_time_order():
    ScheduledActivity(time_slot="MORNING", start_time=dt.time(9), end_time=dt.time(12), activity=activity())
    with pytest.raises(ValidationError, match="end_time must be after start_time"):
        ScheduledActivity(time_slot="MORNING", start_time=dt.time(12), end_time=dt.time(9), activity=activity())


def test_daily_plan_and_ids():
    a, b = activity(), activity()
    assert a.activity_id != b.activity_id
    plan = DailyPlan(
        day_number=1,
        date=dt.date(2027, 3, 15),
        day_type="FULL_DAY",
        activities=[],
        meals=[],
        daily_activity_cost_usd=0,
        daily_meal_cost_usd=0,
        daily_transport_cost_usd=0,
        daily_total_cost_usd=0,
    )
    assert plan.date == dt.date(2027, 3, 15)


def test_flight_option_rejects_negative_price():
    with pytest.raises(ValidationError):
        FlightOption(
            segments=[],
            total_duration_minutes=60,
            num_stops=0,
            price_per_person_usd=-1,
            total_price_usd=1,
            flight_class="ECONOMY",
            source="test",
        )


def test_violation_alert_defaults():
    alert = BudgetViolationAlert(overage_usd=10, top_cost_drivers=[], replan_cycle=1, suggested_reductions=[])
    assert alert.status == BudgetAuditStatus.OVER_BUDGET


def test_trip_plan_state_defaults_and_json_roundtrip():
    state = TripPlanState()
    assert state.phase == OrchestratorPhase.VALIDATING
    assert state.started_at.tzinfo is not None
    assert TripPlanState.model_validate_json(state.model_dump_json()) == state


def test_execution_trace_non_negative():
    with pytest.raises(ValidationError):
        ExecutionTrace(
            total_duration_seconds=-1,
            orchestrator_cycles=0,
            replan_cycles=0,
            agents_invoked=[],
            tools_called=[],
            api_calls_made=0,
            api_errors=0,
            warnings=[],
        )
