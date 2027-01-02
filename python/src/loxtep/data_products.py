"""
Data products API. get, get_lexicon, list, create, search, query, list_tables,
get_queue_info, get_reader_checkpoint, readiness, promote, get_usage_map,
stream, replay, get_writer, get_reader, invalidate_cache. Iceberg control is
``iceberg`` (see :mod:`loxtep.iceberg`).

Writer/reader use the HTTP data path (consistent with stream/replay); the
Node.js SDK uses the rstreams stream bus for the same surface.
"""

from __future__ import annotations

import re
from typing import Any, AsyncIterator, Iterator, Mapping, Optional
from urllib.parse import quote

from .http_client import AsyncLoxtepHttpClient, LoxtepHttpClient
from .iceberg import AsyncIcebergApi, IcebergApi
from .models import DataProductKind, UsageMap, UsageMapEdge, UsageMapNode
from .rstreams.writer import EventWriterTransportMode

def _credentials_from_getter(getter: Optional[Any]) -> Optional[Mapping[str, str]]:
    if getter is None:
        return None
    creds = getter()
    return creds if isinstance(creds, Mapping) else None


_UUID_RE = re.compile(
    r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$"
)


def _query_string(params: dict[str, Any]) -> str:
    parts = [f"{k}={v}" for k, v in params.items() if v is not None]
    return "?" + "&".join(parts) if parts else ""


def _unwrap(res: Any) -> Any:
    return res.get("data", res) if isinstance(res, dict) else res


def _deployment_queue_name(asset: dict[str, Any]) -> Optional[str]:
    bindings = asset.get("deployment_bindings")
    if not isinstance(bindings, dict):
        return None
    q = bindings.get("queue_name")
    if isinstance(q, str):
        trimmed = q.strip()
        if trimmed:
            return trimmed
    return None


def _require_queue_name(id: str, asset: Any) -> str:
    queue_name = _deployment_queue_name(asset) if isinstance(asset, dict) else None
    if not queue_name:
        raise ValueError(f"Data product {id} has no deployment_bindings.queue_name; deploy the workflow first")
    return queue_name


def _semantic_base(data_product_id: str) -> str:
    encoded = quote(str(data_product_id), safe="")
    return f"/dataproducts/dataproducts/{encoded}/semantic-inference"


def _promote_inference_body(body: Mapping[str, Any]) -> dict[str, Any]:
    payload: dict[str, Any] = {"run_id": body["run_id"], "action": body["action"]}
    if body.get("issue_id") is not None:
        payload["issue_id"] = body["issue_id"]
    return payload


class SemanticInferenceApi:
    """Hosted semantic inference for one data product (doubled gateway prefix)."""

    def __init__(self, http: Any) -> None:
        self._http = http

    def request(self, data_product_id: str) -> Any:
        if not data_product_id:
            raise ValueError("id is required")
        return _unwrap(self._http.post(_semantic_base(data_product_id), {}))

    def get(self, data_product_id: str) -> Any:
        if not data_product_id:
            raise ValueError("id is required")
        return _unwrap(self._http.get(_semantic_base(data_product_id)))

    def promote(self, data_product_id: str, body: Mapping[str, Any]) -> Any:
        if not data_product_id:
            raise ValueError("id is required")
        return _unwrap(
            self._http.post(
                f"{_semantic_base(data_product_id)}/promote", _promote_inference_body(body)
            )
        )


class AsyncSemanticInferenceApi:
    def __init__(self, http: Any) -> None:
        self._http = http

    async def request(self, data_product_id: str) -> Any:
        if not data_product_id:
            raise ValueError("id is required")
        return _unwrap(await self._http.post(_semantic_base(data_product_id), {}))

    async def get(self, data_product_id: str) -> Any:
        if not data_product_id:
            raise ValueError("id is required")
        return _unwrap(await self._http.get(_semantic_base(data_product_id)))

    async def promote(self, data_product_id: str, body: Mapping[str, Any]) -> Any:
        if not data_product_id:
            raise ValueError("id is required")
        return _unwrap(
            await self._http.post(
                f"{_semantic_base(data_product_id)}/promote", _promote_inference_body(body)
            )
        )


_SUGGESTABLE_ACCESS_METHODS = ("sql", "api_endpoint", "webhook", "export", "bi_connect")


