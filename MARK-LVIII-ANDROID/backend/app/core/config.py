"""
app/core/config.py — Environment-driven configuration for MARK LVIII backend.

Replaces desktop config/api_keys.json reads so secrets live strictly in
server environment variables and never inside the Android APK.
"""
from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path

from dotenv import load_dotenv

load_dotenv()


def _split_origins(raw: str) -> list[str]:
    items = [item.strip() for item in (raw or "*").split(",") if item.strip()]
    return items or ["*"]


@dataclass(frozen=True)
class Settings:
    gemini_api_key: str = field(default_factory=lambda: os.getenv("GEMINI_API_KEY", "").strip())
    backend_auth_token: str = field(default_factory=lambda: os.getenv("BACKEND_AUTH_TOKEN", "").strip())
    assistant_name: str = field(default_factory=lambda: os.getenv("ASSISTANT_NAME", "Ninja").strip() or "Ninja")
    default_model: str = field(default_factory=lambda: os.getenv("DEFAULT_MODEL", "gemini-2.5-flash").strip())
    fast_model: str = field(default_factory=lambda: os.getenv("FAST_MODEL", "gemini-2.5-flash-lite").strip())
    allowed_origins: list[str] = field(default_factory=lambda: _split_origins(os.getenv("ALLOWED_ORIGINS", "*")))
    database_path: Path = field(default_factory=lambda: Path(os.getenv("DATABASE_PATH", "./data/mark_lviii.db")))
    operator_contact: str = field(default_factory=lambda: os.getenv("OPERATOR_CONTACT", "https://github.com/FatihMakes").strip())
    allow_unauthenticated_dev: bool = field(
        default_factory=lambda: os.getenv("ALLOW_UNAUTHENTICATED_DEV", "false").strip().lower() in ("1", "true", "yes")
    )
    request_timeout_ms: int = 20_000


settings = Settings()

AVAILABLE_MODELS: list[dict[str, str]] = [
    {
        "id": "gemini-2.5-flash",
        "label": "Gemini 2.5 Flash",
        "tier": "smart",
        "description": "Balanced reasoning, tool calling, and daily assistant tasks.",
    },
    {
        "id": "gemini-2.5-flash-lite",
        "label": "Gemini 2.5 Flash Lite",
        "tier": "fast",
        "description": "Fastest response time for brief answers and voice chats.",
    },
    {
        "id": "gemini-3-flash-preview",
        "label": "Gemini 3 Flash Preview",
        "tier": "smart",
        "description": "Next-generation Flash model for complex queries when available.",
    },
]
