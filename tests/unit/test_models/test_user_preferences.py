"""Tests for the UserPreferences model and its validation logic (PRD FR-001)."""

import datetime

import pytest
from pydantic import ValidationError

from tripmaker.models import (
    AccommodationPreference,
    BudgetStyle,
    FlightClass,
    PacePreference,
    TravelerProfile,
    UserPreferences,
)


def today() -> datetime.date:
    return datetime.date.today()


def make(**overrides) -> UserPreferences:
    data = dict(
        origin_city="New York",
        destination_city="Paris",
        departure_date=today() + datetime.timedelta(days=5),
        return_date=today() + datetime.timedelta(days=10),
        num_travelers=2,
        budget_ceiling_usd=3500,
        traveler_profile=TravelerProfile.COUPLE,
        budget_style=BudgetStyle.MID_RANGE,
    )
    data.update(overrides)
    return UserPreferences(**data)


def test_valid_user_preferences():
    prefs = make(
        num_children=2,
        accommodation_preference=AccommodationPreference.HOTEL,
        pace_preference=PacePreference.MODERATE,
        flight_class=FlightClass.BUSINESS,
        currency_preference="eur",
    )
    assert prefs.trip_duration_days == 5
    assert prefs.children_ages == [6, 10]  # default assumption injected
    assert prefs.currency_preference == "EUR"


def test_children_ages_default_for_more_than_two_children():
    assert make(num_children=3).children_ages == [6, 10, 10]


def test_given_children_ages_are_kept():
    assert make(num_children=1, children_ages=[4]).children_ages == [4]


def test_departure_date_too_soon():
    with pytest.raises(ValidationError, match="at least 3 days"):
        make(departure_date=today() + datetime.timedelta(days=1))


def test_departure_exactly_three_days_is_allowed():
    assert make(departure_date=today() + datetime.timedelta(days=3)).trip_duration_days == 7


def test_return_date_not_after_departure():
    dep = today() + datetime.timedelta(days=5)
    with pytest.raises(ValidationError, match="return_date must be after departure_date"):
        make(departure_date=dep, return_date=dep)


def test_origin_equals_destination_case_insensitive():
    with pytest.raises(ValidationError, match="cannot be the same"):
        make(origin_city="Berlin", destination_city=" berlin ")


@pytest.mark.parametrize(
    "field,value",
    [("budget_ceiling_usd", 0), ("num_travelers", 0), ("num_travelers", 21), ("origin_city", "X")],
)
def test_field_constraints(field, value):
    with pytest.raises(ValidationError):
        make(**{field: value})


def test_required_fields():
    with pytest.raises(ValidationError) as exc:
        UserPreferences(origin_city="NYC", destination_city="LON")
    missing = {e["loc"][0] for e in exc.value.errors()}
    assert {
        "departure_date",
        "return_date",
        "num_travelers",
        "budget_ceiling_usd",
        "traveler_profile",
        "budget_style",
    } <= missing
