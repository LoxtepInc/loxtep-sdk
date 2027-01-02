"""
Queues API. get_queue_metadata, get_reader_checkpoint, open_reader, open_writer.
No get_leo_sdk in public API.
"""

from typing import Any, AsyncIterator, Iterator, Optional
from urllib.parse import quote

from .errors import LoxtepError
from .http_client import AsyncLoxtepHttpClient, LoxtepHttpClient


def _query_string(params: dict[str, Any]) -> str:
    parts = [f"{k}={v}" for k, v in params.items() if v is not None]
    return "?" + "&".join(parts) if parts else ""


def _checkpoint_path(bot_id: str) -> str:
    return f"/observe/source-checkpoint/{quote(bot_id.removeprefix('bot:'), safe='')}"


def _instance_headers(instance_id: Optional[str]) -> Optional[dict[str, str]]:
    return {"x-loxtep-instance-id": instance_id} if instance_id else None


def _normalize_queue_name(name: str) -> str:
    return name.removeprefix("queue:").lower()


def _reader_checkpoint(res: Any, queue_name: str, bot_id: str) -> dict[str, Any]:
    """Pick one queue's saved position from GET /observe/source-checkpoint/{bot_id}.

    ``checkpoint`` is None when the bot reads the queue and has no saved position.
    """
    node = (res.get("data") if isinstance(res, dict) else None) or {}
    if node.get("kind") == "rstreams":
        for queue, position in (node.get("position") or {}).items():
            if _normalize_queue_name(queue) == _normalize_queue_name(queue_name):
                return {
                    "bot_id": bot_id,
                    "queue_name": queue_name,
                    "checkpoint": position,
                    "paused": node.get("paused"),
                    "idle": node.get("idle"),
                    **({"archived": True} if node.get("archived") else {}),
                }
    raise LoxtepError(
        f"Bot {bot_id} does not read queue {queue_name}",
        code="not_a_reader",
        details={"bot_id": bot_id, "queue_name": queue_name},
    )


class QueuesApi:
    """Sync queues surface."""

    def __init__(self, http: LoxtepHttpClient, *, instance_id: Optional[str] = None) -> None:
        self._http = http
        self._instance_id = instance_id

    def get_queue_metadata(self, queue_name: str) -> dict[str, Any]:
        res = self._http.get("/observe/queues")
        data = res.get("data", res) if isinstance(res, dict) else res
        queues = data.get("queues", []) if isinstance(data, dict) else (res if isinstance(res, list) else [])
        for q in queues:
            if q.get("queue_name") == queue_name or q.get("name") == queue_name:
                return q
        return {"queue_name": queue_name, "checkpoints": [], "readers": [], "writers": [], "stats": {}}

    def get_reader_checkpoint(self, queue_name: str, bot_id: str) -> dict[str, Any]:
        res = self._http.get(_checkpoint_path(bot_id), headers=_instance_headers(self._instance_id))
        return _reader_checkpoint(res, queue_name, bot_id)

    def open_reader(
        self,
        bot_id: str,
        queue_name: str,
        *,
        start: Optional[str] = None,
        batch_size: int = 100,
    ) -> "QueueReaderHandle":
        return QueueReaderHandle(
            http=self._http,
            queue_name=queue_name,
            start=start,
            batch_size=batch_size,
        )

    def open_writer(self, bot_id: str, queue_name: str) -> "QueueWriterHandle":
        raise ValueError(
            "queues.open_writer requires stream bus credentials (streams= / LEO_*). "
            "HTTP queue publish is not supported. Use data_products.get_writer with "
            "stream config, or configure the rstreams bus in the owning AWS account."
        )


