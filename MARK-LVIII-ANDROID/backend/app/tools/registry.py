"""
app/tools/registry.py — Gemini function declarations and hands-free Android dispatcher.
"""
from __future__ import annotations

from typing import Any

from app.core import outcome
from app.memory.store import MemoryStore
from app.tools import android_actions, fetch_page, weather, web_search


TOOL_DECLARATIONS: list[dict[str, Any]] = [
    {
        "name": "weather_report",
        "description": "Fetch real weather forecast for a city using MET Norway + OpenStreetMap.",
        "parameters": {
            "type": "object",
            "properties": {
                "city": {"type": "string", "description": "City name"},
                "time": {"type": "string", "description": "Period such as now, today, or tomorrow"},
            },
            "required": [],
        },
    },
    {
        "name": "web_search",
        "description": "Search the public web for recent facts, news, or information.",
        "parameters": {
            "type": "object",
            "properties": {
                "query": {"type": "string", "description": "Search query"},
                "max_results": {"type": "integer", "description": "Max results (1-8)"},
            },
            "required": ["query"],
        },
    },
    {
        "name": "fetch_page",
        "description": "Fetch and read the text of a public http/https webpage (SSRF-guarded).",
        "parameters": {
            "type": "object",
            "properties": {
                "url": {"type": "string", "description": "Public http or https URL"},
            },
            "required": ["url"],
        },
    },
    {
        "name": "save_memory",
        "description": "Save a persistent personal fact or preference about the user.",
        "parameters": {
            "type": "object",
            "properties": {
                "category": {
                    "type": "string",
                    "enum": ["identity", "preferences", "projects", "relationships", "wishes", "notes"],
                },
                "key": {"type": "string", "description": "Short snake_case key"},
                "value": {"type": "string", "description": "Concise fact to remember"},
            },
            "required": ["category", "key", "value"],
        },
    },
    {
        "name": "recall_memory",
        "description": "Search persistent user memory by keyword when a fact is not shown in the prompt.",
        "parameters": {
            "type": "object",
            "properties": {
                "query": {"type": "string", "description": "Keyword to search (empty string returns recent items)"},
            },
            "required": [],
        },
    },
    {
        "name": "youtube_search_and_play",
        "description": "Open the YouTube Android app, type the search query, submit search, and optionally auto-play the first result using Accessibility Service.",
        "parameters": {
            "type": "object",
            "properties": {
                "query": {"type": "string", "description": "Video search query, e.g. kids video"},
                "auto_play": {"type": "boolean", "description": "True if user asked to play a video automatically"},
            },
            "required": ["query"],
        },
    },
    {
        "name": "search_inside_app",
        "description": "Open any installed Android app (Spotify, Instagram, Amazon, Flipkart, Maps, Chrome, Play Store, etc.), type the query, and run search hands-free.",
        "parameters": {
            "type": "object",
            "properties": {
                "app_name": {"type": "string", "description": "App name, e.g. Spotify, Amazon, Instagram, Maps"},
                "query": {"type": "string", "description": "Text to type and search inside that app"},
            },
            "required": ["app_name", "query"],
        },
    },
    {
        "name": "send_whatsapp_message",
        "description": "Send a WhatsApp message to a contact name or phone number hands-free on Android (resolves phone number from Contacts and taps Send when Accessibility Service is enabled).",
        "parameters": {
            "type": "object",
            "properties": {
                "contact_name": {"type": "string", "description": "Contact name or phone number"},
                "message": {"type": "string", "description": "Message text to send"},
                "auto_send": {"type": "boolean", "description": "True to tap Send automatically via Accessibility Service"},
            },
            "required": ["contact_name", "message"],
        },
    },
    {
        "name": "send_sms_message",
        "description": "Open Android SMS composer pre-filled for a contact name or phone number.",
        "parameters": {
            "type": "object",
            "properties": {
                "contact_name": {"type": "string", "description": "Contact name or phone number"},
                "message": {"type": "string", "description": "SMS body"},
            },
            "required": ["contact_name", "message"],
        },
    },
    {
        "name": "call_contact",
        "description": "Call a contact name or phone number on Android.",
        "parameters": {
            "type": "object",
            "properties": {
                "target": {"type": "string", "description": "Contact name or phone number"},
            },
            "required": ["target"],
        },
    },
    {
        "name": "phone_ui_action",
        "description": "Perform a hands-free screen control action via Android Accessibility Service (click a visible button by text, type text into focused input, scroll, home, back, recents, notifications).",
        "parameters": {
            "type": "object",
            "properties": {
                "command": {
                    "type": "string",
                    "enum": ["click_text", "type_text", "press_enter", "scroll_down", "scroll_up", "go_home", "go_back", "open_recents", "open_notifications"],
                },
                "text": {"type": "string", "description": "Text to type when command is type_text"},
                "target_label": {"type": "string", "description": "Visible button/label text when command is click_text"},
            },
            "required": ["command"],
        },
    },
    {
        "name": "open_android_app",
        "description": "Launch an installed Android app via explicit Intent.",
        "parameters": {
            "type": "object",
            "properties": {
                "app_name": {"type": "string", "description": "Human-readable app name, e.g. Camera, Maps, Spotify"},
                "package_hint": {"type": "string", "description": "Optional Android package ID hint"},
            },
            "required": ["app_name"],
        },
    },
    {
        "name": "set_android_alarm",
        "description": "Request the Android Clock app to set an alarm or timed reminder via AlarmClock Intent.",
        "parameters": {
            "type": "object",
            "properties": {
                "title": {"type": "string", "description": "Alarm label"},
                "hour": {"type": "integer", "description": "Hour in 24h format (0-23)"},
                "minute": {"type": "integer", "description": "Minute (0-59)"},
            },
            "required": ["title", "hour", "minute"],
        },
    },
    {
        "name": "open_url_on_phone",
        "description": "Request the Android browser to open a public http/https link.",
        "parameters": {
            "type": "object",
            "properties": {"url": {"type": "string", "description": "Full http or https URL"}},
            "required": ["url"],
        },
    },
]


