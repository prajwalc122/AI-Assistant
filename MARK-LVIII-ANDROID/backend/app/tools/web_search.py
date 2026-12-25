"""
app/tools/web_search.py — Public web search using ddgs wrapped as untrusted data.

Refactored from MARK LVIII actions/web_search.py.
"""
from __future__ import annotations

import asyncio

from app.core import outcome


def _run_ddgs(query: str, max_results: int = 5) -> list[dict]:
    from ddgs import DDGS

    with DDGS() as ddgs:
        return list(ddgs.text(query, max_results=max(1, min(8, max_results))))


async def web_search(query: str, max_results: int = 5) -> str:
    clean = (query or "").strip()
    if not clean:
        return outcome.ask("web_search", "What should I search the web for?")
    try:
        results = await asyncio.to_thread(_run_ddgs, clean, max_results)
    except Exception as exc:
        return outcome.failed("web_search", f"Search failed ({type(exc).__name__}: {exc}).")
    if not results:
        return outcome.failed("web_search", f"No results returned for '{clean}'.")
    lines = []
    for idx, item in enumerate(results, 1):
        title = str(item.get("title") or "").strip()
        href = str(item.get("href") or "").strip()
        body = str(item.get("body") or "").strip()
        lines.append(f"{idx}. {title}\n   URL: {href}\n   {body}")
    return outcome.untrusted("web", f"Search results for '{clean}':\n\n" + "\n\n".join(lines))