def _consumption_base(data_product_id: str) -> str:
    """In-service path. Platform resolution publishes ``/dataproducts/dataproducts/{id}/delivery/suggestions``."""
    if not data_product_id:
        raise ValueError("id is required")
    encoded = quote(str(data_product_id), safe="")
    return f"/dataproducts/{encoded}/delivery/suggestions"


def _consumption_decision(decision: Mapping[str, Any]) -> dict[str, Any]:
    if decision.get("action") not in ("accept", "dismiss"):
        raise ValueError("action must be accept or dismiss")
    if decision.get("suggestion_key") not in _SUGGESTABLE_ACCESS_METHODS:
        raise ValueError(
            "suggestion_key must be one of " + ", ".join(_SUGGESTABLE_ACCESS_METHODS)
        )
    return {
        "run_id": decision["run_id"],
        "suggestion_key": decision["suggestion_key"],
        "action": decision["action"],
    }


class ConsumptionSuggestionsApi:
    """Suggested consumption methods (MCP: request/get/decide_consumption_method_suggestion(s))."""

    def __init__(self, http: Any) -> None:
        self._http = http

    def request(self, data_product_id: str) -> Any:
        """Ask for suggestions (async). Returns ``{requested, request_id, reason}``."""
        return _unwrap(self._http.post(_consumption_base(data_product_id), {}))

    def get(self, data_product_id: str) -> Any:
        """Latest suggestions awaiting review, plus ``published_access_methods``."""
        return _unwrap(self._http.get(_consumption_base(data_product_id)))

    def decide(self, data_product_id: str, decision: Mapping[str, Any]) -> Any:
        """Accept (publishes the method; no grants) or dismiss one suggestion."""
        return _unwrap(
            self._http.post(
                f"{_consumption_base(data_product_id)}/decide", _consumption_decision(decision)
            )
        )


class AsyncConsumptionSuggestionsApi:
    def __init__(self, http: Any) -> None:
        self._http = http

    async def request(self, data_product_id: str) -> Any:
        return _unwrap(await self._http.post(_consumption_base(data_product_id), {}))

    async def get(self, data_product_id: str) -> Any:
        return _unwrap(await self._http.get(_consumption_base(data_product_id)))

    async def decide(self, data_product_id: str, decision: Mapping[str, Any]) -> Any:
        return _unwrap(
            await self._http.post(
                f"{_consumption_base(data_product_id)}/decide", _consumption_decision(decision)
            )
        )


def _derive_lexicon(asset: dict[str, Any]) -> dict[str, Any]:
    metadata = asset.get("metadata") if isinstance(asset.get("metadata"), dict) else {}
    glossary_terms = (
        asset.get("glossary_terms")
        or (metadata.get("business_glossary") if isinstance(metadata, dict) else None)
        or {}
    )
    field_glossary_map = metadata.get("field_glossary_map") if isinstance(metadata, dict) else None
    out: dict[str, Any] = {"glossary_terms": glossary_terms}
    if field_glossary_map is not None:
        out["field_glossary_map"] = field_glossary_map
    return out


class DataProductWriter:
    """Sync writer bound to a data product (HTTP data path)."""

    def __init__(self, data_product_id: str, http: LoxtepHttpClient) -> None:
        self._id = data_product_id
        self._http = http

    def write(self, event: dict[str, Any]) -> None:
        self._http.post(f"/dataproducts/{self._id}/events", event)

    def close(self) -> None:
        pass


class AsyncDataProductWriter:
    """Async writer bound to a data product (HTTP data path)."""

    def __init__(self, data_product_id: str, http: AsyncLoxtepHttpClient) -> None:
        self._id = data_product_id
        self._http = http

    async def write(self, event: dict[str, Any]) -> None:
        await self._http.post(f"/dataproducts/{self._id}/events", event)

    async def close(self) -> None:
        pass