class QueueReaderHandle:
    """Sync reader: read() yields events."""

    def __init__(
        self,
        http: LoxtepHttpClient,
        queue_name: str,
        *,
        start: Optional[str] = None,
        batch_size: int = 100,
    ) -> None:
        self._http = http
        self._queue_name = queue_name
        self._start = start
        self._batch_size = batch_size

    def read(self) -> Iterator[dict[str, Any]]:
        path = f"/observe/trace/{self._queue_name}/events"
        start = self._start
        while True:
            qs = _query_string({"start": start, "limit": self._batch_size})
            res = self._http.get(f"{path}{qs}")
            data = res.get("data", res) if isinstance(res, dict) else res
            events = data.get("events", []) if isinstance(data, dict) else res.get("events", []) if isinstance(res, dict) else []
            for event in events:
                yield event
            if len(events) < self._batch_size:
                break
            if not events:
                break
            last = events[-1]
            start = last.get("event_id") or last.get("id")
            if not start:
                break


class QueueWriterHandle:
    """Sync writer: write(event), close()."""

    def __init__(self, bot_id: str, queue_name: str, http: LoxtepHttpClient) -> None:
        self._bot_id = bot_id
        self._queue_name = queue_name
        self._http = http

    def write(self, event: dict[str, Any]) -> None:
        self._http.post(f"/observe/trace/{self._queue_name}/events", event)

    def close(self) -> None:
        pass


class AsyncQueuesApi:
    """Async queues surface."""

    def __init__(self, http: AsyncLoxtepHttpClient, *, instance_id: Optional[str] = None) -> None:
        self._http = http
        self._instance_id = instance_id

    async def get_queue_metadata(self, queue_name: str) -> dict[str, Any]:
        res = await self._http.get("/observe/queues")
        data = res.get("data", res) if isinstance(res, dict) else res
        queues = data.get("queues", []) if isinstance(data, dict) else (res if isinstance(res, list) else [])
        for q in queues:
            if q.get("queue_name") == queue_name or q.get("name") == queue_name:
                return q
        return {"queue_name": queue_name, "checkpoints": [], "readers": [], "writers": [], "stats": {}}

    async def get_reader_checkpoint(self, queue_name: str, bot_id: str) -> dict[str, Any]:
        res = await self._http.get(_checkpoint_path(bot_id), headers=_instance_headers(self._instance_id))
        return _reader_checkpoint(res, queue_name, bot_id)

    def open_reader(
        self,
        bot_id: str,
        queue_name: str,
        *,
        start: Optional[str] = None,
        batch_size: int = 100,
    ) -> "AsyncQueueReaderHandle":
        return AsyncQueueReaderHandle(
            http=self._http,
            queue_name=queue_name,
            start=start,
            batch_size=batch_size,
        )

    def open_writer(self, bot_id: str, queue_name: str) -> "AsyncQueueWriterHandle":
        raise ValueError(
            "queues.open_writer requires stream bus credentials (streams= / LEO_*). "
            "HTTP queue publish is not supported. Use data_products.get_writer with "
            "stream config, or configure the rstreams bus in the owning AWS account."
        )


class AsyncQueueReaderHandle:
    """Async reader: read() async iterates events."""

    def __init__(
        self,
        http: AsyncLoxtepHttpClient,
        queue_name: str,
        *,
        start: Optional[str] = None,
        batch_size: int = 100,
    ) -> None:
        self._http = http
        self._queue_name = queue_name
        self._start = start
        self._batch_size = batch_size

    async def read(self) -> AsyncIterator[dict[str, Any]]:
        path = f"/observe/trace/{self._queue_name}/events"
        start = self._start
        while True:
            qs = _query_string({"start": start, "limit": self._batch_size})
            res = await self._http.get(f"{path}{qs}")
            data = res.get("data", res) if isinstance(res, dict) else res
            events = data.get("events", []) if isinstance(data, dict) else res.get("events", []) if isinstance(res, dict) else []
            for event in events:
                yield event
            if len(events) < self._batch_size:
                break
            if not events:
                break
            last = events[-1]
            start = last.get("event_id") or last.get("id")
            if not start:
                break


class AsyncQueueWriterHandle:
    """Async writer."""

    def __init__(self, bot_id: str, queue_name: str, http: AsyncLoxtepHttpClient) -> None:
        self._bot_id = bot_id
        self._queue_name = queue_name
        self._http = http

    async def write(self, event: dict[str, Any]) -> None:
        await self._http.post(f"/observe/trace/{self._queue_name}/events", event)

    async def close(self) -> None:
        pass
