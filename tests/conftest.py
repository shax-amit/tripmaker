"""Shared test fixtures: dummy keys, fresh settings and token cache for every test (PRD §11.5)."""

import pytest

from tripmaker.config.settings import get_settings
from tripmaker.tools import flight_tools

DUMMY_ENV = {
    "OPENAI_API_KEY": "test-openai",
    "TAVILY_API_KEY": "test-tavily",
    "OPENWEATHERMAP_API_KEY": "test-owm",
    "EXCHANGERATE_API_KEY": "test-fx",
    "AMADEUS_API_KEY": "test-amadeus-id",
    "AMADEUS_API_SECRET": "test-amadeus-secret",
    "SERPAPI_KEY": "test-serpapi",
}


@pytest.fixture(autouse=True)
def test_env(monkeypatch, tmp_path):
    """Isolate every test from the developer's real .env and keys."""
    monkeypatch.chdir(tmp_path)  # so a real .env in the project root is never read
    for key, value in DUMMY_ENV.items():
        monkeypatch.setenv(key, value)
    get_settings.cache_clear()
    flight_tools.reset_token_cache()
    yield
    get_settings.cache_clear()
    flight_tools.reset_token_cache()


@pytest.fixture
def no_amadeus(monkeypatch):
    monkeypatch.delenv("AMADEUS_API_KEY")
    monkeypatch.delenv("AMADEUS_API_SECRET")
    get_settings.cache_clear()