class DataProductsApi:
    """Sync data_products surface."""

    def __init__(
        self,
        http: LoxtepHttpClient,
        get_queue_metadata: Optional[Any] = None,
        get_reader_checkpoint: Optional[Any] = None,
        stream_config: Optional[Any] = None,
        get_aws_credentials: Optional[Any] = None,
    ) -> None:
        self._http = http
        self._get_queue_metadata = get_queue_metadata
        self._get_reader_checkpoint = get_reader_checkpoint
        self._stream_config = stream_config
        self._get_aws_credentials = get_aws_credentials
        self._resolve_cache: dict[str, str] = {}
        self.semantic_inference = SemanticInferenceApi(http)
        self.consumption_suggestions = ConsumptionSuggestionsApi(http)
        self.iceberg = IcebergApi(http)

    def _bus_credentials(self) -> Optional[Mapping[str, str]]:
        return _credentials_from_getter(self._get_aws_credentials)

    def _resolve_queue_name(self, dp_id: str) -> Optional[str]:
        asset = self.get(dp_id)
        if isinstance(asset, dict):
            return _deployment_queue_name(asset)
        return None

    def get(
        self, id: str, *, include_schema: bool = False, include_quality: bool = False
    ) -> dict[str, Any]:
        qs = _query_string({"include_schema": include_schema, "include_quality": include_quality})
        res = self._http.get(f"/dataproducts/{id}{qs}")
        return _unwrap(res)

    def get_lexicon(self, id: str) -> dict[str, Any]:
        """Derive the data product lexicon (glossary terms + field map) from the asset."""
        asset = self.get(id)
        return _derive_lexicon(asset if isinstance(asset, dict) else {})

    def list(
        self,
        *,
        page: int = 1,
        page_size: int = 100,
        domain_id: Optional[str] = None,
        status: Optional[str] = None,
        kind: Optional[DataProductKind] = None,
        sort_by: str = "created_at",
        sort_order: str = "desc",
    ) -> dict[str, Any]:
        params: dict[str, Any] = {
            "page": page,
            "page_size": page_size,
            "sort_by": sort_by,
            "sort_order": sort_order,
        }
        if domain_id is not None:
            params["domain_id"] = domain_id
        if status is not None:
            params["status"] = status
        if kind is not None:
            params["kind"] = kind
        qs = _query_string(params)
        res = self._http.get(f"/dataproducts{qs}")
        return _unwrap(res)

    def create(
        self,
        *,
        name: str,
        kind: DataProductKind,
        description: str = "",
        domain: str = "",
        **kwargs: Any,
    ) -> dict[str, Any]:
        """Create a new data product. `kind` is required ('source' or 'consumer')."""
        body: dict[str, Any] = {
            "name": name,
            "kind": kind,
            "description": description,
            "domain": domain,
            **kwargs,
        }
        res = self._http.post("/dataproducts", body)
        return _unwrap(res)

    def readiness(self, data_product_id: str) -> dict[str, Any]:
        """Promotion readiness (prerequisites, progress, promotable)."""
        res = self._http.get(f"/graph/promotions/{data_product_id}/readiness")
        return _unwrap(res)

    def promote(self, data_product_id: str, target_tier: str) -> dict[str, Any]:
        """Execute medallion tier promotion. target_tier: 'silver' | 'gold'."""
        res = self._http.post(
            f"/graph/promotions/{data_product_id}/promote", {"target_tier": target_tier}
        )
        return _unwrap(res)

    def invalidate_cache(self, id_or_name: Optional[str] = None) -> None:
        """Clear the name→id resolution cache (all, or one entry)."""
        if id_or_name is None:
            self._resolve_cache.clear()
        else:
            self._resolve_cache.pop(id_or_name.lower(), None)

    def get_usage_map(self) -> tuple[list[UsageMapNode], list[UsageMapEdge]]:
        res = self._http.get("/dataproducts/usage-map")
        data = _unwrap(res)
        if not isinstance(data, dict):
            return ([], [])
        usage_map = UsageMap.model_validate(data)
        return (usage_map.nodes, usage_map.edges)

    def search(
        self,
        query: str,
        *,
        type: str = "data_product",
        limit: int = 20,
        offset: int = 0,
    ) -> dict[str, Any]:
        qs = _query_string({"q": query, "type": type, "limit": limit, "offset": offset})
        return self._http.get(f"/search{qs}")

    def query(self, id: str, sql: str) -> dict[str, Any]:
        # JWT path: warehouse execute (analytics:execute). Avoid /dataproducts/query (API-key only).
        res = self._http.post(
            "/dataproducts/warehouse/execute", {"sql": sql, "data_product_ids_hint": [id]}
        )
        body = _unwrap(res)
        if isinstance(body, dict) and body.get("status") == "failed":
            message = body.get("error") or "Warehouse query failed"
            query_id = body.get("query_id")
            raise RuntimeError(f"{message} (query_id={query_id})" if query_id else message)
        rows = body.get("rows", []) if isinstance(body, dict) else []
        return {
            "items": rows,
            "metadata": {
                "data_product_id": id,
                "query_id": body.get("query_id") if isinstance(body, dict) else None,
                "total_rows": body.get("total_count", body.get("row_count", len(rows)))
                if isinstance(body, dict)
                else len(rows),
                "returned_rows": body.get("row_count", len(rows))
                if isinstance(body, dict)
                else len(rows),
                "query_time_ms": body.get("execution_time_ms") if isinstance(body, dict) else None,
            },
        }

    def list_tables(self, id: str) -> dict[str, Any]:
        # JWT path: warehouse tables list, filtered to this data product.
        res = self._http.get("/dataproducts/warehouse/tables")
        body = _unwrap(res)
        tables = body.get("tables", []) if isinstance(body, dict) else []
        items = [
            {"name": t.get("sql_name") or t.get("name") or "", "schema": t.get("medallion"), **t}
            for t in tables
            if not t.get("data_product_id") or t.get("data_product_id") == id
        ]
        return {"items": items}

    def get_queue_info(self, id: str) -> dict[str, Any]:
        if self._get_queue_metadata:
            return self._get_queue_metadata(id) if callable(self._get_queue_metadata) else {}
        res = self._http.get(f"/dataproducts/{id}/queue")
        return res.get("data", res)

    def get_reader_checkpoint(self, id: str, bot_id: str) -> dict[str, Any]:
        if self._get_reader_checkpoint and callable(self._get_reader_checkpoint):
            return self._get_reader_checkpoint(_require_queue_name(id, self.get(id)), bot_id)
        res = self._http.get(f"/dataproducts/{id}/queue/checkpoint?bot_id={bot_id}")
        return res.get("data", res)

    def _resolve_id(self, id_or_name: str) -> str:
        """Resolve a data product name or UUID to its id (HTTP, cached)."""
        key = id_or_name.lower()
        cached = self._resolve_cache.get(key)
        if cached:
            return cached
        if _UUID_RE.match(id_or_name):
            self._resolve_cache[key] = id_or_name
            return id_or_name
        res = self._http.get(f"/dataproducts?search={id_or_name}")
        data = _unwrap(res)
        items = data.get("items", []) if isinstance(data, dict) else []
        matches = [dp for dp in items if dp.get("name") == id_or_name]
        if not matches:
            from .errors import NotFoundError

            raise NotFoundError(
                f"Data product '{id_or_name}' not found",
                resource_type="data_product",
                resource_id=id_or_name,
            )
        resolved = matches[0].get("data_product_id") or matches[0].get("id")
        self._resolve_cache[key] = resolved
        return resolved

    def get_writer(
        self,
        id_or_name: str,
        *,
        bot_id: Optional[str] = None,
        queue_name: Optional[str] = None,
        transport_mode: EventWriterTransportMode = "default",
    ) -> Any:
        """Return a stream writer bound to the data product (resolves name→id).

        Requires stream-bus config (`streams=` or LEO_*). HTTP queue publish is
        not supported — configure credentials in the AWS account that owns the bus.
        """
        dp_id = self._resolve_id(id_or_name)
        cfg = self._stream_config
        if cfg is not None and getattr(cfg, "is_writable", False):
            from .rstreams import LoxtepStreamWriter

            queue = queue_name or self._resolve_queue_name(dp_id)
            if not queue:
                raise ValueError(
                    f"Cannot resolve a stream queue for '{id_or_name}'. Pass queue_name=, "
                    "or deploy the workflow so deployment_bindings.queue_name is populated."
                )
            return LoxtepStreamWriter(
                cfg,
                bot_id or f"sdk-writer-{id_or_name}",
                queue,
                transport_mode=transport_mode,
                aws_credentials=self._bus_credentials(),
            )
        raise ValueError(
            f"Stream bus configuration missing for data product '{id_or_name}'. "
            "Configure streams= / LEO_* in the AWS account that owns the bus. "
            "HTTP queue publish is not supported."
        )

    def get_reader(
        self,
        id_or_name: str,
        *,
        bot_id: Optional[str] = None,
        queue_name: Optional[str] = None,
        start: Optional[str] = None,
        batch_size: int = 100,
    ) -> Iterator[dict[str, Any]]:
        """Return an iterator of events for the data product (resolves name→id).

        When the client has readable stream-bus config, consumes from the bus
        (DynamoDB/S3); otherwise falls back to the HTTP stream endpoint.
        """
        dp_id = self._resolve_id(id_or_name)
        cfg = self._stream_config
        if cfg is not None and getattr(cfg, "is_readable", False):
            from .rstreams import LoxtepStreamReader

            queue = queue_name or self._resolve_queue_name(dp_id)
            if not queue:
                raise ValueError(
                    f"Cannot resolve a stream queue for '{id_or_name}'. Pass queue_name=, "
                    "or deploy the workflow so deployment_bindings.queue_name is populated."
                )
            return iter(
                LoxtepStreamReader(
                    cfg,
                    bot_id or f"sdk-reader-{id_or_name}",
                    queue,
                    start=start,
                    batch_size=batch_size,
                    aws_credentials=self._bus_credentials(),
                )
            )
        return self.stream(dp_id, start=start, batch_size=batch_size)

    def stream(
        self,
        id: str,
        *,
        start: Optional[str] = None,
        batch_size: int = 100,
    ) -> Iterator[dict[str, Any]]:
        """Sync generator over stream events. Polling-based for sync."""
        params: dict[str, Any] = {"batch_size": batch_size}
        if start is not None:
            params["start"] = start
        qs = _query_string(params)
        next_url = f"/dataproducts/{id}/stream{qs}"
        while next_url:
            res = self._http.get(next_url)
            items = res.get("items", []) if isinstance(res, dict) else []
            for item in items:
                yield item
            next_url = res.get("next", "") if isinstance(res, dict) else ""

    def replay(
        self,
        id: str,
        *,
        start: Optional[str] = None,
        batch_size: int = 100,
    ) -> Iterator[dict[str, Any]]:
        """Sync generator over replay events."""
        params: dict[str, Any] = {"batch_size": batch_size}
        if start is not None:
            params["start"] = start
        qs = _query_string(params)
        next_url = f"/dataproducts/{id}/replay{qs}"
        while next_url:
            res = self._http.get(next_url)
            items = res.get("items", []) if isinstance(res, dict) else []
            for item in items:
                yield item
            next_url = res.get("next", "") if isinstance(res, dict) else ""


