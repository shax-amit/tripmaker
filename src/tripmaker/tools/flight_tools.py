"""Flight search tools (Tools_and_APIs.md §2.1).

Primary source: Amadeus Flight Offers Search (only if Amadeus keys are configured).
Fallback: SerpAPI Google Flights. Tools never raise: on failure they return an empty list.
"""

import re
from datetime import UTC, date, datetime, timedelta
from typing import Any

import httpx
import structlog

from ..config.settings import get_settings
from ..models.flights import FlightOption, FlightSegment
from ..models.user_preferences import FlightClass

logger = structlog.get_logger()

# OAuth2 token cache: Amadeus tokens live 30 minutes; we keep a 1-minute safety margin.
_amadeus_token_cache: dict[str, Any] = {"token": None, "expires_at": None}


def reset_token_cache() -> None:
    """Clear the cached Amadeus token (used by tests)."""
    _amadeus_token_cache["token"] = None
    _amadeus_token_cache["expires_at"] = None


async def get_amadeus_token() -> str:
    """Fetch and cache the Amadeus OAuth2 bearer token. Raises on failure."""
    settings = get_settings()
    if not settings.amadeus_enabled:
        raise RuntimeError("Amadeus credentials are not configured")

    now = datetime.now(UTC)
    if (
        _amadeus_token_cache["token"]
        and _amadeus_token_cache["expires_at"]
        and now < _amadeus_token_cache["expires_at"]
    ):
        return str(_amadeus_token_cache["token"])

    assert settings.amadeus_api_key and settings.amadeus_api_secret  # for type checkers
    async with httpx.AsyncClient(timeout=settings.request_timeout_seconds) as client:
        response = await client.post(
            f"{settings.amadeus_base_url}/v1/security/oauth2/token",
            data={
                "grant_type": "client_credentials",
                "client_id": settings.amadeus_api_key.get_secret_value(),
                "client_secret": settings.amadeus_api_secret.get_secret_value(),
            },
        )
        response.raise_for_status()
        data = response.json()

    token = data["access_token"]
    expires_in = int(data.get("expires_in", 1799))
    _amadeus_token_cache["token"] = token
    _amadeus_token_cache["expires_at"] = now + timedelta(seconds=expires_in - 60)
    return str(token)


async def search_flights(
    origin: str,
    destination: str,
    departure_date: date,
    return_date: date,
    num_travelers: int,
    flight_class: FlightClass = FlightClass.ECONOMY,
    max_stops: int = 2,
    budget_usd_per_person: float | None = None,
) -> list[FlightOption]:
    """Search round-trip flights and return up to 3 options ranked by composite score.

    Composite score = 0.5 * norm_price + 0.3 * norm_duration + 0.2 * stops_penalty (lower is better).
    The best option has ``is_recommended=True``. Never raises; returns ``[]`` if nothing is found.
    """
    settings = get_settings()
    flight_class = FlightClass(flight_class)

    if not settings.amadeus_enabled:
        logger.info("search_flights: Amadeus not configured, using SerpAPI")
        return await _search_flights_fallback_serpapi(
            origin, destination, departure_date, return_date, num_travelers, flight_class
        )

    try:
        token = await get_amadeus_token()
        params: dict[str, Any] = {
            "originLocationCode": origin.upper(),
            "destinationLocationCode": destination.upper(),
            "departureDate": departure_date.isoformat(),
            "returnDate": return_date.isoformat(),
            "adults": num_travelers,
            "travelClass": flight_class.value,
            "max": 10,
            "currencyCode": "USD",
            "nonStop": "true" if max_stops == 0 else "false",
        }
        if budget_usd_per_person:
            params["maxPrice"] = int(budget_usd_per_person)

        async with httpx.AsyncClient(timeout=settings.request_timeout_seconds) as client:
            response = await client.get(
                f"{settings.amadeus_base_url}/v2/shopping/flight-offers",
                headers={"Authorization": f"Bearer {token}"},
                params=params,
            )
            response.raise_for_status()
            data = response.json()
    except httpx.TimeoutException:
        logger.error("search_flights: timeout")
        return []
    except Exception as e:  # HTTP errors, auth errors, bad JSON -> try the fallback provider
        logger.error("search_flights: primary provider failed", error=str(e))
        return await _search_flights_fallback_serpapi(
            origin, destination, departure_date, return_date, num_travelers, flight_class
        )

    options: list[FlightOption] = []
    for offer in data.get("data", [])[:10]:
        try:
            options.append(_parse_amadeus_offer(offer, num_travelers, flight_class))
        except Exception as e:  # one bad offer must not drop the others
            logger.error("search_flights: parse error", error=str(e))

    if not options:
        logger.warning("search_flights: no results from Amadeus", origin=origin, dest=destination)
        return await _search_flights_fallback_serpapi(
            origin, destination, departure_date, return_date, num_travelers, flight_class
        )

    return _top_three(options)


