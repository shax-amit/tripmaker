"""Tests for the UserPreferences model and its validation logic."""

import datetime
import pytest
from pydantic import ValidationError

from tripmaker.models import UserPreferences, TravelerProfile, BudgetStyle, AccommodationPreference, PacePreference, FlightClass, ActivityCategory


def today():
    return datetime.date.today()


def test_valid_user_preferences():
    prefs = UserPreferences(
        origin_city="New York",
        destination_city="Paris",
        departure_date=today() + datetime.timedelta(days=5),
        return_date=today() + datetime.timedelta(days=10),
        num_travelers=2,
        num_children=2,
        children_ages=[],
        traveler_profile=TravelerProfile.COUPLE,
        budget_style=BudgetStyle.MODERATE,
        accommodation_preference=AccommodationPreference.HOTEL,
        pace_preference=PacePreference.MODERATE,
        flight_class=FlightClass.BUSINESS,
        activity_category=ActivityCategory.CULTURAL,
    )
    # computed fields
    assert prefs.trip_duration_days == 5
    # default children ages injected
    assert prefs.children_ages == [6, 10]


def test_departure_date_too_soon():
    with pytest.raises(ValidationError) as exc:
        UserPreferences(
            origin_city="NYC",
            destination_city="LON",
            departure_date=today() + datetime.timedelta(days=1),  # < 3 days
            return_date=today() + datetime.timedelta(days=10),
            num_travelers=1,
        )
    assert "Departure date must be at least 3 days from today" in str(exc.value)


def test_return_date_not_after_departure():
    dep = today() + datetime.timedelta(days=5)
    with pytest.raises(ValidationError) as exc:
        UserPreferences(
            origin_city="NYC",
            destination_city="LON",
            departure_date=dep,
            return_date=dep,  # same day
            num_travelers=1,
        )
    assert "Return date must be after departure date" in str(exc.value)


def test_origin_equals_destination():
    dep = today() + datetime.timedelta(days=5)
    ret = today() + datetime.timedelta(days=9)
    with pytest.raises(ValidationError) as exc:
        UserPreferences(
            origin_city="Berlin",
            destination_city="berlin",  # case-insensitive match
            departure_date=dep,
            return_date=ret,
            num_travelers=1,
        )
    assert "Origin and destination cities must differ" in str(exc.value)


def test_trip_duration_computed():
    dep = today() + datetime.timedelta(days=3)
    ret = today() + datetime.timedelta(days=8)
    prefs = UserPreferences(
        origin_city="A",
        destination_city="B",
        departure_date=dep,
        return_date=ret,
        num_travelers=1,
    )
    assert prefs.trip_duration_days == 5
