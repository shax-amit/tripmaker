"""Tests for hotel tools with mocked HTTP (respx)."""

from datetime import date

import httpx
import respx

from tripmaker.models import BudgetStyle
from tripmaker.tools.hotel_tools import search_hotels

BASE = "https://test.api.amadeus.com"
CI, CO = date(2027, 3, 16), date(2027, 3, 22)  # 6 nights


def hotel(name: str, rating: int, total: float, distance: float = 1.0) -> dict:
    return {
        "hotel": {
            "name": name,
            "rating": str(rating),
            "latitude": 41.39,
            "longitude": 2.17,
            "address": {"lines": ["Carrer 1"]},
            "distance": {"value": distance},
        },
        "offers": [{"price": {"total": str(total)}}],
    }


def mock_amadeus(payload: dict | None = None, status: int = 200) -> respx.Route:
    respx.post(f"{BASE}/v1/security/oauth2/token").mock(return_value=httpx.Response(200, json={"access_token": "t"}))
    return respx.get(f"{BASE}/v3/shopping/hotel-offers").mock(return_value=httpx.Response(status, json=payload or {}))


@respx.mock
async def test_filters_by_stars_rate_and_distance_and_ranks():
    route = mock_amadeus(
        {
            "data": [
                hotel("Three A", 3, 900),
                hotel("Three B", 3, 720),
                hotel("Five", 5, 3000),  # wrong star rating for MID_RANGE
                hotel("Far", 3, 600, distance=9),  # too far from centre
                hotel("Pricey", 3, 1500),  # over max nightly rate
                {"hotel": {"name": "No offer"}, "offers": []},
            ]
        }
    )
    result = await search_hotels("BCN", CI, CO, 2, BudgetStyle.MID_RANGE, max_nightly_rate_usd=200)
    assert [h.name for h in result] == ["Three B", "Three A"]
    assert result[0].is_recommended and not result[1].is_recommended
    assert result[0].nightly_rate_usd == 120.0 and result[0].num_nights == 6
    assert route.calls.last.request.url.params["ratings"] == "3"


@respx.mock
async def test_provider_error_returns_empty_list():
    mock_amadeus(status=503)
    assert await search_hotels("BCN", CI, CO, 2) == []


async def test_invalid_dates_return_empty_list():
    assert await search_hotels("BCN", CO, CI, 2) == []


async def test_no_provider_configured(no_amadeus):
    assert await search_hotels("BCN", CI, CO, 2) == []
