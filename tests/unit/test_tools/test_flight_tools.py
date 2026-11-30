"""Tests for flight tools with mocked HTTP (respx), per Tasks_and_Roadmap.md Milestone 2.2."""

from datetime import date

import httpx
import pytest
import respx

from tripmaker.models import FlightClass, FlightOption
from tripmaker.tools.flight_tools import (
    _parse_iso_duration,
    _rank_flight_options,
    get_amadeus_token,
    search_flights,
)

BASE = "https://test.api.amadeus.com"
TOKEN_URL = f"{BASE}/v1/security/oauth2/token"
OFFERS_URL = f"{BASE}/v2/shopping/flight-offers"
SERP_URL = "https://serpapi.com/search"
DEP, RET = date(2027, 3, 15), date(2027, 3, 22)


def offer(price: float, out_minutes: int, stops: int = 0) -> dict:
    """Build a round-trip Amadeus offer with `stops` extra segments on the outbound leg."""

    def seg(i: int, minutes: int) -> dict:
        return {
            "departure": {"iataCode": "JFK", "at": "2027-03-15T08:00:00"},
            "arrival": {"iataCode": "BCN", "at": "2027-03-15T20:00:00"},
            "carrierCode": "AA",
            "number": str(100 + i),
            "aircraft": {"code": "321"},
            "duration": f"PT{minutes // 60}H{minutes % 60}M",
        }

    outbound = [seg(i, out_minutes // (stops + 1)) for i in range(stops + 1)]
    return {
        "price": {"grandTotal": str(price)},
        "itineraries": [{"segments": outbound}, {"segments": [seg(9, 500)]}],
    }


def mock_token(router: respx.Router) -> respx.Route:
    return router.post(TOKEN_URL).mock(
        return_value=httpx.Response(200, json={"access_token": "tok", "expires_in": 1799})
    )


@pytest.mark.parametrize(
    "iso,minutes", [("PT8H25M", 505), ("PT45M", 45), ("PT2H", 120), ("P1DT2H", 1560), ("garbage", 0)]
)
def test_parse_iso_duration(iso, minutes):
    assert _parse_iso_duration(iso) == minutes


def _opt(price: float, minutes: int, stops: int) -> FlightOption:
    return FlightOption(
        segments=[],
        total_duration_minutes=minutes,
        num_stops=stops,
        price_per_person_usd=price,
        total_price_usd=price,
        flight_class="ECONOMY",
        source="test",
    )


def test_ranking_matches_composite_formula_and_is_deterministic():
    # a: 0.5*0.2 + 0.3*0.167 + 0.2*0.1 = 0.17 | b: 0 + 0.3*1 + 0 = 0.30 | c: 0.5*1 + 0 + 0 = 0.50
    a, b, c = _opt(200, 300, 1), _opt(150, 400, 0), _opt(400, 280, 0)
    ranked = _rank_flight_options([a, b, c])
    assert ranked == [a, b, c]
    assert ranked[0].composite_score == pytest.approx(0.17, abs=0.001)
    assert [o.option_id for o in _rank_flight_options([c, b, a])] == [o.option_id for o in ranked]
    assert _rank_flight_options([]) == []


@respx.mock
async def test_token_is_cached():
    route = mock_token(respx)
    assert await get_amadeus_token() == "tok"
    assert await get_amadeus_token() == "tok"
    assert route.call_count == 1


@respx.mock
async def test_five_offers_return_top_three_with_one_recommended():
    mock_token(respx)
    offers = [offer(900, 500), offer(700, 520), offer(1200, 480), offer(650, 700, stops=1), offer(2000, 510)]
    respx.get(OFFERS_URL).mock(return_value=httpx.Response(200, json={"data": offers}))

    result = await search_flights("JFK", "BCN", DEP, RET, num_travelers=2, flight_class=FlightClass.ECONOMY)

    assert len(result) == 3
    assert [o.is_recommended for o in result] == [True, False, False]
    assert [o.composite_score for o in result] == sorted(o.composite_score for o in result)
    best = result[0]
    assert best.source == "amadeus"
    assert best.price_per_person_usd == best.total_price_usd / 2
    assert best.segments[0].flight_number == "AA100"


@respx.mock
async def test_offer_parsing_counts_stops_per_leg():
    mock_token(respx)
    respx.get(OFFERS_URL).mock(return_value=httpx.Response(200, json={"data": [offer(500, 600, stops=1)]}))
    [opt] = await search_flights("JFK", "BCN", DEP, RET, num_travelers=1)
    assert opt.num_stops == 1
    assert opt.total_duration_minutes == 600 + 500


@respx.mock
async def test_bad_offer_is_skipped_not_fatal():
    mock_token(respx)
    bad = {"price": {"grandTotal": "100"}, "itineraries": [{"segments": [{"departure": {}, "arrival": {}}]}]}
    respx.get(OFFERS_URL).mock(return_value=httpx.Response(200, json={"data": [bad, offer(800, 500)]}))
    result = await search_flights("JFK", "BCN", DEP, RET, num_travelers=1)
    assert len(result) == 1


@respx.mock
async def test_http_error_falls_back_to_serpapi():
    mock_token(respx)
    respx.get(OFFERS_URL).mock(return_value=httpx.Response(500))
    serp = respx.get(SERP_URL).mock(
        return_value=httpx.Response(
            200,
            json={
                "best_flights": [{"price": 450, "total_duration": 520, "flights": [{}, {}]}],
                "other_flights": [{"price": 380, "total_duration": 900, "flights": [{}, {}, {}]}],
            },
        )
    )
    result = await search_flights("JFK", "BCN", DEP, RET, num_travelers=2)
    assert serp.called
    assert {o.source for o in result} == {"serpapi"}
    assert result[0].is_recommended
    assert result[0].total_price_usd == result[0].price_per_person_usd * 2


@respx.mock
async def test_zero_results_falls_back_to_serpapi():
    mock_token(respx)
    respx.get(OFFERS_URL).mock(return_value=httpx.Response(200, json={"data": []}))
    serp = respx.get(SERP_URL).mock(return_value=httpx.Response(200, json={"best_flights": []}))
    assert await search_flights("JFK", "BCN", DEP, RET, num_travelers=1) == []
    assert serp.called


@respx.mock
async def test_token_failure_does_not_raise():
    respx.post(TOKEN_URL).mock(return_value=httpx.Response(401))
    respx.get(SERP_URL).mock(side_effect=httpx.ConnectError("down"))
    assert await search_flights("JFK", "BCN", DEP, RET, num_travelers=1) == []


@respx.mock
async def test_timeout_returns_empty_list():
    mock_token(respx)
    respx.get(OFFERS_URL).mock(side_effect=httpx.ReadTimeout("slow"))
    assert await search_flights("JFK", "BCN", DEP, RET, num_travelers=1) == []


@respx.mock
async def test_without_amadeus_keys_serpapi_is_used_directly(no_amadeus):
    token = respx.post(TOKEN_URL)
    respx.get(SERP_URL).mock(
        return_value=httpx.Response(
            200, json={"best_flights": [{"price": 300, "total_duration": 400, "flights": [{}]}]}
        )
    )
    [opt] = await search_flights("JFK", "BCN", DEP, RET, num_travelers=1)
    assert opt.source == "serpapi" and opt.num_stops == 0
    assert not token.called


async def test_no_providers_configured(no_amadeus, monkeypatch):
    from tripmaker.config.settings import get_settings

    monkeypatch.delenv("SERPAPI_KEY")
    get_settings.cache_clear()
    assert await search_flights("JFK", "BCN", DEP, RET, num_travelers=1) == []
    with pytest.raises(RuntimeError):
        await get_amadeus_token()
