"""Configuration settings for TripMaker using pydantic-settings.

All environment variables are loaded from a .env file (or the system environment).
Defaults are provided where appropriate to allow development without all optional keys.
"""

from typing import Optional

from pydantic import BaseSettings, Field


class Settings(BaseSettings):
    # Core provider keys
    openai_api_key: str = Field(..., env="OPENAI_API_KEY")
    openai_model: str = Field("gpt-4o", env="OPENAI_MODEL")
    anthropic_api_key: Optional[str] = Field(None, env="ANTHROPIC_API_KEY")

    amadeus_api_key: str = Field(..., env="AMADEUS_API_KEY")
    amadeus_api_secret: str = Field(..., env="AMADEUS_API_SECRET")

    serpapi_key: Optional[str] = Field(None, env="SERPAPI_KEY")
    tavily_api_key: str = Field(..., env="TAVILY_API_KEY")
    openweathermap_api_key: str = Field(..., env="OPENWEATHERMAP_API_KEY")
    exchangerate_api_key: str = Field(..., env="EXCHANGERATE_API_KEY")

    # Operational settings
    log_level: str = Field("INFO", env="LOG_LEVEL")
    max_replan_cycles: int = Field(3, env="MAX_REPLAN_CYCLES")
    default_contingency_pct: float = Field(0.1, env="DEFAULT_CONTINGENCY_PCT")
    request_timeout_seconds: int = Field(30, env="REQUEST_TIMEOUT_SECONDS")
    max_retry_attempts: int = Field(3, env="MAX_RETRY_ATTEMPTS")

    class Config:
        env_file = ".env"
        env_file_encoding = "utf-8"

    def __repr__(self) -> str:  # pragma: no cover
        # Hide secret values in representation
        hidden = {
            "openai_api_key": "***",
            "anthropic_api_key": "***" if self.anthropic_api_key else None,
            "amadeus_api_key": "***",
            "amadeus_api_secret": "***",
            "serpapi_key": "***" if self.serpapi_key else None,
            "tavily_api_key": "***",
            "openweathermap_api_key": "***",
            "exchangerate_api_key": "***",
        }
        data = self.dict()
        data.update(hidden)
        return f"Settings({data})"