def _top_three(options: list[FlightOption]) -> list[FlightOption]:
    ranked = _rank_flight_options(options)[:3]
    for i, opt in enumerate(ranked):
        opt.is_recommended = i == 0
    return ranked


def _parse_amadeus_offer(offer: dict[str, Any], num_travelers: int, flight_class: FlightClass) -> FlightOption:
    """Transform a raw Amadeus flight offer into a ``FlightOption``."""
    itineraries = offer.get("itineraries", [])
    price_info = offer.get("price", {})
    total_price = float(price_info.get("grandTotal", price_info.get("total", 0)))

    segments: list[FlightSegment] = []
    total_duration = 0
    for itinerary in itineraries:
        for seg in itinerary.get("segments", []):
            dep = seg.get("departure", {})
            arr = seg.get("arrival", {})
            duration = _parse_iso_duration(seg.get("duration", "PT0M"))
            carrier = seg.get("carrierCode", "")
            segments.append(
                FlightSegment(
                    flight_number=f"{carrier}{seg.get('number', '')}",
                    carrier=carrier,
                    carrier_code=carrier,
                    origin_airport=dep.get("iataCode", ""),
                    destination_airport=arr.get("iataCode", ""),
                    departure_datetime_local=datetime.fromisoformat(dep["at"]),
                    arrival_datetime_local=datetime.fromisoformat(arr["at"]),
                    duration_minutes=duration,
                    aircraft_type=seg.get("aircraft", {}).get("code"),
                )
            )
            total_duration += duration

    return FlightOption(
        segments=segments,
        total_duration_minutes=total_duration,
        num_stops=max(0, len(segments) - len(itineraries)),
        price_per_person_usd=total_price / max(num_travelers, 1),
        total_price_usd=total_price,
        flight_class=flight_class,
        source="amadeus",
    )


_ISO_DURATION = re.compile(r"^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?$")


def _parse_iso_duration(d: str) -> int:
    """Convert an ISO 8601 duration such as ``PT8H25M`` or ``P1DT2H`` to minutes (0 if invalid)."""
    match = _ISO_DURATION.match(d.strip().upper())
    if not match:
        return 0
    days, hours, minutes = (int(g or 0) for g in match.groups())
    return days * 1440 + hours * 60 + minutes


def _rank_flight_options(options: list[FlightOption]) -> list[FlightOption]:
    """Rank by composite score: 50% price + 30% duration + 20% stops penalty. Deterministic."""
    if not options:
        return []
    prices = [o.price_per_person_usd for o in options]
    durations = [o.total_duration_minutes for o in options]
    min_p, max_p = min(prices), max(prices)
    min_d, max_d = min(durations), max(durations)
    for opt in options:
        np_ = (opt.price_per_person_usd - min_p) / (max_p - min_p + 0.01)
        nd_ = (opt.total_duration_minutes - min_d) / (max_d - min_d + 0.01)
        opt.composite_score = round(0.5 * np_ + 0.3 * nd_ + 0.2 * opt.num_stops * 0.1, 6)
    return sorted(options, key=lambda o: (o.composite_score, o.price_per_person_usd))


async def _search_flights_fallback_serpapi(
    origin: str,
    destination: str,
    departure_date: date,
    return_date: date,
    num_travelers: int = 1,
    flight_class: FlightClass = FlightClass.ECONOMY,
) -> list[FlightOption]:
    """Fallback: Google Flights via SerpAPI. Returns ``[]`` if not configured or on failure."""
    settings = get_settings()
    if not settings.serpapi_key:
        logger.warning("search_flights: SerpAPI key missing, no fallback available")
        return []
    try:
        async with httpx.AsyncClient(timeout=settings.request_timeout_seconds) as client:
            response = await client.get(
                "https://serpapi.com/search",
                params={
                    "engine": "google_flights",
                    "departure_id": origin.upper(),
                    "arrival_id": destination.upper(),
                    "outbound_date": departure_date.isoformat(),
                    "return_date": return_date.isoformat(),
                    "adults": num_travelers,
                    "currency": "USD",
                    "api_key": settings.serpapi_key.get_secret_value(),
                },
            )
            response.raise_for_status()
            data = response.json()
    except Exception as e:
        logger.error("search_flights: SerpAPI fallback failed", error=str(e))
        return []

    results: list[FlightOption] = []
    for f in (data.get("best_flights", []) + data.get("other_flights", []))[:10]:
        try:
            legs = f.get("flights", [])
            # TODO(R-01): confirm with a recorded fixture whether SerpAPI's price is per person or per booking.
            price_per_person = float(f.get("price", 0))
            results.append(
                FlightOption(
                    segments=[],  # full segment parsing: Phase 2 follow-up
                    total_duration_minutes=int(f.get("total_duration", 0)),
                    num_stops=max(0, len(legs) - 1),
                    price_per_person_usd=price_per_person,
                    total_price_usd=price_per_person * num_travelers,
                    flight_class=flight_class,
                    source="serpapi",
                )
            )
        except Exception as e:
            logger.error("search_flights: SerpAPI parse error", error=str(e))
    return _top_three(results)