class AsyncDataProductsApi:
    """Async data_products surface."""

    def __init__(
        self,
        http: AsyncLoxtepHttpClient,
        get_queue_metadata: Optional[Any] = None,
        get_reader_checkpoint: Optional[Any] = None,
        stream_config: Optional[Any] = None,
        get_aws_credentials: Optional[Any] = None,
    ) -> None:
        self._http = http
        self._get_queue_metadata = get_queue_metadata
        self._get_reader_checkpoint = get_reader_checkpoint
        self._stream_config = stream_config
        self._get_aws_credentials = get_aws_credentials
        self._resolve_cache: dict[str, str] = {}
        self.semantic_inference = AsyncSemanticInferenceApi(http)
        self.consumption_suggestions = AsyncConsumptionSuggestionsApi(http)
        self.iceberg = AsyncIcebergApi(http)

    def _bus_credentials(self) -> Optional[Mapping[str, str]]:
        return _credentials_from_getter(self._get_aws_credentials)

    async def _resolve_queue_name(self, dp_id: str) -> Optional[str]:
        asset = await self.get(dp_id)
        if isinstance(asset, dict):
            return _deployment_queue_name(asset)
        return None

    async def get(
        self, id: str, *, include_schema: bool = False, include_quality: bool = False
    ) -> dict[str, Any]:
        qs = _query_string({"include_schema": include_schema, "include_quality": include_quality})
        res = await self._http.get(f"/dataproducts/{id}{qs}")
        return _unwrap(res)

    async def get_lexicon(self, id: str) -> dict[str, Any]:
        asset = await self.get(id)
        return _derive_lexicon(asset if isinstance(asset, dict) else {})

    async def list(
        self,
        *,
        page: int = 1,
        page_size: int = 100,
        domain_id: Optional[str] = None,
        status: Optional[str] = None,
        kind: Optional[DataProductKind] = None,
        sort_by: str = "created_at",
        sort_order: str = "desc",
    ) -> dict[str, Any]:
        params: dict[str, Any] = {
            "page": page,
            "page_size": page_size,
            "sort_by": sort_by,
            "sort_order": sort_order,
        }
        if domain_id is not None:
            params["domain_id"] = domain_id
        if status is not None:
            params["status"] = status
        if kind is not None:
            params["kind"] = kind
        qs = _query_string(params)
        res = await self._http.get(f"/dataproducts{qs}")
        return _unwrap(res)

    async def create(
        self,
        *,
        name: str,
        kind: DataProductKind,
        description: str = "",
        domain: str = "",
        **kwargs: Any,
    ) -> dict[str, Any]:
        """Create a new data product. `kind` is required ('source' or 'consumer')."""
        body: dict[str, Any] = {
            "name": name,
            "kind": kind,
            "description": description,
            "domain": domain,
            **kwargs,
        }
        res = await self._http.post("/dataproducts", body)
        return _unwrap(res)

    async def readiness(self, data_product_id: str) -> dict[str, Any]:
        res = await self._http.get(f"/graph/promotions/{data_product_id}/readiness")
        return _unwrap(res)

    async def promote(self, data_product_id: str, target_tier: str) -> dict[str, Any]:
        res = await self._http.post(
            f"/graph/promotions/{data_product_id}/promote", {"target_tier": target_tier}
        )
        return _unwrap(res)

    def invalidate_cache(self, id_or_name: Optional[str] = None) -> None:
        if id_or_name is None:
            self._resolve_cache.clear()
        else:
            self._resolve_cache.pop(id_or_name.lower(), None)

    async def get_usage_map(self) -> tuple[list[UsageMapNode], list[UsageMapEdge]]:
        res = await self._http.get("/dataproducts/usage-map")
        data = _unwrap(res)
        if not isinstance(data, dict):
            return ([], [])
        usage_map = UsageMap.model_validate(data)
        return (usage_map.nodes, usage_map.edges)

    async def search(
        self,
        query: str,
        *,
        type: str = "data_product",
        limit: int = 20,
        offset: int = 0,
    ) -> dict[str, Any]:
        qs = _query_string({"q": query, "type": type, "limit": limit, "offset": offset})
        return await self._http.get(f"/search{qs}")

    async def query(self, id: str, sql: str) -> dict[str, Any]:
        # JWT path: warehouse execute (analytics:execute). Avoid /dataproducts/query (API-key only).
        res = await self._http.post(
            "/dataproducts/warehouse/execute", {"sql": sql, "data_product_ids_hint": [id]}
        )
        body = _unwrap(res)
        if isinstance(body, dict) and body.get("status") == "failed":
            message = body.get("error") or "Warehouse query failed"
            query_id = body.get("query_id")
            raise RuntimeError(f"{message} (query_id={query_id})" if query_id else message)
        rows = body.get("rows", []) if isinstance(body, dict) else []
        return {
            "items": rows,
            "metadata": {
                "data_product_id": id,
                "query_id": body.get("query_id") if isinstance(body, dict) else None,
                "total_rows": body.get("total_count", body.get("row_count", len(rows)))
                if isinstance(body, dict)
                else len(rows),
                "returned_rows": body.get("row_count", len(rows))
                if isinstance(body, dict)
                else len(rows),
                "query_time_ms": body.get("execution_time_ms") if isinstance(body, dict) else None,
            },
        }

    async def list_tables(self, id: str) -> dict[str, Any]:
        # JWT path: warehouse tables list, filtered to this data product.
        res = await self._http.get("/dataproducts/warehouse/tables")
        body = _unwrap(res)
        tables = body.get("tables", []) if isinstance(body, dict) else []
        items = [
            {"name": t.get("sql_name") or t.get("name") or "", "schema": t.get("medallion"), **t}
            for t in tables
            if not t.get("data_product_id") or t.get("data_product_id") == id
        ]
        return {"items": items}

    async def get_queue_info(self, id: str) -> dict[str, Any]:
        if self._get_queue_metadata and callable(self._get_queue_metadata):
            asset = await self.get(id)
            queue_name = _deployment_queue_name(asset) if isinstance(asset, dict) else None
            if not queue_name:
                return {}
            out = self._get_queue_metadata(queue_name)
            return await out if hasattr(out, "__await__") else out
        res = await self._http.get(f"/dataproducts/{id}/queue")
        return res.get("data", res)

    async def get_reader_checkpoint(self, id: str, bot_id: str) -> dict[str, Any]:
        if self._get_reader_checkpoint and callable(self._get_reader_checkpoint):
            out = self._get_reader_checkpoint(_require_queue_name(id, await self.get(id)), bot_id)
            return await out if hasattr(out, "__await__") else out
        res = await self._http.get(f"/dataproducts/{id}/queue/checkpoint?bot_id={bot_id}")
        return res.get("data", res)

    async def _resolve_id(self, id_or_name: str) -> str:
        key = id_or_name.lower()
        cached = self._resolve_cache.get(key)
        if cached:
            return cached
        if _UUID_RE.match(id_or_name):
            self._resolve_cache[key] = id_or_name
            return id_or_name
        res = await self._http.get(f"/dataproducts?search={id_or_name}")
        data = _unwrap(res)
        items = data.get("items", []) if isinstance(data, dict) else []
        matches = [dp for dp in items if dp.get("name") == id_or_name]
        if not matches:
            from .errors import NotFoundError

            raise NotFoundError(
                f"Data product '{id_or_name}' not found",
                resource_type="data_product",
                resource_id=id_or_name,
            )
        resolved = matches[0].get("data_product_id") or matches[0].get("id")
        self._resolve_cache[key] = resolved
        return resolved

    async def get_writer(
        self,
        id_or_name: str,
        *,
        bot_id: Optional[str] = None,
        queue_name: Optional[str] = None,
        transport_mode: EventWriterTransportMode = "default",
    ) -> Any:
        """Async stream writer. Requires stream-bus config; HTTP publish is not supported."""
        dp_id = await self._resolve_id(id_or_name)
        cfg = self._stream_config
        if cfg is not None and getattr(cfg, "is_writable", False):
            from .rstreams import AsyncLoxtepStreamWriter

            queue = queue_name or await self._resolve_queue_name(dp_id)
            if not queue:
                raise ValueError(
                    f"Cannot resolve a stream queue for '{id_or_name}'. Pass queue_name=, "
                    "or deploy the workflow so deployment_bindings.queue_name is populated."
                )
            return AsyncLoxtepStreamWriter(
                cfg,
                bot_id or f"sdk-writer-{id_or_name}",
                queue,
                transport_mode=transport_mode,
                aws_credentials=self._bus_credentials(),
            )
        raise ValueError(
            f"Stream bus configuration missing for data product '{id_or_name}'. "
            "Configure streams= / LEO_* in the AWS account that owns the bus. "
            "HTTP queue publish is not supported."
        )

    async def get_reader(
        self,
        id_or_name: str,
        *,
        bot_id: Optional[str] = None,
        queue_name: Optional[str] = None,
        start: Optional[str] = None,
        batch_size: int = 100,
    ) -> AsyncIterator[dict[str, Any]]:
        """Async reader. Consumes from the bus when readable stream config is
        present, else the HTTP stream endpoint."""
        dp_id = await self._resolve_id(id_or_name)
        cfg = self._stream_config
        if cfg is not None and getattr(cfg, "is_readable", False):
            from .rstreams import AsyncLoxtepStreamReader

            queue = queue_name or await self._resolve_queue_name(dp_id)
            if not queue:
                raise ValueError(
                    f"Cannot resolve a stream queue for '{id_or_name}'. Pass queue_name=, "
                    "or deploy the workflow so deployment_bindings.queue_name is populated."
                )
            return AsyncLoxtepStreamReader(
                cfg,
                bot_id or f"sdk-reader-{id_or_name}",
                queue,
                start=start,
                batch_size=batch_size,
                aws_credentials=self._bus_credentials(),
            )
        return self.stream(dp_id, start=start, batch_size=batch_size)

    async def stream(
        self,
        id: str,
        *,
        start: Optional[str] = None,
        batch_size: int = 100,
    ) -> AsyncIterator[dict[str, Any]]:
        params: dict[str, Any] = {"batch_size": batch_size}
        if start is not None:
            params["start"] = start
        qs = _query_string(params)
        next_url = f"/dataproducts/{id}/stream{qs}"
        while next_url:
            res = await self._http.get(next_url)
            items = res.get("items", []) if isinstance(res, dict) else []
            for item in items:
                yield item
            next_url = res.get("next", "") if isinstance(res, dict) else ""

    async def replay(
        self,
        id: str,
        *,
        start: Optional[str] = None,
        batch_size: int = 100,
    ) -> AsyncIterator[dict[str, Any]]:
        params: dict[str, Any] = {"batch_size": batch_size}
        if start is not None:
            params["start"] = start
        qs = _query_string(params)
        next_url = f"/dataproducts/{id}/replay{qs}"
        while next_url:
            res = await self._http.get(next_url)
            items = res.get("items", []) if isinstance(res, dict) else []
            for item in items:
                yield item
            next_url = res.get("next", "") if isinstance(res, dict) else ""
