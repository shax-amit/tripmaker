"""Tests for Settings (Tasks_and_Roadmap.md Milestone 1.2)."""

import pytest
from pydantic import ValidationError

from tripmaker.config import settings as settings_module
from tripmaker.config.settings import Settings, get_settings


def test_settings_load_from_environment():
    s = get_settings()
    assert s.openai_model == "gpt-4o"
    assert s.default_contingency_pct == 0.10
    assert s.amadeus_enabled is True
    assert s.openai_api_key.get_secret_value() == "test-openai"


def test_secrets_are_hidden_in_repr():
    assert "test-openai" not in repr(get_settings())


def test_lazy_module_attribute():
    assert settings_module.settings is get_settings()
    with pytest.raises(AttributeError):
        settings_module.does_not_exist  # noqa: B018


def test_amadeus_is_optional(no_amadeus):
    assert get_settings().amadeus_enabled is False


def test_missing_required_key_fails(monkeypatch):
    monkeypatch.delenv("OPENAI_API_KEY")
    with pytest.raises(ValidationError):
        Settings()


def test_invalid_contingency_rejected(monkeypatch):
    monkeypatch.setenv("DEFAULT_CONTINGENCY_PCT", "1.5")
    with pytest.raises(ValidationError):
        Settings()
