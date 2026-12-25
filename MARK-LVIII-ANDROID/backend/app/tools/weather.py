"""
app/tools/weather.py — MET Norway + OpenStreetMap Nominatim forecast tool.

Refactored from MARK LVIII core/weather_met.py and actions/weather_report.py.
Uses async httpx with strict coordinate rounding (4 decimals) and proper User-Agent.
"""
from __future__ import annotations

import math
import time
from datetime import datetime, timedelta, timezone
from typing import Any

import httpx

from app.core.config import settings

MET_FORECAST = "https://api.met.no/weatherapi/locationforecast/2.0/complete"
NOMINATIM_SEARCH = "https://nominatim.openstreetmap.org/search"
WEATHER_CREDIT = "Data from MET Norway (CC BY 4.0); place from OpenStreetMap contributors (ODbL)"

_place_cache: dict[str, dict[str, Any]] = {}
_forecast_cache: dict[str, tuple[float, dict[str, Any]]] = {}
_last_geo_ts = 0.0


def _ua() -> str:
    return f"MARK-LVIII-Android (+{settings.operator_contact})" if settings.operator_contact else "MARK-LVIII-Android"


def _symbol(block: dict[str, Any] | None) -> str:
    code = str(((block or {}).get("summary") or {}).get("symbol_code") or "")
    for tail in ("_day", "_night", "_polartwilight"):
        code = code.removesuffix(tail)
    return code


def _sun_times(lat: float, lon: float, day, offset_s: int) -> tuple[str, str]:
    n = day.timetuple().tm_yday
    gamma = 2 * math.pi / 365 * (n - 1)
    eqtime = 229.18 * (
        0.000075
        + 0.001868 * math.cos(gamma)
        - 0.032077 * math.sin(gamma)
        - 0.014615 * math.cos(2 * gamma)
        - 0.040849 * math.sin(2 * gamma)
    )
    decl = (
        0.006918
        - 0.399912 * math.cos(gamma)
        + 0.070257 * math.sin(gamma)
        - 0.006758 * math.cos(2 * gamma)
        + 0.000907 * math.sin(2 * gamma)
        - 0.002697 * math.cos(3 * gamma)
        + 0.00148 * math.sin(3 * gamma)
    )
    phi = math.radians(lat)
    cos_ha = math.cos(math.radians(90.833)) / (math.cos(phi) * math.cos(decl)) - math.tan(phi) * math.tan(decl)
    if not -1.0 <= cos_ha <= 1.0:
        return "", ""
    ha = math.degrees(math.acos(cos_ha))

    def clock(minutes_utc: float) -> str:
        m = (minutes_utc + offset_s / 60.0) % 1440
        return f"{int(m // 60):02d}:{int(m % 60):02d}"

    return clock(720 - 4 * (lon + ha) - eqtime), clock(720 - 4 * (lon - ha) - eqtime)


async def geocode_city(city: str) -> dict[str, Any]:
    global _last_geo_ts
    key = " ".join(city.split()).casefold()
    if key in _place_cache:
        return _place_cache[key]

    wait = 1.1 - (time.monotonic() - _last_geo_ts)
    if wait > 0:
        import asyncio
        await asyncio.sleep(wait)
    _last_geo_ts = time.monotonic()

    async with httpx.AsyncClient(timeout=12.0, headers={"User-Agent": _ua(), "Accept": "application/json"}) as client:
        resp = await client.get(NOMINATIM_SEARCH, params={"q": city.strip()[:120], "format": "jsonv2", "limit": 1})
        resp.raise_for_status()
        rows = resp.json()
    if not rows:
        raise RuntimeError(f"No place called '{city}' was found.")
    r = rows[0]
    parts = [p.strip() for p in str(r.get("display_name") or city).split(",") if p.strip()]
    place = {
        "name": f"{parts[0]}, {parts[-1]}" if len(parts) > 1 else parts[0],
        "lat": round(float(r["lat"]), 4),
        "lon": round(float(r["lon"]), 4),
    }
    _place_cache[key] = place
    return place


async def get_weather_facts(city: str, when: str = "now") -> str:
    place = await geocode_city(city)
    coord_key = f"{place['lat']:.4f},{place['lon']:.4f}"
    cached = _forecast_cache.get(coord_key)
    if cached and time.time() < cached[0]:
        data = cached[1]
    else:
        async with httpx.AsyncClient(timeout=12.0, headers={"User-Agent": _ua(), "Accept": "application/json"}) as client:
            resp = await client.get(MET_FORECAST, params={"lat": f"{place['lat']:.4f}", "lon": f"{place['lon']:.4f}"})
            resp.raise_for_status()
            data = resp.json()
        _forecast_cache[coord_key] = (time.time() + 1800, data)

    series = (data.get("properties") or {}).get("timeseries") or []
    if not series:
        raise RuntimeError("The forecast came back empty.")

    offset_s = round(place["lon"] / 15.0) * 3600
    tz = timezone(timedelta(seconds=offset_s))
    first = series[0]
    fi = ((first.get("data") or {}).get("instant") or {}).get("details") or {}
    one = (first.get("data") or {}).get("next_1_hours") or {}
    six = (first.get("data") or {}).get("next_6_hours") or {}
    block = one or six
    rain_next = ((block.get("details") or {}).get("precipitation_amount")) or 0
    wind_ms = fi.get("wind_speed")
    wind_kmh = round(float(wind_ms) * 3.6) if wind_ms is not None else "unknown"

    today_date = datetime.fromisoformat(str(first["time"]).replace("Z", "+00:00")).astimezone(tz).date()
    today_rows = [
        r for r in series
        if datetime.fromisoformat(str(r["time"]).replace("Z", "+00:00")).astimezone(tz).date() == today_date
    ] or series[:24]
    temps = [
        float(((r.get("data") or {}).get("instant") or {}).get("details", {}).get("air_temperature"))
        for r in today_rows
        if ((r.get("data") or {}).get("instant") or {}).get("details", {}).get("air_temperature") is not None
    ]
    rise, sett = _sun_times(place["lat"], place["lon"], today_date, offset_s)

    lines = [
        f"Weather for {place['name']} (MET Norway).",
        f"NOW: {_symbol(block) or 'unknown'}, {fi.get('air_temperature')} C, "
        f"humidity {fi.get('relative_humidity')}%, wind {wind_kmh} km/h, "
        f"{'no rain' if not rain_next else f'{rain_next} mm rain'} next period.",
    ]
    if temps:
        lines.append(
            f"TODAY: min {min(temps):.1f} C, max {max(temps):.1f} C"
            + (f", sunrise {rise}, sunset {sett}" if rise else "")
            + "."
        )
    lines.append(f"Requested period: {when or 'now'}. Answer concisely from these numbers only. Credit: {WEATHER_CREDIT}")
    return "\n".join(lines)
