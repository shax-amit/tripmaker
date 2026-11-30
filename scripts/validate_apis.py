"""Validate external API connectivity for TripMaker.

This script loads the configuration via :class:`tripmaker.config.settings.Settings`
and performs lightweight health‑checks against each configured provider.
Missing or invalid keys result in a non‑fatal warning – the script continues
so developers can run it even when only a subset of services are available.
"""

import sys
from typing import List, Tuple

from rich.console import Console
from rich.table import Table

# Import settings – will automatically read .env if present
from tripmaker.config.settings import Settings, get_settings

console = Console()


def ping_openai(settings: Settings) -> Tuple[bool, str]:
    """Check OpenAI API key validity via a lightweight request.

    Returns (status, message).
    """
    try:
        import openai

        # Listing models is free and proves the key works.
        client = openai.OpenAI(api_key=settings.openai_api_key.get_secret_value())
        client.models.list()
        return True, "OK"
    except Exception as exc:  # pragma: no cover – network errors are environment‑specific
        return False, str(exc)


def ping_tavily(settings: Settings) -> Tuple[bool, str]:
    try:
        import httpx

        resp = httpx.post(
            "https://api.tavily.com/search",
            headers={"Authorization": f"Bearer {settings.tavily_api_key.get_secret_value()}"},
            json={"query": "test", "max_results": 1},
            timeout=10,
        )
        if resp.status_code == 200:
            return True, "OK"
        return False, f"Status {resp.status_code}"
    except Exception as exc:
        return False, str(exc)


def ping_openweathermap(settings: Settings) -> Tuple[bool, str]:
    try:
        import httpx

        resp = httpx.get(
            "https://api.openweathermap.org/data/2.5/weather",
            params={"q": "London", "appid": settings.openweathermap_api_key.get_secret_value()},
            timeout=5,
        )
        return resp.status_code == 200, "OK" if resp.status_code == 200 else f"{resp.status_code}"
    except Exception as exc:
        return False, str(exc)


def ping_amadeus(settings: Settings) -> Tuple[bool, str]:
    try:
        import httpx

        assert settings.amadeus_api_key and settings.amadeus_api_secret
        # OAuth token endpoint – client credentials grant
        token_resp = httpx.post(
            f"{settings.amadeus_base_url}/v1/security/oauth2/token",
            data={
                "grant_type": "client_credentials",
                "client_id": settings.amadeus_api_key.get_secret_value(),
                "client_secret": settings.amadeus_api_secret.get_secret_value(),
            },
            timeout=5,
        )
        if token_resp.status_code != 200:
            return False, f"Token {token_resp.status_code}"
        token = token_resp.json().get("access_token")
        # Ping a cheap endpoint – airport nearest to a location
        test_resp = httpx.get(
            f"{settings.amadeus_base_url}/v1/reference-data/locations/airports",
            params={"keyword": "JFK", "page[limit]": 1},
            headers={"Authorization": f"Bearer {token}"},
            timeout=5,
        )
        return test_resp.status_code == 200, "OK" if test_resp.status_code == 200 else f"{test_resp.status_code}"
    except Exception as exc:
        return False, str(exc)


def ping_serpapi(settings: Settings) -> Tuple[bool, str]:
    try:
        import httpx

        resp = httpx.get(
            "https://serpapi.com/search",
            params={
                "engine": "google",
                "q": "test",
                "api_key": settings.serpapi_key.get_secret_value() if settings.serpapi_key else "",
            },
            timeout=5,
        )
        return resp.status_code == 200, "OK" if resp.status_code == 200 else f"{resp.status_code}"
    except Exception as exc:
        return False, str(exc)


def ping_exchangerate(settings: Settings) -> Tuple[bool, str]:
    try:
        import httpx

        resp = httpx.get(
            f"https://v6.exchangerate-api.com/v6/{settings.exchangerate_api_key.get_secret_value()}/pair/USD/EUR",
            timeout=5,
        )
        return resp.status_code == 200, "OK" if resp.status_code == 200 else f"{resp.status_code}"
    except Exception as exc:
        return False, str(exc)


def main() -> int:
    settings: Settings = get_settings()
    checks: List[Tuple[str, bool, str]] = []

    # Mandatory services – failures are fatal
    ok, msg = ping_openai(settings)
    checks.append(("OpenAI", ok, msg))
    ok, msg = ping_tavily(settings)
    checks.append(("Tavily", ok, msg))
    ok, msg = ping_openweathermap(settings)
    checks.append(("OpenWeatherMap", ok, msg))
    ok, msg = ping_exchangerate(settings)
    checks.append(("ExchangeRate-API", ok, msg))
    if settings.serpapi_key:
        ok, msg = ping_serpapi(settings)
        checks.append(("SerpAPI (flights/hotels)", ok, msg))
    else:
        checks.append(("SerpAPI (flights/hotels)", False, "Missing SERPAPI_KEY"))

    # Optional services – warn only
    if settings.amadeus_enabled:
        ok, msg = ping_amadeus(settings)
        checks.append(("Amadeus (optional, Self-Service retired 2026-07)", ok, msg))
    else:
        checks.append(("Amadeus (optional, Self-Service retired 2026-07)", False, "[⚠️ Skipped / Missing key]"))

    if settings.anthropic_api_key:
        # Simple health: call Claude model list (no cost)
        try:
            import anthropic

            client = anthropic.Anthropic(api_key=settings.anthropic_api_key.get_secret_value())
            client.models.list(limit=1)
            checks.append(("Anthropic (optional)", True, "OK"))
        except Exception as e:
            checks.append(("Anthropic (optional)", False, str(e)))
    else:
        checks.append(("Anthropic (optional)", False, "[⚠️ Skipped / Missing key]"))

    # Render table
    table = Table(title="TripMaker API Connectivity Check")
    table.add_column("Provider")
    table.add_column("Status", justify="center")
    table.add_column("Message")
    for name, ok, msg in checks:
        status = "✅" if ok else "❌"
        table.add_row(name, status, msg)
    console.print(table)

    # Return non‑zero if any mandatory check failed
    mandatory_failed = any(not ok for name, ok, _ in checks if "optional" not in name.lower())
    return 1 if mandatory_failed else 0


if __name__ == "__main__":
    sys.exit(main())
