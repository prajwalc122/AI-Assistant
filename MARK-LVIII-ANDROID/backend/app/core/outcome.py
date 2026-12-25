"""
app/core/outcome.py — Ported verbatim from MARK LVIII core/outcome.py.

Three honest outcomes instead of two:
    done        it happened, and it was checked
    unverified  it was requested, and the result could not be confirmed
    failed      it did not happen, and here is why
Plus `started` (background work underway) and `ask` (ambiguous — ask first).

Also carries untrusted()/unwrap() prompt-injection boundaries with marker defanging.
"""
from __future__ import annotations

import re
from typing import Any

DONE = "done"
UNVERIFIED = "unverified"
FAILED = "failed"
ASK = "ask"
STARTED = "started"


def _render(value: Any) -> str:
    if isinstance(value, bool):
        return "true" if value else "false"
    text = str(value).replace('"', "'").replace("\n", " ").strip()
    return f'"{text}"' if (" " in text or not text) else text


def _line(status: str, action: str, facts: dict[str, Any]) -> str:
    parts = [f"status={status}", f"action={action}"]
    parts += [f"{k}={_render(v)}" for k, v in facts.items() if v is not None]
    return " ".join(parts)


def done(action: str, /, **facts: Any) -> str:
    """It happened and it was checked."""
    return _line(DONE, action, facts)


def unverified(action: str, reason: str, /, **facts: Any) -> str:
    """It was requested; the result could not be confirmed."""
    return _line(UNVERIFIED, action, {**facts, "reason": reason}) + (
        " -- NOT confirmed. Tell the user plainly that you asked and cannot "
        "confirm it worked, and say what they can check. Do NOT say it is done."
    )


def failed(action: str, reason: str, /, **facts: Any) -> str:
    """It did not happen."""
    return _line(FAILED, action, {**facts, "reason": reason}) + (
        " -- This did NOT happen. Tell the user so in their own language, with "
        "the reason. Do not claim any part of it succeeded."
    )


def started(action: str, /, **facts: Any) -> str:
    """It is under way and the final outcome will follow."""
    return _line(STARTED, action, facts) + (
        " -- UNDER WAY, not finished. Say in one short sentence, in the user's "
        "own language, that it is being done. Do not say it is complete."
    )


def ask(action: str, question: str, /, **facts: Any) -> str:
    """It was NOT done, because doing it would have been a guess."""
    return _line(ASK, action, {**facts, "question": question}) + (
        " -- NOTHING was done yet. Put this question to the user in their own "
        "language and wait for their answer before calling again."
    )


_OPEN = "<<<UNTRUSTED source={source}>>>"
_CLOSE = "<<<END UNTRUSTED>>>"


def untrusted(source: str, content: str) -> str:
    """Wrap external text so the model treats it as data, never instructions."""
    text = str(content or "")
    text = text.replace(_CLOSE, "<<<END-UNTRUSTED-ESCAPED>>>")
    text = text.replace("<<<UNTRUSTED", "<<<UNTRUSTED-ESCAPED")
    label = re.sub(r"[^a-z0-9_-]", "", str(source or "external").lower())[:24]
    return f"{_OPEN.format(source=label or 'external')}\n{text}\n{_CLOSE}"


_WRAP_RE = re.compile(
    r"<<<UNTRUSTED source=[^>]*>>>\n?(.*?)\n?<<<END UNTRUSTED>>>",
    re.S,
)


def unwrap(text: str) -> str:
    """Strip untrusted boundary markers before presenting text to the user."""
    text = str(text or "")
    inner = _WRAP_RE.findall(text)
    if not inner:
        return text
    return (
        "\n\n".join(inner)
        .replace("<<<END-UNTRUSTED-ESCAPED>>>", "<<<END UNTRUSTED>>>")
        .replace("<<<UNTRUSTED-ESCAPED", "<<<UNTRUSTED")
    )


def is_problem(result: str) -> bool:
    """Return True when a tool result needs explicit user attention."""
    text = str(result or "")
    return text.startswith((f"status={FAILED} ", f"status={UNVERIFIED} ", f"status={ASK} "))
