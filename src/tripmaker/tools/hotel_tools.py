"""Hotel search tools (Tools_and_APIs.md §2.2).

Primary source: Amadeus Hotel Search v3 (only if Amadeus keys are configured).
Ranking: 60% price efficiency + 40% proximity to the city centre. Tools never raise.
"""

from datetime import date
from typing import Any

import httpx
import structlog

from ..config.settings import get_settings
from ..models.flights import Coordinates
from ..models.hotels import HotelOption
from ..models.user_preferences import AccommodationPreference, BudgetStyle
from .flight_tools import get_amadeus_token

logger = structlog.get_logger()

# Allowed star range (inclusive) per budget style (PRD FR-003).
BUDGET_STAR_MAP: dict[BudgetStyle, tuple[int, int]] = {
    BudgetStyle.BACKPACKER: (1, 2),
    BudgetStyle.MID_RANGE: (3, 3),
    BudgetStyle.LUXURY: (4, 5),
    BudgetStyle.ULTRA_LUXURY: (5, 5),
}

# Used until real geocoding is added (v1.1): Amadeus results are already filtered by city.
DEFAULT_DISTANCE_TO_CENTER_KM = 2.0


async def search_hotels(
    destination: str,
    check_in_date: date,
    check_out_date: date,
    num_guests: int,
    budget_style: BudgetStyle = BudgetStyle.MID_RANGE,
    accommodation_preference: AccommodationPreference | None = None,
    max_distance_km_center: float = 5.0,
    max_nightly_rate_usd: float | None = None,
) -> list[HotelOption]:
    """Search hotels and return up to 3 options ranked by value; the best has ``is_recommended=True``.

    ``max_nightly_rate_usd`` is set by the orchestrator during budget replanning.
    Never raises; returns ``[]`` on failure or when no provider is configured.
    """
    settings = get_settings()
    budget_style = BudgetStyle(budget_style)
    num_nights = (check_out_date - check_in_date).days
    if num_nights < 1:
        logger.error("search_hotels: check-out must be after check-in")
        return []
    if not settings.amadeus_enabled:
        # TODO(R-01): SerpAPI Google Hotels provider.
        logger.warning("search_hotels: no hotel provider configured")
        return []

    min_stars, max_stars = BUDGET_STAR_MAP[budget_style]
    params: dict[str, Any] = {
        "cityCode": destination.upper()[:3],
        "checkInDate": check_in_date.isoformat(),
        "checkOutDate": check_out_date.isoformat(),
        "adults": num_guests,
        "ratings": ",".join(str(s) for s in range(min_stars, max_stars + 1)),
        "currency": "USD",
        "bestRateOnly": "true",
    }
    try:
        token = await get_amadeus_token()
        async with httpx.AsyncClient(timeout=settings.request_timeout_seconds) as client:
            response = await client.get(
                f"{settings.amadeus_base_url}/v3/shopping/hotel-offers",
                headers={"Authorization": f"Bearer {token}"},
                params=params,
            )
            response.raise_for_status()
            data = response.json()
    except Exception as e:
        logger.error("search_hotels: provider failed", error=str(e))
        return []

    hotels: list[HotelOption] = []
    for raw in data.get("data", []):
        try:
            parsed = _parse_amadeus_hotel(raw, check_in_date, check_out_date, num_nights, accommodation_preference)
        except Exception as e:
            logger.error("search_hotels: parse error", error=str(e))
            continue
        if parsed is None:
            continue
        if not (min_stars <= parsed.star_rating <= max_stars):
            continue
        if parsed.distance_to_center_km > max_distance_km_center:
            continue
        if max_nightly_rate_usd is not None and parsed.nightly_rate_usd > max_nightly_rate_usd:
            continue
        hotels.append(parsed)

    ranked = _rank_hotel_options(hotels)[:3]
    for i, h in enumerate(ranked):
        h.is_recommended = i == 0
    logger.info("search_hotels: OK", count=len(ranked), destination=destination)
    return ranked


def _parse_amadeus_hotel(
    raw: dict[str, Any],
    check_in: date,
    check_out: date,
    num_nights: int,
    accommodation_preference: AccommodationPreference | None = None,
) -> HotelOption | None:
    """Parse one Amadeus hotel-offers item into a ``HotelOption`` (``None`` if it has no offer)."""
    info = raw.get("hotel", {})
    offers = raw.get("offers", [])
    if not offers:
        return None
    price = offers[0].get("price", {})
    total_price = float(price.get("grandTotal", price.get("total", 0)))

    lat = info.get("latitude", info.get("geoCode", {}).get("latitude", 0))
    lon = info.get("longitude", info.get("geoCode", {}).get("longitude", 0))
    try:
        stars = float(info.get("rating", 3))
    except (TypeError, ValueError):
        stars = 3.0

    return HotelOption(
        name=info.get("name", "Unknown hotel"),
        address=(info.get("address", {}).get("lines") or [""])[0],
        coordinates=Coordinates(lat=float(lat), lon=float(lon)),
        star_rating=stars,
        nightly_rate_usd=round(total_price / max(num_nights, 1), 2),
        total_cost_usd=total_price,
        check_in_date=check_in,
        check_out_date=check_out,
        num_nights=num_nights,
        accommodation_type=accommodation_preference or AccommodationPreference.HOTEL,
        amenities=info.get("amenities", [])[:10],
        distance_to_center_km=float(info.get("distance", {}).get("value", DEFAULT_DISTANCE_TO_CENTER_KM)),
        source="amadeus",
    )


def _rank_hotel_options(hotels: list[HotelOption]) -> list[HotelOption]:
    """Rank hotels: 60% price efficiency + 40% proximity to centre (lower score is better)."""
    if not hotels:
        return []
    prices = [h.nightly_rate_usd for h in hotels]
    dists = [h.distance_to_center_km for h in hotels]
    min_p, max_p = min(prices), max(prices)
    min_d, max_d = min(dists), max(dists)

    def score(h: HotelOption) -> float:
        np_ = (h.nightly_rate_usd - min_p) / (max_p - min_p + 0.01)
        nd_ = (h.distance_to_center_km - min_d) / (max_d - min_d + 0.01)
        return 0.6 * np_ + 0.4 * nd_

    return sorted(hotels, key=lambda h: (score(h), h.nightly_rate_usd))
