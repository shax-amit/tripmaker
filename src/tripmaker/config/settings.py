"""Configuration settings for TripMaker (Tools_and_APIs.md §1.2).

All values are read from environment variables or a local ``.env`` file.
No credentials are hard-coded anywhere in the codebase.

Usage::

    from tripmaker.config.settings import get_settings
    settings = get_settings()

``Settings`` is created lazily (on first use) so that importing a module never fails
just because a key is missing, e.g. while running unit tests.
"""

from functools import lru_cache
from typing import Any

from pydantic import Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
        env_ignore_empty=True,  # AMADEUS_API_KEY= (empty) counts as "not set"
        populate_by_name=True,
    )

    # LLM
    openai_api_key: SecretStr = Field(..., alias="OPENAI_API_KEY")
    openai_model: str = Field(default="gpt-4o", alias="OPENAI_MODEL")
    anthropic_api_key: SecretStr | None = Field(default=None, alias="ANTHROPIC_API_KEY")

    # Flights & hotels.
    # Amadeus Self-Service was shut down on 2026-07-17 (PRD risk R-01), so its keys are optional;
    # when they are missing the flight/hotel tools go straight to the SerpAPI fallback.
    amadeus_api_key: SecretStr | None = Field(default=None, alias="AMADEUS_API_KEY")
    amadeus_api_secret: SecretStr | None = Field(default=None, alias="AMADEUS_API_SECRET")
    amadeus_base_url: str = Field(default="https://test.api.amadeus.com", alias="AMADEUS_BASE_URL")
    serpapi_key: SecretStr | None = Field(default=None, alias="SERPAPI_KEY")

    # Attractions, weather, currency
    tavily_api_key: SecretStr = Field(..., alias="TAVILY_API_KEY")
    openweathermap_api_key: SecretStr = Field(..., alias="OPENWEATHERMAP_API_KEY")
    exchangerate_api_key: SecretStr = Field(..., alias="EXCHANGERATE_API_KEY")

    # System
    log_level: str = Field(default="INFO", alias="LOG_LEVEL")
    max_replan_cycles: int = Field(default=3, ge=0, alias="MAX_REPLAN_CYCLES")
    default_contingency_pct: float = Field(default=0.10, ge=0.0, lt=1.0, alias="DEFAULT_CONTINGENCY_PCT")
    request_timeout_seconds: int = Field(default=30, gt=0, alias="REQUEST_TIMEOUT_SECONDS")
    max_retry_attempts: int = Field(default=3, ge=0, alias="MAX_RETRY_ATTEMPTS")

    @property
    def amadeus_enabled(self) -> bool:
        return bool(
            self.amadeus_api_key
            and self.amadeus_api_secret
            and self.amadeus_api_key.get_secret_value()
            and self.amadeus_api_secret.get_secret_value()
        )


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Return the process-wide settings (created on first call)."""
    return Settings()  # type: ignore[call-arg]  # values come from the environment


def __getattr__(name: str) -> Any:
    # Keeps `from tripmaker.config.settings import settings` (as in the docs) working, lazily.
    if name == "settings":
        return get_settings()
    raise AttributeError(name)
