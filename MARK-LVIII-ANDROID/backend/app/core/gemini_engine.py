"""
app/core/gemini_engine.py — Resilient Gemini API engine for FastAPI.

Preserves MARK LVIII core/gemini.py's cooldown ladder:
- 429 / RESOURCE_EXHAUSTED -> 5 minute cooldown
- 503 / 504 / unavailable  -> 30 minute cooldown
- 404 / 403 / gone         -> 6 hour cooldown
- invalid API key          -> never cools rungs (raises immediately)
Uses server-side GEMINI_API_KEY exclusively.
"""
from __future__ import annotations

import asyncio
import json
import threading
import time
from typing import Any

from google import genai
from google.genai import types as gtypes

from app.core.config import settings
from app.core.prompt import build_system_prompt
from app.memory.store import MemoryStore
from app.tools.registry import TOOL_DECLARATIONS, dispatch_tool

_COOLDOWN_429_S = 300
_COOLDOWN_503_S = 1800
_COOLDOWN_GONE_S = 21600

_cooldown_until: dict[str, float] = {}
_gone_models: set[str] = set()
_lock = threading.Lock()


def _is_key_error(msg: str) -> bool:
    low = msg.lower()
    return any(k in low for k in ("api key not valid", "api_key_invalid", "api key expired", "invalid api key"))


def _is_quota_error(msg: str) -> bool:
    return "429" in msg or "RESOURCE_EXHAUSTED" in msg


def _is_unavailable(msg: str) -> bool:
    low = msg.lower()
    return "503" in msg or "504" in msg or "unavailable" in low or "deadline_exceeded" in low


def _is_gone(msg: str) -> bool:
    low = msg.lower()
    return "404" in msg or "403" in msg or "not found" in low or "permission" in low


def _cooling(model: str) -> bool:
    with _lock:
        until = _cooldown_until.get(model, 0.0)
        if until and time.monotonic() < until:
            return True
        _cooldown_until.pop(model, None)
        _gone_models.discard(model)
        return False


def _cool(model: str, seconds: float) -> None:
    with _lock:
        _cooldown_until[model] = time.monotonic() + seconds
        if seconds >= _COOLDOWN_GONE_S:
            _gone_models.add(model)


def _ladder(preferred: str | None) -> list[str]:
    base = [settings.default_model, settings.fast_model, "gemini-2.5-flash", "gemini-2.5-flash-lite"]
    ordered: list[str] = []
    if preferred and preferred.strip():
        ordered.append(preferred.strip())
    for m in base:
        if m and m not in ordered:
            ordered.append(m)
    ready = [m for m in ordered if not _cooling(m)]
    if ready:
        return ready
    with _lock:
        passing = sorted((m for m in ordered if m not in _gone_models), key=lambda m: _cooldown_until.get(m, 0.0))
    return passing or ordered


def _build_client() -> genai.Client:
    if not settings.gemini_api_key:
        raise RuntimeError("GEMINI_API_KEY is not configured on the backend server.")
    return genai.Client(
        api_key=settings.gemini_api_key,
        http_options=gtypes.HttpOptions(timeout=settings.request_timeout_ms),
    )


def _build_tools() -> list[gtypes.Tool]:
    decls = [
        gtypes.FunctionDeclaration(
            name=t["name"],
            description=t["description"],
            parameters=t["parameters"],
        )
        for t in TOOL_DECLARATIONS
    ]
    return [gtypes.Tool(function_declarations=decls)]


async def run_chat_turn(
    store: MemoryStore,
    conversation_id: str,
    user_message: str,
    model: str | None = None,
    device_context: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Run one complete tool-calling chat turn and persist both messages in SQLite."""
    history_rows = store.get_messages(conversation_id, limit=24)
    store.add_message(conversation_id, "user", user_message)

    memory_block = store.format_memory_for_prompt()
    system_instruction = build_system_prompt(
        assistant_name=settings.assistant_name,
        memory_block=memory_block,
        device_context=device_context,
    )

    contents: list[gtypes.Content] = []
    for row in history_rows[-16:]:
        role = "model" if row["role"] == "assistant" else "user"
        contents.append(gtypes.Content(role=role, parts=[gtypes.Part.from_text(text=row["content"])]))
    contents.append(gtypes.Content(role="user", parts=[gtypes.Part.from_text(text=user_message)]))

    client = _build_client()
    tools = _build_tools()
    tool_events: list[dict[str, Any]] = []
    action_requests: list[dict[str, Any]] = []
    last_error: str | None = None

    for candidate in _ladder(model):
        try:
            config = gtypes.GenerateContentConfig(
                system_instruction=system_instruction,
                tools=tools,
                temperature=0.5,
            )
            working_contents = list(contents)
            final_text = ""

            # Up to 3 tool-execution rounds per user turn
            for _round in range(3):
                response = await asyncio.to_thread(
                    client.models.generate_content,
                    model=candidate,
                    contents=working_contents,
                    config=config,
                )
                cand = (response.candidates or [None])[0]
                if not cand or not cand.content:
                    break
                parts = cand.content.parts or []
                fn_calls = [p.function_call for p in parts if getattr(p, "function_call", None)]
                if not fn_calls:
                    final_text = (response.text or "").strip()
                    break

                working_contents.append(cand.content)
                result_parts: list[gtypes.Part] = []
                for call in fn_calls:
                    call_args = dict(call.args or {})
                    result_str = await dispatch_tool(call.name, call_args, store, action_requests)
                    tool_events.append({"tool": call.name, "args": call_args, "result": result_str[:300]})
                    result_parts.append(
                        gtypes.Part.from_function_response(name=call.name, response={"result": result_str})
                    )
                working_contents.append(gtypes.Content(role="user", parts=result_parts))
            else:
                final_text = "I completed the tool calls above, but reached the step limit before summarizing."

            if not final_text:
                final_text = "I received an empty response from the model. Please try rephrasing."

            msg = store.add_message(
                conversation_id=conversation_id,
                role="assistant",
                content=final_text,
                model=candidate,
                tool_events_json=json.dumps(tool_events) if tool_events else None,
                action_requests_json=json.dumps(action_requests) if action_requests else None,
            )
            return {
                "conversation_id": conversation_id,
                "message_id": msg["id"],
                "reply": final_text,
                "model": candidate,
                "tool_events": tool_events,
                "action_requests": action_requests,
                "created_at": msg["created_at"],
            }
        except Exception as exc:
            err = str(exc)
            last_error = f"{candidate}: {err[:220]}"
            if _is_key_error(err):
                raise RuntimeError("The server GEMINI_API_KEY was rejected by Google AI.") from exc
            if _is_quota_error(err):
                _cool(candidate, _COOLDOWN_429_S)
            elif _is_gone(err):
                _cool(candidate, _COOLDOWN_GONE_S)
            elif _is_unavailable(err):
                _cool(candidate, _COOLDOWN_503_S)

    raise RuntimeError(last_error or "All configured Gemini models failed to respond.")
