"""
Observe API: status (bots list / observability summary).
Backend: app microservice GET /observe/bots.
"""

from typing import Any

from .http_client import AsyncLoxtepHttpClient, LoxtepHttpClient

OBSERVE_BOTS = "/observe/bots"
OBSERVE_STREAM_CONFIG = "/observe/stream-config"
OBSERVE_RANGES = frozenset({"minute_15", "hour", "hour_6", "day", "week"})


def observe_bots_path(range: str | None = None) -> str:
    """GET /observe/bots path. Omitted range is the API default, last 15 minutes."""
    if range is None or range == "":
        return OBSERVE_BOTS
    if range not in OBSERVE_RANGES:
        raise ValueError(
            f'Unknown observe range "{range}". Use minute_15, hour, hour_6, day, or week.'
        )
    return f"{OBSERVE_BOTS}?range={range}"


def _data(res: Any) -> Any:
    return res.get("data", res) if isinstance(res, dict) else res


class ObserveApi:
    """Sync observe surface: status."""

    def __init__(self, http: LoxtepHttpClient) -> None:
        self._http = http

    def status(self, range: str | None = None) -> Any:
        """GET /observe/bots. Returns backend-defined shape (e.g. list of bots)."""
        res = self._http.get(observe_bots_path(range))
        return _data(res)

    def stream_config(self) -> Any:
        """GET /observe/stream-config. Bus resource names for stream runtime."""
        res = self._http.get(OBSERVE_STREAM_CONFIG)
        return _data(res)


class AsyncObserveApi:
    """Async observe surface."""

    def __init__(self, http: AsyncLoxtepHttpClient) -> None:
        self._http = http

    async def status(self, range: str | None = None) -> Any:
        """GET /observe/bots."""
        res = await self._http.get(observe_bots_path(range))
        return _data(res)

    async def stream_config(self) -> Any:
        """GET /observe/stream-config."""
        res = await self._http.get(OBSERVE_STREAM_CONFIG)
        return _data(res)
