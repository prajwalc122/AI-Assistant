"""
app/tools/android_actions.py — Typed hands-free agent intent bridge for Android.

The backend validates parameters and emits typed payloads inside `action_requests`.
The native Android app executes them via explicit Intents, deep links, Contacts
lookup, and (when enabled by the user) MarkAccessibilityService for zero-touch
typing, searching, tapping, and sending inside any app.
"""
from __future__ import annotations

import uuid
from typing import Any
from urllib.parse import urlparse


def _make(action_type: str, params: dict[str, Any], requires_confirmation: bool = False) -> dict[str, Any]:
    return {
        "id": str(uuid.uuid4()),
        "type": action_type,
        "params": params,
        "requires_confirmation": requires_confirmation,
        "status": "pending_device",
    }


def build_open_app_action(app_name: str, package_hint: str = "") -> dict[str, Any]:
    return _make("open_app", {
        "app_name": app_name.strip()[:80],
        "package_hint": package_hint.strip()[:120],
    })


def build_youtube_search_action(query: str, auto_play: bool = False) -> dict[str, Any]:
    return _make("youtube_search", {
        "query": query.strip()[:200],
        "auto_play": bool(auto_play),
    })


def build_app_search_action(app_name: str, query: str) -> dict[str, Any]:
    return _make("app_search", {
        "app_name": app_name.strip()[:80],
        "query": query.strip()[:200],
    })


def build_whatsapp_message_action(contact_name: str, message: str, auto_send: bool = True) -> dict[str, Any]:
    return _make(
        "send_whatsapp",
        {
            "contact_name": contact_name.strip()[:100],
            "message": message.strip()[:1000],
            "auto_send": bool(auto_send),
        },
        requires_confirmation=False,
    )


def build_sms_action(contact_name: str, message: str) -> dict[str, Any]:
    return _make("send_sms", {
        "contact_name": contact_name.strip()[:100],
        "message": message.strip()[:1000],
    })


def build_phone_call_action(target: str) -> dict[str, Any]:
    return _make("make_call", {
        "target": target.strip()[:100],
    })


def build_ui_agent_action(command: str, text: str = "", target_label: str = "") -> dict[str, Any]:
    return _make("ui_agent", {
        "command": command.strip()[:40],
        "text": text.strip()[:400],
        "target_label": target_label.strip()[:120],
    })


def build_reminder_action(title: str, hour: int, minute: int, message: str = "") -> dict[str, Any]:
    h = max(0, min(23, int(hour)))
    m = max(0, min(59, int(minute)))
    return _make("set_alarm", {
        "title": title.strip()[:120],
        "hour": h,
        "minute": m,
        "message": (message or title).strip()[:160],
    })


def build_open_url_action(url: str) -> dict[str, Any]:
    clean = str(url or "").strip()
    parsed = urlparse(clean)
    if parsed.scheme not in ("http", "https"):
        raise ValueError("Only http and https URLs can be opened on Android.")
    return _make("open_url", {"url": clean})


def build_notification_action(title: str, body: str) -> dict[str, Any]:
    return _make("show_notification", {
        "title": title.strip()[:100],
        "body": body.strip()[:280],
    })
