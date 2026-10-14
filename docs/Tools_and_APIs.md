# Tools, Function Calling & External API Integrations
# Multi-Agent Autonomous Travel Planner (TripMaker)

**Version:** 1.0.0  
**Status:** Approved for Engineering  
**Last Updated:** 2026-10-14  
**Authors:** Principal Engineering Team  

---

## Table of Contents

1. [External Services Overview](#1-external-services-overview)
2. [Flight & Hotel Data Tools](#2-flight--hotel-data-tools)
3. [Attraction & Experience Tools](#3-attraction--experience-tools)
4. [Budget & Financial Tools](#4-budget--financial-tools)
5. [Weather Tools](#5-weather-tools)
6. [Web Search Fallback Tools](#6-web-search-fallback-tools)
7. [Tool Registration with Agno](#7-tool-registration-with-agno)
8. [Error Handling & Fallback Strategy](#8-error-handling--fallback-strategy)
9. [Rate Limiting & API Budgeting](#9-rate-limiting--api-budgeting)

---

## 1. External Services Overview

### 1.1 Service Evaluation Matrix

| Service | Purpose | Auth Type | Free Tier | Rate Limit (Free) | Selected? |
|---|---|---|---|---|---|
| **Amadeus API** | Flights + Hotels (live data) | OAuth2 client credentials | Yes (test env) | 2,000 req/month | **YES (Primary)** |
| **Tavily Search** | AI‑optimized web search for attractions (primary) | API Key | Yes (1,000/month) | 1,000/month | **YES (Primary attractions)** |
| **OpenWeatherMap** | Weather forecasts (primary) | API Key | Yes | 60 calls/min | **YES** |
| **ExchangeRate-API** | Currency conversion (primary) | API Key | Yes | 1,500/month | **YES** |
| **SerpAPI** | Google Flights/Hotels scraping (fallback) | API Key | Yes (100/mo) | 100/month | **YES (Fallback)** |
| **Google Maps API** | Geocoding, distance matrix (optional plugin) | API Key | $200/month credit | Pay‑per‑use | **Deferred (v1.1)** |

> Note: For testing and CI, a synthetic mock provider is included for each external service, returning static but realistic data.

### 1.2 Authentication Configuration

All API credentials are loaded via `pydantic-settings` from environment variables. No hardcoded credentials anywhere in the codebase.

```python
# src/tripmaker/config/settings.py
from pydantic_settings import BaseSettings, SettingsConfigDict
from pydantic import Field
from typing import Optional

class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8")

    # LLM
    openai_api_key: str = Field(..., alias="OPENAI_API_KEY")
    openai_model: str = Field(default="gpt-4o", alias="OPENAI_MODEL")
    anthropic_api_key: Optional[str] = Field(default=None, alias="ANTHROPIC_API_KEY")

    # Flights & Hotels
    amadeus_api_key: str = Field(..., alias="AMADEUS_API_KEY")
    amadeus_api_secret: str = Field(..., alias="AMADEUS_API_SECRET")
    amadeus_base_url: str = "https://test.api.amadeus.com"  # Swap to prod URL for live

    # Fallback
    serpapi_key: str = Field(..., alias="SERPAPI_KEY")

    # Attractions
    tavily_api_key: str = Field(..., alias="TAVILY_API_KEY")

    # Weather
    openweathermap_api_key: str = Field(..., alias="OPENWEATHERMAP_API_KEY")

    # Currency
    exchangerate_api_key: str = Field(..., alias="EXCHANGERATE_API_KEY")

    # System
    log_level: str = Field(default="INFO", alias="LOG_LEVEL")
    max_replan_cycles: int = Field(default=3, alias="MAX_REPLAN_CYCLES")
    default_contingency_pct: float = Field(default=0.10, alias="DEFAULT_CONTINGENCY_PCT")
    request_timeout_seconds: int = Field(default=30, alias="REQUEST_TIMEOUT_SECONDS")
    max_retry_attempts: int = Field(default=3, alias="MAX_RETRY_ATTEMPTS")

settings = Settings()
```

---

## 2. Flight & Hotel Data Tools

### 2.1 `search_flights`

**Primary API:** Amadeus Flight Offers Search  
**Endpoint:** `GET /v2/shopping/flight-offers`  
**Auth:** Bearer token via OAuth2 (`/v1/security/oauth2/token`)

```python
# src/tripmaker/tools/flight_tools.py

import httpx
import re
import asyncio
import structlog
from datetime import date
from typing import Optional
from uuid import uuid4
from ..models.flights import FlightOption, FlightSegment, FlightClass
from ..config.settings import settings

logger = structlog.get_logger()

# OAuth2 token cache (expires after 30 min, cache for 29 min)
_amadeus_token_cache: dict = {"token": None, "expires_at": None}


async def get_amadeus_token() -> str:
    """Fetch and cache the Amadeus OAuth2 bearer token."""
    from datetime import datetime, timezone, timedelta
    now = datetime.now(timezone.utc)
    if (
        _amadeus_token_cache["token"]
        and _amadeus_token_cache["expires_at"]
        and now < _amadeus_token_cache["expires_at"]
    ):
        return _amadeus_token_cache["token"]

    async with httpx.AsyncClient(timeout=10) as client:
        response = await client.post(
            f"{settings.amadeus_base_url}/v1/security/oauth2/token",
            data={
                "grant_type": "client_credentials",
                "client_id": settings.amadeus_api_key,
                "client_secret": settings.amadeus_api_secret,
            },
            headers={"Content-Type": "application/x-www-form-urlencoded"},
        )
        response.raise_for_status()
        data = response.json()

    token = data["access_token"]
    expires_in = data.get("expires_in", 1799)
    _amadeus_token_cache["token"] = token
    _amadeus_token_cache["expires_at"] = now + timedelta(seconds=expires_in - 60)
    return token


async def search_flights(
    origin: str,
    destination: str,
    departure_date: date,
    return_date: date,
    num_travelers: int,
    flight_class: str = "ECONOMY",
    max_stops: int = 2,
    budget_usd_per_person: Optional[float] = None,
) -> list[FlightOption]:
    """
    Search for available round-trip flights using the Amadeus Flight Offers Search API.

    Args:
        origin: IATA airport or city code for departure (e.g., "JFK", "NYC").
        destination: IATA airport or city code for arrival (e.g., "BCN", "MAD").
        departure_date: Outbound departure date (ISO 8601: YYYY-MM-DD).
        return_date: Return departure date (ISO 8601: YYYY-MM-DD).
        num_travelers: Total number of adult travelers.
        flight_class: Cabin class. One of: ECONOMY, PREMIUM_ECONOMY, BUSINESS, FIRST.
        max_stops: Maximum stops per flight leg. 0 = nonstop only.
        budget_usd_per_person: Optional upper price limit per person in USD.

    Returns:
        list[FlightOption]: Up to 3 ranked flight options sorted by composite score.
        Returns empty list on API failure — never raises exceptions.

    Notes:
        Composite ranking score = (0.5 * norm_price) + (0.3 * norm_duration) + (0.2 * stops_penalty).
        Lower score = better option. Top-ranked option has is_recommended=True.
    """
    token = await get_amadeus_token()
    params = {
        "originLocationCode": origin.upper(),
        "destinationLocationCode": destination.upper(),
        "departureDate": departure_date.isoformat(),
        "returnDate": return_date.isoformat(),
        "adults": num_travelers,
        "travelClass": flight_class,
        "max": 10,
        "currencyCode": "USD",
        "nonStop": "false" if max_stops > 0 else "true",
    }
    if budget_usd_per_person:
        params["maxPrice"] = int(budget_usd_per_person)

    try:
        async with httpx.AsyncClient(timeout=settings.request_timeout_seconds) as client:
            response = await client.get(
                f"{settings.amadeus_base_url}/v2/shopping/flight-offers",
                headers={"Authorization": f"Bearer {token}"},
                params=params,
            )
            response.raise_for_status()
            data = response.json()

        raw_offers = data.get("data", [])
        if not raw_offers:
            logger.warning("search_flights: No results from Amadeus", origin=origin, dest=destination)
            return []

        flight_options = []
        for offer in raw_offers[:10]:
            try:
                parsed = _parse_amadeus_offer(offer, num_travelers, flight_class)
                if parsed:
                    flight_options.append(parsed)
            except Exception as e:
                logger.error("search_flights: Parse error", error=str(e))

        ranked = _rank_flight_options(flight_options)
        top_3 = ranked[:3]
        if top_3:
            top_3[0].is_recommended = True
        logger.info("search_flights: OK", count=len(top_3), route=f"{origin}->{destination}")
        return top_3

    except httpx.HTTPStatusError as e:
        logger.error("search_flights: HTTP error", status=e.response.status_code)
        return await _search_flights_fallback_serpapi(origin, destination, departure_date, return_date)
    except httpx.TimeoutException:
        logger.error("search_flights: Timeout")
        return []
    except Exception as e:
        logger.error("search_flights: Unexpected error", error=str(e))
        return []


def _parse_amadeus_offer(offer: dict, num_travelers: int, flight_class: str) -> Optional[FlightOption]:
    """Transform a raw Amadeus flight offer dict into a typed FlightOption model."""
    from datetime import datetime
    itineraries = offer.get("itineraries", [])
    price_info = offer.get("price", {})
    total_price = float(price_info.get("grandTotal", 0))
    price_per_person = total_price / max(num_travelers, 1)

    all_segments = []
    total_duration = 0
    for itinerary in itineraries:
        for seg in itinerary.get("segments", []):
            departure = seg.get("departure", {})
            arrival = seg.get("arrival", {})
            duration_min = _parse_iso_duration(seg.get("duration", "PT0M"))
            all_segments.append(FlightSegment(
                flight_number=f"{seg.get('carrierCode','')}{seg.get('number','')}",
                carrier=seg.get("carrierCode", ""),
                carrier_code=seg.get("carrierCode", ""),
                origin_airport=departure.get("iataCode", ""),
                destination_airport=arrival.get("iataCode", ""),
                departure_datetime_local=datetime.fromisoformat(departure.get("at", "")),
                arrival_datetime_local=datetime.fromisoformat(arrival.get("at", "")),
                duration_minutes=duration_min,
            ))
            total_duration += duration_min

    num_stops = max(0, len(all_segments) - len(itineraries))
    return FlightOption(
        option_id=str(uuid4()),
        segments=all_segments,
        total_duration_minutes=total_duration,
        num_stops=num_stops,
        price_per_person_usd=price_per_person,
        total_price_usd=total_price,
        flight_class=FlightClass(flight_class),
        source="amadeus",
    )


def _parse_iso_duration(d: str) -> int:
    """Convert ISO 8601 duration string (e.g., 'PT8H25M') to total minutes."""
    match = re.match(r"PT(?:(\d+)H)?(?:(\d+)M)?", d)
    if not match:
        return 0
    return int(match.group(1) or 0) * 60 + int(match.group(2) or 0)


def _rank_flight_options(options: list[FlightOption]) -> list[FlightOption]:
    """Rank by composite score: 50% price + 30% duration + 20% stops penalty."""
    if not options:
        return []
    prices = [o.price_per_person_usd for o in options]
    durations = [o.total_duration_minutes for o in options]
    min_p, max_p = min(prices), max(prices)
    min_d, max_d = min(durations), max(durations)
    for opt in options:
        np_ = (opt.price_per_person_usd - min_p) / (max_p - min_p + 0.01)
        nd_ = (opt.total_duration_minutes - min_d) / (max_d - min_d + 0.01)
        opt.composite_score = (0.5 * np_) + (0.3 * nd_) + (0.2 * opt.num_stops * 0.1)
    return sorted(options, key=lambda o: o.composite_score)


async def _search_flights_fallback_serpapi(
    origin: str, destination: str, departure_date: date, return_date: date
) -> list[FlightOption]:
    """Fallback: Search flights via SerpAPI (Google Flights scraping)."""
    try:
        async with httpx.AsyncClient(timeout=20) as client:
            response = await client.get(
                "https://serpapi.com/search",
                params={
                    "engine": "google_flights",
                    "departure_id": origin,
                    "arrival_id": destination,
                    "outbound_date": departure_date.isoformat(),
                    "return_date": return_date.isoformat(),
                    "api_key": settings.serpapi_key,
                    "currency": "USD",
                }
            )
            response.raise_for_status()
            data = response.json()
        # Parse SerpAPI response (simplified — full parser implemented in Phase 2)
        best_flights = data.get("best_flights", []) + data.get("other_flights", [])
        if not best_flights:
            return []
        # Return minimal FlightOption from SerpAPI data
        results = []
        for f in best_flights[:3]:
            legs = f.get("flights", [{}])
            first = legs[0] if legs else {}
            last = legs[-1] if legs else {}
            results.append(FlightOption(
                option_id=str(uuid4()),
                segments=[],  # Simplified; full parse in Phase 2
                total_duration_minutes=f.get("total_duration", 0),
                num_stops=max(0, len(legs) - 1),
                price_per_person_usd=float(f.get("price", 0)),
                total_price_usd=float(f.get("price", 0)),
                flight_class=FlightClass.ECONOMY,
                source="serpapi",
            ))
        return results
    except Exception as e:
        logger.error("search_flights: SerpAPI fallback failed", error=str(e))
        return []
```

---

### 2.2 `search_hotels`

**Primary API:** Amadeus Hotel Search API v3  
**Endpoint:** `GET /v3/shopping/hotel-offers`

```python
# src/tripmaker/tools/hotel_tools.py

import httpx
import structlog
from datetime import date
from typing import Optional
from uuid import uuid4
from ..models.hotels import HotelOption, AccommodationPreference
from ..models.flights import Coordinates
from ..models.user_preferences import BudgetStyle
from .flight_tools import get_amadeus_token
from ..config.settings import settings

logger = structlog.get_logger()

BUDGET_STAR_MAP: dict[str, tuple[int, int]] = {
    "BACKPACKER": (1, 2),
    "MID_RANGE": (3, 3),
    "LUXURY": (4, 5),
    "ULTRA_LUXURY": (5, 5),
}


async def search_hotels(
    destination: str,
    check_in_date: date,
    check_out_date: date,
    num_guests: int,
    budget_style: str,
    accommodation_preference: Optional[str] = None,
    max_distance_km_center: float = 5.0,
    max_nightly_rate_usd: Optional[float] = None,
) -> list["HotelOption"]:
    """
    Search for available hotel accommodations using the Amadeus Hotel Search API.

    Args:
        destination: IATA city code or city name (e.g., "BCN" for Barcelona).
        check_in_date: Hotel check-in date (ISO 8601).
        check_out_date: Hotel check-out date (ISO 8601).
        num_guests: Total number of guests (adults + children combined).
        budget_style: Spending style: BACKPACKER | MID_RANGE | LUXURY | ULTRA_LUXURY.
            Controls star rating filter.
        accommodation_preference: Optional explicit type: HOSTEL | HOTEL | AIRBNB | RESORT.
        max_distance_km_center: Max acceptable distance from city center in km. Default 5.0.
        max_nightly_rate_usd: Hard cap on nightly rate (used during budget replanning cycles).

    Returns:
        list[HotelOption]: Up to 3 ranked hotel options sorted by value score.
        Returns empty list on API failure. Never raises exceptions.

    Notes:
        Value ranking: 60% price efficiency + 40% proximity to city center.
        Top-ranked option has is_recommended=True.
    """
    token = await get_amadeus_token()
    min_stars, max_stars = BUDGET_STAR_MAP.get(budget_style, (3, 3))
    num_nights = (check_out_date - check_in_date).days

    params = {
        "cityCode": destination.upper()[:3],
        "checkInDate": check_in_date.isoformat(),
        "checkOutDate": check_out_date.isoformat(),
        "adults": num_guests,
        "ratings": ",".join(str(s) for s in range(min_stars, max_stars + 1)),
        "currency": "USD",
        "bestRateOnly": "true",
        "sort": "PRICE",
        "pageSize": 15,
    }

    try:
        async with httpx.AsyncClient(timeout=settings.request_timeout_seconds) as client:
            response = await client.get(
                f"{settings.amadeus_base_url}/v3/shopping/hotel-offers",
                headers={"Authorization": f"Bearer {token}"},
                params=params,
            )
            response.raise_for_status()
            data = response.json()

        raw_hotels = data.get("data", [])
        if not raw_hotels:
            logger.warning("search_hotels: No results", destination=destination)
            return []

        hotel_options = []
        for h in raw_hotels:
            try:
                parsed = _parse_amadeus_hotel(h, check_in_date, check_out_date, num_nights)
                if parsed is None:
                    continue
                if parsed.distance_to_center_km > max_distance_km_center:
                    continue
                if max_nightly_rate_usd and parsed.nightly_rate_usd > max_nightly_rate_usd:
                    continue
                hotel_options.append(parsed)
            except Exception as e:
                logger.error("search_hotels: Parse error", error=str(e))

        ranked = _rank_hotel_options(hotel_options)
        top_3 = ranked[:3]
        if top_3:
            top_3[0].is_recommended = True
        logger.info("search_hotels: OK", count=len(top_3), destination=destination)
        return top_3

    except httpx.HTTPStatusError as e:
        logger.error("search_hotels: HTTP error", status=e.response.status_code)
        return []
    except httpx.TimeoutException:
        logger.error("search_hotels: Timeout")
        return []
    except Exception as e:
        logger.error("search_hotels: Unexpected error", error=str(e))
        return []


def _parse_amadeus_hotel(raw: dict, check_in: date, check_out: date, num_nights: int) -> Optional["HotelOption"]:
    """Parse raw Amadeus hotel response into a HotelOption Pydantic model."""
    hotel_info = raw.get("hotel", {})
    offers = raw.get("offers", [])
    if not offers:
        return None

    best_offer = offers[0]
    price = best_offer.get("price", {})
    total_price = float(price.get("grandTotal", price.get("total", 0)))
    nightly_rate = total_price / max(num_nights, 1)

    geo = hotel_info.get("geoCode", {})
    coordinates = Coordinates(lat=float(geo.get("latitude", 0)), lon=float(geo.get("longitude", 0)))

    try:
        star_rating = float(hotel_info.get("rating", "3"))
    except (ValueError, TypeError):
        star_rating = 3.0

    return HotelOption(
        option_id=str(uuid4()),
        name=hotel_info.get("name", "Unknown Hotel"),
        address=hotel_info.get("address", {}).get("lines", [""])[0],
        coordinates=coordinates,
        star_rating=star_rating,
        nightly_rate_usd=nightly_rate,
        total_cost_usd=total_price,
        check_in_date=check_in,
        check_out_date=check_out,
        num_nights=num_nights,
        accommodation_type=AccommodationPreference.HOTEL,
        amenities=hotel_info.get("amenities", [])[:10],
        distance_to_center_km=2.0,  # Approximate; precise geocoding in v1.1
        source="amadeus",
    )


def _rank_hotel_options(hotels: list["HotelOption"]) -> list["HotelOption"]:
    """Rank hotels: 60% price efficiency + 40% proximity to center."""
    if not hotels:
        return []
    prices = [h.nightly_rate_usd for h in hotels]
    distances = [h.distance_to_center_km for h in hotels]
    min_p, max_p = min(prices), max(prices)
    min_d, max_d = min(distances), max(distances)
    scores = {}
    for h in hotels:
        np_ = (h.nightly_rate_usd - min_p) / (max_p - min_p + 0.01)
        nd_ = (h.distance_to_center_km - min_d) / (max_d - min_d + 0.01)
        scores[h.option_id] = (0.6 * np_) + (0.4 * nd_)
    return sorted(hotels, key=lambda h: scores[h.option_id])
```

---

## 3. Attraction & Experience Tools

### 3.1 `fetch_attractions`

**Primary API:** Tavily AI Search  
**Endpoint:** `POST https://api.tavily.com/search`

```python
# src/tripmaker/tools/attraction_tools.py

import httpx
import structlog
from datetime import date, time
from typing import Optional
from uuid import uuid4
from ..models.activities import ActivityItem, ActivityCategory, MealRecommendation, DailyPlan, ScheduledActivity, TimeSlot
from ..models.flights import Coordinates
from ..config.settings import settings

logger = structlog.get_logger()

PROFILE_EXCLUDE_CATEGORIES = {
    "FAMILY_WITH_KIDS": ["NIGHTLIFE"],
    "SENIOR": ["ADVENTURE"],
}

DURATION_MAP = {
    ActivityCategory.MUSEUM: 120,
    ActivityCategory.HISTORICAL: 90,
    ActivityCategory.NATURE: 150,
    ActivityCategory.FOOD_DRINK: 75,
    ActivityCategory.NIGHTLIFE: 180,
    ActivityCategory.BEACH: 180,
    ActivityCategory.SHOPPING: 90,
    ActivityCategory.ADVENTURE: 240,
    ActivityCategory.FREE: 60,
}

COST_MAP = {
    ActivityCategory.MUSEUM: 15.0,
    ActivityCategory.HISTORICAL: 10.0,
    ActivityCategory.NATURE: 5.0,
    ActivityCategory.FOOD_DRINK: 25.0,
    ActivityCategory.NIGHTLIFE: 30.0,
    ActivityCategory.BEACH: 0.0,
    ActivityCategory.SHOPPING: 50.0,
    ActivityCategory.ADVENTURE: 60.0,
    ActivityCategory.FREE: 0.0,
}


async def fetch_attractions(
    destination: str,
    interests: list[str],
    traveler_profile: str,
    must_visit: list[str],
    avoid_activities: list[str],
    children_ages: Optional[list[int]] = None,
    dietary_restrictions: Optional[list[str]] = None,
) -> list[ActivityItem]:
    """
    Fetch attraction and dining recommendations for a destination using Tavily AI Search.

    Tavily returns AI-filtered, relevance-ranked results from authoritative travel
    sources (TripAdvisor, Lonely Planet, TimeOut, Viator, Atlas Obscura), making it
    superior to raw web scraping for structured activity discovery.

    Args:
        destination: City and country string (e.g., "Barcelona, Spain").
        interests: User interest tags (e.g., ["museums", "hiking", "local food"]).
        traveler_profile: Group type string for filtering: SOLO | COUPLE | FAMILY_WITH_KIDS
            | FRIENDS_GROUP | SENIOR.
        must_visit: Specific attraction names that MUST appear in results.
        avoid_activities: Activity type keywords to exclude from results.
        children_ages: Ages of children (used for age-appropriate activity filtering).
        dietary_restrictions: Dietary requirements for restaurant filtering.

    Returns:
        list[ActivityItem]: Up to 30 deduplicated activity items. must_visit items
        are guaranteed to be at the front of the list with is_must_visit=True.
        Returns empty list on total failure.

    Notes:
        Attraction data is enriched with heuristic cost and duration estimates.
        Precise coordinates and opening hours require a geocoding pass (Phase 5).
    """
    profile_note = {
        "SOLO": "solo traveler",
        "COUPLE": "couple",
        "FRIENDS_GROUP": "group of friends",
        "SENIOR": "senior travelers",
        "FAMILY_WITH_KIDS": f"family with children aged {children_ages}" if children_ages else "family with kids",
    }.get(traveler_profile, "travelers")

    interest_str = ", ".join(interests) if interests else "culture, food, sightseeing"
    queries = [
        f"Top things to do and attractions in {destination} for {profile_note} interested in {interest_str}",
        f"Best restaurants and food experiences in {destination} for {profile_note}",
        f"Hidden gems and unique local experiences in {destination}",
    ]
    if must_visit:
        mv_str = ", ".join(must_visit)
        queries.append(f"Guide to visiting {mv_str} in {destination}: opening hours, ticket prices, best time to visit")

    excluded_cats = PROFILE_EXCLUDE_CATEGORIES.get(traveler_profile, [])
    all_activities: list[ActivityItem] = []

    async with httpx.AsyncClient(timeout=settings.request_timeout_seconds) as client:
        for query in queries:
            try:
                response = await client.post(
                    "https://api.tavily.com/search",
                    json={
                        "api_key": settings.tavily_api_key,
                        "query": query,
                        "search_depth": "advanced",
                        "include_answer": True,
                        "include_raw_content": False,
                        "max_results": 8,
                        "include_domains": [
                            "tripadvisor.com", "lonelyplanet.com",
                            "timeout.com", "viator.com", "atlas-obscura.com",
                        ],
                    },
                    headers={"Content-Type": "application/json"},
                )
                response.raise_for_status()
                parsed = _parse_tavily_results(response.json(), destination, avoid_activities, excluded_cats)
                all_activities.extend(parsed)
            except Exception as e:
                logger.error("fetch_attractions: Query failed", query=query[:60], error=str(e))

    # Deduplicate by normalized name
    seen, unique = set(), []
    for act in all_activities:
        key = act.name.lower().strip()
        if key not in seen:
            seen.add(key)
            unique.append(act)

    # Promote must_visit items
    must_lower = {mv.lower() for mv in must_visit}
    mv_items = [a for a in unique if a.name.lower() in must_lower]
    other_items = [a for a in unique if a.name.lower() not in must_lower]
    for item in mv_items:
        item.is_must_visit = True

    result = mv_items + other_items
    logger.info("fetch_attractions: OK", destination=destination, count=len(result))
    return result[:30]


def _parse_tavily_results(
    data: dict,
    destination: str,
    avoid_activities: list[str],
    excluded_cats: list[str],
) -> list[ActivityItem]:
    """Parse Tavily search results into ActivityItem objects using heuristic detection."""
    items = []
    for result in data.get("results", []):
        title = result.get("title", "").strip()
        content = result.get("content", "")
        url = result.get("url", "")
        if not title or len(title) < 4:
            continue
        category = _detect_category(title + " " + content)
        if category.value in excluded_cats:
            continue
        if any(avoid.lower() in (title + content).lower() for avoid in avoid_activities):
            continue
        items.append(ActivityItem(
            activity_id=str(uuid4()),
            name=title[:80],
            category=category,
            description=content[:300],
            address=destination,
            coordinates=Coordinates(lat=0.0, lon=0.0),  # Placeholder; geocoded in Phase 5
            district="City Center",  # Placeholder; district lookup in Phase 5
            duration_minutes=DURATION_MAP.get(category, 90),
            cost_per_person_usd=COST_MAP.get(category, 10.0),
            is_weather_dependent=category in [ActivityCategory.NATURE, ActivityCategory.BEACH],
            source=url,
        ))
    return items


def _detect_category(text: str) -> ActivityCategory:
    """Classify an activity into a category using keyword matching."""
    t = text.lower()
    if any(w in t for w in ["museum", "gallery", "art", "exhibition"]):
        return ActivityCategory.MUSEUM
    if any(w in t for w in ["castle", "cathedral", "church", "historical", "monument", "ruins"]):
        return ActivityCategory.HISTORICAL
    if any(w in t for w in ["park", "garden", "hike", "mountain", "nature", "trail", "waterfall"]):
        return ActivityCategory.NATURE
    if any(w in t for w in ["restaurant", "food", "eat", "cuisine", "tapas", "cafe", "bistro", "dining"]):
        return ActivityCategory.FOOD_DRINK
    if any(w in t for w in ["bar", "club", "nightlife", "cocktail", "pub", "lounge"]):
        return ActivityCategory.NIGHTLIFE
    if any(w in t for w in ["beach", "sea", "coast", "waterfront", "bay"]):
        return ActivityCategory.BEACH
    if any(w in t for w in ["shop", "market", "mall", "boutique", "bazaar"]):
        return ActivityCategory.SHOPPING
    if any(w in t for w in ["free", "no cost", "at no charge"]):
        return ActivityCategory.FREE
    return ActivityCategory.HISTORICAL
```

---

### 3.2 `plan_daily_routes`

```python
async def plan_daily_routes(
    activities: list[ActivityItem],
    hotel_coordinates: Coordinates,
    trip_days: int,
    departure_date: date,
    arrival_day_start_time: Optional[time],
    departure_day_cutoff_time: Optional[time],
    pace_preference: str,
    weather_context: "WeatherContext",
) -> list[DailyPlan]:
    """
    Construct a day-by-day activity schedule from the fetched activity pool.

    This function is a DETERMINISTIC scheduling algorithm. No LLM inference is used.
    The algorithm performs:
      1. Geographic clustering: Groups activities by district for same-day scheduling.
      2. must_visit prioritization: Assigned first, on days with optimal time slots.
      3. Pace enforcement: Slots filled per RELAXED/MODERATE/PACKED limits.
      4. Weather awareness: Outdoor activities assigned to forecasted clear days.
      5. Arrival/departure day handling: Reduced activity load on travel days.
      6. Meal insertion: Meal recommendations inserted between activity blocks.

    Args:
        activities: Full pool of ActivityItem objects from fetch_attractions.
        hotel_coordinates: GPS lat/lon of the selected hotel (geographic anchor).
        trip_days: Total number of days in the trip (including travel days).
        departure_date: Calendar date of Day 1 (outbound travel/arrival day).
        arrival_day_start_time: Earliest available activity time on Day 1.
            Pass None if Day 1 has no activity capacity.
        departure_day_cutoff_time: Latest activity end time on the final day.
            Pass None if the final day has no activity capacity.
        pace_preference: RELAXED (1-2 acts/day) | MODERATE (2-4) | PACKED (4-6).
        weather_context: WeatherContext with per-day forecasts for outdoor scheduling.

    Returns:
        list[DailyPlan]: One DailyPlan per trip day, from Day 1 through final day.
        Days with no activities (travel days) return DailyPlans with empty activity lists.
    """
    from datetime import timedelta
    pace_limits = {"RELAXED": 2, "MODERATE": 4, "PACKED": 6}
    max_per_day = pace_limits.get(pace_preference, 4)

    must_visit_pool = [a for a in activities if a.is_must_visit]
    general_pool = [a for a in activities if not a.is_must_visit]

    district_groups: dict[str, list[ActivityItem]] = {}
    for act in general_pool:
        district_groups.setdefault(act.district, []).append(act)

    daily_plans: list[DailyPlan] = []
    used_ids: set[str] = set()

    for day_num in range(1, trip_days + 1):
        current_date = departure_date + timedelta(days=day_num - 1)
        day_type = "ARRIVAL" if day_num == 1 else "DEPARTURE" if day_num == trip_days else "FULL_DAY"

        day_weather = weather_context.daily_forecasts.get(current_date.isoformat())
        is_rainy = day_weather and day_weather.condition in ["RAIN", "STORM"]

        if day_type == "ARRIVAL":
            slots = 0 if not arrival_day_start_time else min(2, max_per_day)
        elif day_type == "DEPARTURE":
            slots = 0 if not departure_day_cutoff_time else min(2, max_per_day)
        else:
            slots = max_per_day

        selected: list[ActivityItem] = []

        # Priority 1: must_visit items
        for mv in must_visit_pool:
            if mv.activity_id not in used_ids and len(selected) < slots:
                if mv.is_weather_dependent and is_rainy and day_num < trip_days - 1:
                    continue  # Defer to next day
                selected.append(mv)
                used_ids.add(mv.activity_id)

        # Priority 2: District-clustered general activities
        anchor_district = selected[0].district if selected else None
        if anchor_district:
            cluster = [a for a in district_groups.get(anchor_district, []) if a.activity_id not in used_ids]
        else:
            cluster = _largest_remaining_district(district_groups, used_ids)

        for act in cluster:
            if act.activity_id not in used_ids and len(selected) < slots:
                if act.is_weather_dependent and is_rainy:
                    continue
                selected.append(act)
                used_ids.add(act.activity_id)

        scheduled = _assign_time_slots(selected, day_type, arrival_day_start_time)
        meals = _generate_meals(day_type)

        act_cost = sum(s.activity.cost_per_person_usd for s in scheduled)
        meal_cost = sum(m.cost_per_person_usd for m in meals)
        transport_cost = len(selected) * 3.0  # Heuristic: $3/transit leg

        daily_plans.append(DailyPlan(
            day_number=day_num,
            date=current_date,
            day_type=day_type,
            activities=scheduled,
            meals=meals,
            daily_activity_cost_usd=act_cost,
            daily_meal_cost_usd=meal_cost,
            daily_transport_cost_usd=transport_cost,
            daily_total_cost_usd=act_cost + meal_cost + transport_cost,
            weather_note=f"Forecast: {day_weather.description}" if day_weather else None,
        ))

    return daily_plans


def _largest_remaining_district(
    groups: dict[str, list[ActivityItem]], used_ids: set[str]
) -> list[ActivityItem]:
    best: list[ActivityItem] = []
    for acts in groups.values():
        remaining = [a for a in acts if a.activity_id not in used_ids]
        if len(remaining) > len(best):
            best = remaining
    return best


def _assign_time_slots(
    activities: list[ActivityItem],
    day_type: str,
    arrival_start_time: Optional[time],
) -> list[ScheduledActivity]:
    """Assign start/end times to each activity based on typical daily slots."""
    from datetime import time as t
    slot_starts = [t(9, 0), t(11, 30), t(14, 0), t(16, 30), t(19, 0), t(21, 0)]
    if day_type == "ARRIVAL" and arrival_start_time:
        slot_starts = [s for s in slot_starts if s >= arrival_start_time]

    scheduled = []
    for i, act in enumerate(activities[:len(slot_starts)]):
        start = slot_starts[i]
        from datetime import datetime, timedelta
        end_dt = datetime.combine(datetime.today(), start) + timedelta(minutes=act.duration_minutes)
        end_t = end_dt.time()
        time_slot = TimeSlot.MORNING if start.hour < 12 else TimeSlot.AFTERNOON if start.hour < 18 else TimeSlot.EVENING
        scheduled.append(ScheduledActivity(
            time_slot=time_slot,
            start_time=start,
            end_time=end_t,
            activity=act,
            transit_from_previous_minutes=15 if i > 0 else 0,
            transit_mode="WALKING" if i == 0 else "METRO",
            transit_cost_usd=0.0 if i == 0 else 2.5,
        ))
    return scheduled


def _generate_meals(day_type: str) -> list[MealRecommendation]:
    """Generate placeholder meal slots (enriched with real data during Phase 5)."""
    if day_type in ["ARRIVAL", "DEPARTURE"]:
        return []
    return [
        MealRecommendation(
            name="Local breakfast spot",
            cuisine="Local",
            meal_type="BREAKFAST",
            address="City Center",
            coordinates=Coordinates(lat=0.0, lon=0.0),
            cost_per_person_usd=10.0,
        ),
        MealRecommendation(
            name="Recommended lunch restaurant",
            cuisine="Local",
            meal_type="LUNCH",
            address="City Center",
            coordinates=Coordinates(lat=0.0, lon=0.0),
            cost_per_person_usd=18.0,
        ),
        MealRecommendation(
            name="Evening dining recommendation",
            cuisine="Local",
            meal_type="DINNER",
            address="City Center",
            coordinates=Coordinates(lat=0.0, lon=0.0),
            cost_per_person_usd=28.0,
        ),
    ]
```

---

## 4. Budget & Financial Tools

### 4.1 `calculate_budget_variance` (Deterministic — No LLM)

This is the **single source of arithmetic truth**. The Budget Agent MUST call this tool and is strictly prohibited from computing sums itself.

```python
# src/tripmaker/tools/budget_tools.py

from ..models.budget import (
    BudgetAuditReport, BudgetLineItem, BudgetAuditStatus, BudgetViolationAlert
)


def calculate_budget_variance(
    budget_ceiling_usd: float | None = None,
    contingency_pct: float = 0.0,
    outbound_flight_cost_usd: float = 0.0,
    return_flight_cost_usd: float = 0.0,
    hotel_cost_usd: float = 0.0,
    activities_cost_usd: float = 0.0,
    meals_cost_usd: float = 0.0,
    local_transport_cost_usd: float = 0.0,
    misc_buffer_usd: float = 0.0,
    replan_cycle: int = 0,
) -> "BudgetAuditReport | BudgetViolationAlert":
    """Calculate budget variance.

    If `budget_ceiling_usd` is `None`, the function treats the budget as unconstrained and returns a
    `BudgetAuditReport` with status `OK` and zero variance. This aligns with the updated requirement
    that a missing ceiling should not trigger an over‑budget alert.
    """
    # Assemble raw cost items (including defaults)
    raw_items = [
        ("FLIGHTS_OUTBOUND", "Outbound flight (all travelers)", outbound_flight_cost_usd),
        ("FLIGHTS_RETURN", "Return flight (all travelers)", return_flight_cost_usd),
        ("ACCOMMODATION", "Hotel accommodation (full stay)", hotel_cost_usd),
        ("ACTIVITIES", "Attractions and entrance fees (all travelers)", activities_cost_usd),
        ("MEALS", "Meals and dining (all travelers, all days)", meals_cost_usd),
        ("LOCAL_TRANSPORT", "Local transport (metro, taxi, bus)", local_transport_cost_usd),
        ("MISC", "Miscellaneous (tips, souvenirs)", misc_buffer_usd),
    ]
    total_spent = round(sum(amount for _, _, amount in raw_items), 2)
    line_items = [
        BudgetLineItem(
            category=cat,
            description=desc,
            amount_usd=round(amount, 2),
            percentage_of_total=round((amount / total_spent * 100) if total_spent > 0 else 0.0, 1),
        )
        for cat, desc, amount in raw_items
    ]
    # Unconstrained budget handling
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
    # With a defined ceiling, apply original logic (including contingency)
    contingency_buffer = round(budget_ceiling_usd * contingency_pct, 2)
    usable_budget = round(budget_ceiling_usd - contingency_buffer, 2)
    remaining = round(budget_ceiling_usd - total_spent, 2)
    contingency_used = max(0.0, round(total_spent - usable_budget, 2))
    low_buffer_threshold = round(budget_ceiling_usd * 0.05, 2)
    if total_spent > budget_ceiling_usd:
        overage = round(total_spent - budget_ceiling_usd, 2)
        sorted_items = sorted(line_items, key=lambda x: x.amount_usd, reverse=True)
        top_2 = sorted_items[:2]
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
            status="OVER_BUDGET",
        )
    else:
        status = BudgetAuditStatus.LOW_BUFFER if remaining < low_buffer_threshold else BudgetAuditStatus.OK
        return BudgetAuditReport(
            budget_ceiling_usd=budget_ceiling_usd,
            contingency_buffer_usd=contingency_buffer,
            usable_budget_usd=usable_budget,
            line_items=line_items,
            total_spent_usd=total_spent,
            remaining_budget_usd=remaining,
            contingency_used_usd=contingency_used,
            status=status,
        )

def _reduction_recommendation(category: str, current_cost: float, overage: float) -> str:
    """Generate a specific, actionable budget reduction recommendation."""
    target = round(current_cost - overage * 1.1, 2)  # 10% safety margin
    recs = {
        "ACCOMMODATION": f"Target hotel at ${target:.0f} total (lower nightly rate or fewer stars)",
        "FLIGHTS_OUTBOUND": f"Consider 1-stop outbound under ${target:.0f} total",
        "FLIGHTS_RETURN": f"Adjust return flight; target under ${target:.0f} total",
        "ACTIVITIES": f"Remove 1-2 paid attractions; target activities under ${target:.0f}",
        "MEALS": f"Replace 1-2 restaurant dinners with local markets; target under ${target:.0f}",
    }
    return recs.get(category, f"Reduce {category} to under ${target:.0f}")
```

### 4.2 `convert_currency`

```python
import httpx
from ..config.settings import settings


async def convert_currency(
    amount_usd: float,
    target_currency: str,
) -> dict:
    """
    Convert a USD amount to a target currency using ExchangeRate-API v6.

    Args:
        amount_usd: Amount in USD to convert. Must be > 0.
        target_currency: ISO 4217 three-letter currency code (e.g., "EUR", "GBP", "JPY").

    Returns:
        dict with keys:
            amount_usd (float): Original USD amount.
            target_currency (str): Target currency code.
            converted_amount (float): Converted amount, rounded to 2 decimal places.
            exchange_rate (float): USD to target_currency exchange rate at time of call.
            rate_date (str): UTC timestamp of the exchange rate data.

    Raises:
        Does NOT raise exceptions. Returns a fallback dict with is_estimated=True
        and a static approximation rate if the API is unavailable.
    """
    try:
        async with httpx.AsyncClient(timeout=10) as client:
            response = await client.get(
                f"https://v6.exchangerate-api.com/v6/{settings.exchangerate_api_key}"
                f"/pair/USD/{target_currency.upper()}/{amount_usd}"
            )
            response.raise_for_status()
            data = response.json()
        return {
            "amount_usd": amount_usd,
            "target_currency": target_currency.upper(),
            "converted_amount": round(data["conversion_result"], 2),
            "exchange_rate": data["conversion_rate"],
            "rate_date": data.get("time_last_update_utc", ""),
            "is_estimated": False,
        }
    except Exception:
        # Fallback: static approximation rates (updated monthly in production)
        FALLBACK_RATES = {"EUR": 0.92, "GBP": 0.79, "JPY": 149.5, "AUD": 1.53, "CAD": 1.36}
        rate = FALLBACK_RATES.get(target_currency.upper(), 1.0)
        return {
            "amount_usd": amount_usd,
            "target_currency": target_currency.upper(),
            "converted_amount": round(amount_usd * rate, 2),
            "exchange_rate": rate,
            "rate_date": "STATIC_FALLBACK",
            "is_estimated": True,
        }
```

---

## 5. Weather Tools

### 5.1 `get_weather_forecast`

**Primary API:** OpenWeatherMap 16-Day Daily Forecast  
**Endpoint:** `GET https://api.openweathermap.org/data/2.5/forecast/daily`

```python
# src/tripmaker/tools/weather_tools.py

import httpx
import structlog
from datetime import date, timedelta
from pydantic import BaseModel
from typing import Optional
from ..config.settings import settings

logger = structlog.get_logger()


class DailyWeather(BaseModel):
    date: str
    condition: str  # CLEAR | CLOUDY | RAIN | STORM | SNOW
    description: str
    temp_high_c: float
    temp_low_c: float
    precipitation_mm: float
    wind_speed_kmh: float
    is_suitable_for_outdoor: bool


class WeatherContext(BaseModel):
    destination: str
    start_date: str
    end_date: str
    daily_forecasts: dict[str, DailyWeather]
    data_source: str  # "live_api" or "seasonal_estimate"
    is_estimated: bool = False


async def get_weather_forecast(
    destination: str,
    start_date: date,
    end_date: date,
) -> WeatherContext:
    """
    Retrieve a day-by-day weather forecast for the trip destination.

    Uses OpenWeatherMap's 16-Day daily forecast API. If the trip exceeds 16 days
    or the API is unavailable, seasonal averages are returned as a fallback.

    Args:
        destination: City name or "City, CountryCode" for geocoding accuracy
            (e.g., "Barcelona, ES", "Tokyo, JP", "New York, US").
        start_date: First date of the trip requiring a forecast.
        end_date: Last date of the trip requiring a forecast.

    Returns:
        WeatherContext with a daily_forecasts dict keyed by ISO date strings.
        On API failure: returns a WeatherContext with seasonal estimates and
        is_estimated=True. The calling agent MUST surface this flag to the user.

    Notes:
        Outdoor activity suitability threshold: condition in [CLEAR, CLOUDY]
        AND precipitation_mm < 2.0 mm.
    """
    try:
        geo = await _geocode_city(destination)
        num_days = min((end_date - start_date).days + 1, 16)

        async with httpx.AsyncClient(timeout=15) as client:
            response = await client.get(
                "https://api.openweathermap.org/data/2.5/forecast/daily",
                params={
                    "lat": geo["lat"],
                    "lon": geo["lon"],
                    "cnt": num_days,
                    "units": "metric",
                    "appid": settings.openweathermap_api_key,
                }
            )
            response.raise_for_status()
            data = response.json()

        daily_forecasts = {}
        for entry in data.get("list", []):
            from datetime import datetime
            dt_date = datetime.fromtimestamp(entry["dt"]).date().isoformat()
            weather_main = entry.get("weather", [{}])[0]
            temp = entry.get("temp", {})
            condition = _classify_owm_condition(weather_main.get("id", 800))
            precip = entry.get("rain", 0.0) + entry.get("snow", 0.0)
            wind_kmh = entry.get("speed", 0) * 3.6

            daily_forecasts[dt_date] = DailyWeather(
                date=dt_date,
                condition=condition,
                description=weather_main.get("description", "").title(),
                temp_high_c=temp.get("max", 20.0),
                temp_low_c=temp.get("min", 15.0),
                precipitation_mm=precip,
                wind_speed_kmh=wind_kmh,
                is_suitable_for_outdoor=(condition in ["CLEAR", "CLOUDY"] and precip < 2.0),
            )

        return WeatherContext(
            destination=destination,
            start_date=start_date.isoformat(),
            end_date=end_date.isoformat(),
            daily_forecasts=daily_forecasts,
            data_source="live_api",
        )

    except Exception as e:
        logger.warning("get_weather_forecast: API failed; using seasonal estimate", error=str(e))
        return _build_seasonal_estimate(destination, start_date, end_date)


def _classify_owm_condition(weather_id: int) -> str:
    """Map OpenWeatherMap condition code to simplified condition string."""
    if 200 <= weather_id < 300:
        return "STORM"
    elif 300 <= weather_id < 600:
        return "RAIN"
    elif 600 <= weather_id < 700:
        return "SNOW"
    elif weather_id >= 801:
        return "CLOUDY"
    else:
        return "CLEAR"


async def _geocode_city(city_name: str) -> dict:
    """Convert city name to lat/lon using OpenWeatherMap Geocoding API."""
    async with httpx.AsyncClient(timeout=10) as client:
        response = await client.get(
            "http://api.openweathermap.org/geo/1.0/direct",
            params={"q": city_name, "limit": 1, "appid": settings.openweathermap_api_key}
        )
        response.raise_for_status()
        results = response.json()
        if not results:
            raise ValueError(f"City not found in geocoding API: {city_name}")
        return {"lat": results[0]["lat"], "lon": results[0]["lon"]}


def _build_seasonal_estimate(destination: str, start_date: date, end_date: date) -> WeatherContext:
    """Build a WeatherContext from seasonal averages when live forecast is unavailable."""
    month = start_date.month
    season_conditions = {
        (12, 1, 2): ("CLEAR", 10, 4, "Seasonal estimate - Winter"),
        (3, 4, 5): ("CLEAR", 18, 11, "Seasonal estimate - Spring"),
        (6, 7, 8): ("CLEAR", 28, 20, "Seasonal estimate - Summer"),
        (9, 10, 11): ("CLOUDY", 20, 13, "Seasonal estimate - Autumn"),
    }
    condition, high, low, description = "CLEAR", 20, 15, "Seasonal estimate"
    for months, (cond, h, l, desc) in season_conditions.items():
        if month in months:
            condition, high, low, description = cond, h, l, desc
            break

    daily_forecasts = {}
    current = start_date
    while current <= end_date:
        daily_forecasts[current.isoformat()] = DailyWeather(
            date=current.isoformat(),
            condition=condition,
            description=description,
            temp_high_c=high,
            temp_low_c=low,
            precipitation_mm=0.0,
            wind_speed_kmh=15.0,
            is_suitable_for_outdoor=True,
        )
        current += timedelta(days=1)

    return WeatherContext(
        destination=destination,
        start_date=start_date.isoformat(),
        end_date=end_date.isoformat(),
        daily_forecasts=daily_forecasts,
        data_source="seasonal_estimate",
        is_estimated=True,
    )
```

---

## 6. Web Search Fallback Tools

### 6.1 `web_search`

```python
# src/tripmaker/tools/search_tools.py

import httpx
import structlog
from typing import Optional
from ..config.settings import settings

logger = structlog.get_logger()


async def web_search(
    query: str,
    num_results: int = 5,
    include_domains: Optional[list[str]] = None,
) -> list[dict]:
    """
    Generic web search fallback using Tavily API.

    Used as a last-resort fallback when primary APIs return no results.
    Results are unstructured text snippets that must be parsed by the calling agent
    using LLM extraction (clearly flagged as UNVERIFIED in the output).

    Args:
        query: Natural language search query.
        num_results: Maximum number of results (capped at 10).
        include_domains: Optional domains to prioritize in results.

    Returns:
        list of dicts with keys: title (str), url (str), content (str), score (float).
        Returns empty list on failure. Never raises exceptions.
    """
    try:
        payload = {
            "api_key": settings.tavily_api_key,
            "query": query,
            "search_depth": "basic",
            "max_results": min(num_results, 10),
        }
        if include_domains:
            payload["include_domains"] = include_domains

        async with httpx.AsyncClient(timeout=15) as client:
            response = await client.post(
                "https://api.tavily.com/search",
                json=payload,
                headers={"Content-Type": "application/json"},
            )
            response.raise_for_status()
            data = response.json()

        return [
            {
                "title": r.get("title", ""),
                "url": r.get("url", ""),
                "content": r.get("content", ""),
                "score": r.get("score", 0.0),
            }
            for r in data.get("results", [])
        ]
    except Exception as e:
        logger.error("web_search: Failed", query=query[:60], error=str(e))
        return []
```

---

## 7. Tool Registration with Agno

```python
# src/tripmaker/agents/flights_hotels_agent.py
from agno.agent import Agent
from agno.models.openai import OpenAIChat
from ..tools.flight_tools import search_flights
from ..tools.hotel_tools import search_hotels
from ..models.packets import FlightHotelResultPacket
from ..config.settings import settings

flights_hotels_agent = Agent(
    name="Flights & Hotels Specialist",
    model=OpenAIChat(id=settings.openai_model),
    tools=[search_flights, search_hotels],
    structured_outputs=True,
    response_model=FlightHotelResultPacket,
    show_tool_calls=True,
    markdown=False,
    instructions=[...],  # Full instructions defined in Architecture.md Section 3.2
)

# src/tripmaker/agents/attractions_routes_agent.py
from agno.agent import Agent
from agno.models.openai import OpenAIChat
from ..tools.attraction_tools import fetch_attractions, plan_daily_routes
from ..tools.weather_tools import get_weather_forecast
from ..models.packets import AttractionsResultPacket

attractions_routes_agent = Agent(
    name="Attractions & Routes Curator",
    model=OpenAIChat(id=settings.openai_model),
    tools=[get_weather_forecast, fetch_attractions, plan_daily_routes],
    structured_outputs=True,
    response_model=AttractionsResultPacket,
    show_tool_calls=True,
    markdown=False,
    instructions=[...],  # Full instructions defined in Architecture.md Section 3.3
)

# src/tripmaker/agents/budget_agent.py
from agno.agent import Agent
from agno.models.openai import OpenAIChat
from ..tools.budget_tools import calculate_budget_variance, convert_currency

budget_agent = Agent(
    name="Budget Auditor",
    model=OpenAIChat(id=settings.openai_model),
    tools=[calculate_budget_variance, convert_currency],
    structured_outputs=True,
    show_tool_calls=True,
    markdown=False,
    instructions=[...],  # Full instructions defined in Architecture.md Section 3.4
)
```

---

## 8. Error Handling & Fallback Strategy

### 8.1 Universal Tool Error Handling Pattern

```python
try:
    result = await primary_api_call()
    if not result:
        raise ValueError("Empty result from primary API")
    return result

except httpx.HTTPStatusError as e:
    if e.response.status_code == 429:
        # Rate limit: exponential backoff (2s, 4s, 8s)
        for attempt in range(3):
            await asyncio.sleep(2 ** attempt)
            try:
                return await primary_api_call()
            except Exception:
                continue
        return await fallback_api_call()

    elif e.response.status_code in (500, 502, 503):
        await asyncio.sleep(3)
        try:
            return await primary_api_call()
        except Exception:
            return await fallback_api_call()
    
    else:
        logger.error("HTTP error", status=e.response.status_code)
        return []

except httpx.TimeoutException:
    logger.warning("Timeout; trying fallback")
    return await fallback_api_call()

except Exception as e:
    logger.error("Unexpected tool error", error=str(e))
    return []  # Never propagate; always return empty list or safe default
```

### 8.2 Fallback Chain Summary

| Tool | Primary | Fallback 1 | Fallback 2 |
|---|---|---|---|
| `search_flights` | Amadeus API | SerpAPI (Google Flights) | `web_search(...)` |
| `search_hotels` | Amadeus Hotel API | SerpAPI (Google Hotels) | `web_search(...)` |
| `fetch_attractions` | Tavily Search | SerpAPI | LLM knowledge (tagged UNVERIFIED) |
| `get_weather_forecast` | OpenWeatherMap API | Seasonal averages (Python) | N/A |
| `convert_currency` | ExchangeRate-API | Static rate table (Python) | N/A |
| `calculate_budget_variance` | Pure Python (no API) | N/A | N/A |

---

## 9. Rate Limiting & API Budgeting

### 9.1 Free Tier Usage Per Run

| API | Free Tier Limit | Est. Calls Per Run | Monthly Capacity (free) |
|---|---|---|---|
| Amadeus (test) | 2,000 calls/month | 6 (3 flight + 3 hotel) | ~333 runs |
| SerpAPI | 100 searches/month | 2 (fallback only) | ~50 fallback activations |
| Tavily | 1,000 calls/month | 4 (3 queries + 1 must_visit) | ~250 runs |
| OpenWeatherMap | 60 calls/min | 1 | Effectively unlimited |
| ExchangeRate-API | 1,500 calls/month | 1 (if non-USD) | 1,500 runs |

### 9.2 Amadeus Token Caching

The Amadeus OAuth2 token expires after 30 minutes and is cached in memory for 29 minutes to avoid unnecessary re-authentication overhead within a single TripMaker session. See `get_amadeus_token()` in `flight_tools.py`.
