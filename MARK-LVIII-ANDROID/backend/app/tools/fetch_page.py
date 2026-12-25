"""
app/tools/fetch_page.py — SSRF-guarded web page fetcher.

Ported from MARK LVIII core/tasks/web.py. Blocks private, loopback, link-local,
multicast, and reserved IP addresses across every redirect hop and wraps output
with core.outcome.untrusted().
"""
from __future__ import annotations

import ipaddress
import re
import socket
from urllib.parse import urljoin, urlparse

import httpx
from bs4 import BeautifulSoup

from app.core import outcome

_MAX_BYTES = 2_000_000
_MAX_REDIRECTS = 4
_TIMEOUT = 15.0
_UA = "MARK-LVIII-Android/1.0 (https://github.com/FatihMakes)"


class Refused(ValueError):
    pass


def check_url(url: str) -> str:
    url = str(url or "").strip()
    parts = urlparse(url)
    if parts.scheme not in ("http", "https"):
        raise Refused("Only http and https addresses can be read.")
    host = parts.hostname
    if not host:
        raise Refused("The address has no host.")
    try:
        infos = socket.getaddrinfo(host, parts.port or (443 if parts.scheme == "https" else 80))
    except socket.gaierror:
        raise Refused(f"'{host}' does not resolve.") from None
    for info in infos:
        ip = ipaddress.ip_address(info[4][0].split("%")[0])
        if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved or ip.is_multicast or ip.is_unspecified:
            raise Refused(f"'{host}' points at a local or private network address.")
    return url


def _extract_text(raw: bytes) -> tuple[str, str]:
    soup = BeautifulSoup(raw, "html.parser")
    title = (soup.title.get_text(" ", strip=True) if soup.title else "")[:240]
    for tag in soup(["script", "style", "noscript", "svg", "nav", "footer", "header", "aside", "form", "iframe"]):
        tag.decompose()
    root = soup.find("article") or soup.find("main") or soup.body or soup
    lines = []
    for el in root.find_all(["h1", "h2", "h3", "p", "li", "pre", "blockquote"]):
        txt = el.get_text(" ", strip=True)
        if not txt:
            continue
        if el.name in ("h1", "h2", "h3"):
            lines.append(f"\n## {txt}")
        elif el.name == "li":
            lines.append(f"- {txt}")
        else:
            lines.append(txt)
    body = "\n".join(lines).strip()
    if len(body) < 160:
        body = root.get_text("\n", strip=True)
    body = re.sub(r"\n{3,}", "\n\n", body)
    return title, body


async def fetch_page(url: str, max_chars: int = 8000) -> str:
    try:
        current = check_url(url)
        async with httpx.AsyncClient(timeout=_TIMEOUT, follow_redirects=False, headers={"User-Agent": _UA}) as client:
            resp = None
            for _ in range(_MAX_REDIRECTS + 1):
                resp = await client.get(current)
                if resp.status_code in (301, 302, 303, 307, 308):
                    nxt = resp.headers.get("location")
                    if not nxt:
                        break
                    current = check_url(urljoin(current, nxt))
                    continue
                break
            else:
                return outcome.failed("fetch_page", "Too many redirects.", url=url)

        if resp is None or resp.status_code >= 400:
            code = resp.status_code if resp is not None else "none"
            return outcome.failed("fetch_page", f"The site answered HTTP {code}.", url=url)

        raw = resp.content[:_MAX_BYTES]
        ctype = (resp.headers.get("content-type") or "").lower()
        if "html" in ctype or b"<html" in raw[:1500].lower():
            title, body = _extract_text(raw)
        elif ctype.startswith("text/") or "json" in ctype or "xml" in ctype:
            title, body = "", raw.decode(resp.encoding or "utf-8", errors="replace")
        else:
            return outcome.failed("fetch_page", f"Unsupported content type ({ctype or 'unknown'}).", url=url)

        body = body.strip()
        if not body:
            return outcome.failed("fetch_page", "The page has no readable text.", url=url)

        cap = max(1000, min(20000, int(max_chars or 8000)))
        payload = f"URL: {current}\nTITLE: {title}\n\n{body[:cap]}"
        if len(body) > cap:
            payload += f"\n\n[truncated at {cap} of {len(body)} chars]"
        return outcome.untrusted("web", payload)
    except Refused as exc:
        return outcome.failed("fetch_page", str(exc), url=url)
    except Exception as exc:
        return outcome.failed("fetch_page", f"Could not load page ({type(exc).__name__}).", url=url)