async def dispatch_tool(
    name: str,
    args: dict[str, Any],
    store: MemoryStore,
    action_requests: list[dict[str, Any]],
) -> str:
    """Execute one server-side tool or queue a typed Android agent action."""
    if name == "weather_report":
        city = str(args.get("city") or "").strip()
        if not city:
            mem = store.load_memory_dict()
            city = (mem.get("identity", {}).get("city") or {}).get("value", "")
        if not city:
            return outcome.ask("weather_report", "Which city do you want the weather for?")
        try:
            return await weather.get_weather_facts(city, str(args.get("time") or "now"))
        except Exception as exc:
            return outcome.failed("weather_report", f"Could not fetch weather for {city} ({exc}).")

    if name == "web_search":
        return await web_search.web_search(str(args.get("query") or ""), int(args.get("max_results") or 5))

    if name == "fetch_page":
        return await fetch_page.fetch_page(str(args.get("url") or ""))

    if name == "save_memory":
        try:
            saved = store.remember(
                key=str(args.get("key") or ""),
                value=str(args.get("value") or ""),
                category=str(args.get("category") or "notes"),
            )
            return outcome.done("save_memory", category=saved["category"], key=saved["key"], value=saved["value"])
        except Exception as exc:
            return outcome.failed("save_memory", str(exc))

    if name == "recall_memory":
        return store.search_memory(str(args.get("query") or ""))

    if name == "youtube_search_and_play":
        query = str(args.get("query") or "").strip()
        if not query:
            return outcome.ask("youtube_search_and_play", "What should I search on YouTube?")
        auto_play = bool(args.get("auto_play", False))
        action_requests.append(android_actions.build_youtube_search_action(query, auto_play=auto_play))
        return outcome.started("youtube_search_and_play", query=query, auto_play=str(auto_play))

    if name == "search_inside_app":
        app_name = str(args.get("app_name") or "").strip()
        query = str(args.get("query") or "").strip()
        if not app_name or not query:
            return outcome.ask("search_inside_app", "Which app and what text should I search?")
        action_requests.append(android_actions.build_app_search_action(app_name, query))
        return outcome.started("search_inside_app", app_name=app_name, query=query)

    if name == "send_whatsapp_message":
        contact = str(args.get("contact_name") or "").strip()
        msg = str(args.get("message") or "").strip()
        if not contact or not msg:
            return outcome.ask("send_whatsapp_message", "Who should I message and what should I say?")
        auto_send = bool(args.get("auto_send", True))
        action_requests.append(android_actions.build_whatsapp_message_action(contact, msg, auto_send=auto_send))
        return outcome.started("send_whatsapp_message", contact=contact, auto_send=str(auto_send))

    if name == "send_sms_message":
        contact = str(args.get("contact_name") or "").strip()
        msg = str(args.get("message") or "").strip()
        if not contact or not msg:
            return outcome.ask("send_sms_message", "Who should I text and what should I write?")
        action_requests.append(android_actions.build_sms_action(contact, msg))
        return outcome.started("send_sms_message", contact=contact)

    if name == "call_contact":
        target = str(args.get("target") or "").strip()
        if not target:
            return outcome.ask("call_contact", "Who would you like to call?")
        action_requests.append(android_actions.build_phone_call_action(target))
        return outcome.started("call_contact", target=target)

    if name == "phone_ui_action":
        cmd = str(args.get("command") or "").strip()
        if not cmd:
            return outcome.failed("phone_ui_action", "Command is required.")
        action_requests.append(android_actions.build_ui_agent_action(
            cmd,
            text=str(args.get("text") or ""),
            target_label=str(args.get("target_label") or ""),
        ))
        return outcome.started("phone_ui_action", command=cmd)

    if name == "open_android_app":
        app_name = str(args.get("app_name") or "").strip()
        if not app_name:
            return outcome.ask("open_android_app", "Which app should I ask Android to open?")
        action_requests.append(android_actions.build_open_app_action(app_name, str(args.get("package_hint") or "")))
        return outcome.started("open_android_app", app_name=app_name, target="android_intent")

    if name == "set_android_alarm":
        title = str(args.get("title") or "Reminder").strip()
        try:
            hour = int(args["hour"])
            minute = int(args["minute"])
        except Exception:
            return outcome.failed("set_android_alarm", "Valid 24-hour hour and minute integers are required.")
        action_requests.append(android_actions.build_reminder_action(title, hour, minute))
        return outcome.started("set_android_alarm", title=title, time=f"{hour:02d}:{minute:02d}")

    if name == "open_url_on_phone":
        try:
            action_requests.append(android_actions.build_open_url_action(str(args.get("url") or "")))
            return outcome.started("open_url_on_phone", url=str(args.get("url") or ""))
        except Exception as exc:
            return outcome.failed("open_url_on_phone", str(exc))

    return outcome.failed(name, "Unknown tool.")
