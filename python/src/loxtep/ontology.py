"""Ontology relationship discovery and accept.

POST /graph/relationships/discover — omit ``limit`` when absent.
POST /graph/relationships/accept — omit ``data_product_id`` when absent.
"""

from __future__ import annotations

from typing import Any, Mapping, Optional
from urllib.parse import quote, urlencode

from .http_client import AsyncLoxtepHttpClient, LoxtepHttpClient


def _unwrap(res: Any) -> Any:
    return res.get("data", res) if isinstance(res, dict) else res


def _discover_body(payload: Optional[Mapping[str, Any]]) -> dict[str, Any]:
    body: dict[str, Any] = {}
    if payload and payload.get("limit") is not None:
        body["limit"] = payload["limit"]
    return body


def _accept_body(payload: Mapping[str, Any]) -> dict[str, Any]:
    body: dict[str, Any] = {"relationships": payload.get("relationships") or []}
    if payload.get("data_product_id") is not None:
        body["data_product_id"] = payload["data_product_id"]
    return body


def _resolve_org(default_org: Optional[str], override: Optional[str]) -> str:
    org = override or default_org
    if not org:
        raise ValueError(
            "organization_id is required for ontology calls "
            "(set it on the client or pass it explicitly)"
        )
    return org


def _concepts_path(org: str, filters: Optional[Mapping[str, Any]]) -> str:
    path = f"/graph/organizations/{quote(org, safe='')}/ontology/concepts"
    params: dict[str, str] = {}
    if filters:
        if filters.get("namespace"):
            params["namespace"] = str(filters["namespace"])
        if filters.get("node_type"):
            params["node_type"] = str(filters["node_type"])
    return f"{path}?{urlencode(params)}" if params else path


def _concepts_result(res: Any) -> dict[str, Any]:
    data = _unwrap(res)
    if isinstance(data, list):
        return {"concepts": data, "total": len(data)}
    if not isinstance(data, dict):
        raise ValueError(f"Unexpected ontology list_concepts response: {type(data).__name__}")
    concepts = data.get("concepts") or []
    total = data.get("total")
    return {"concepts": concepts, "total": len(concepts) if total is None else total}


class OntologyApi:
    def __init__(self, http: LoxtepHttpClient, organization_id: Optional[str] = None) -> None:
        self._http = http
        self._organization_id = organization_id

    def list_concepts(self, filters: Optional[Mapping[str, Any]] = None) -> Any:
        """GET /graph/organizations/{org}/ontology/concepts (filters: namespace, node_type)."""
        org = _resolve_org(self._organization_id, (filters or {}).get("organization_id"))
        return _concepts_result(self._http.get(_concepts_path(org, filters)))

    def discover_ontology_relationships(self, payload: Optional[Mapping[str, Any]] = None) -> Any:
        return _unwrap(self._http.post("/graph/relationships/discover", _discover_body(payload)))

    def accept_ontology_relationships(self, payload: Mapping[str, Any]) -> Any:
        return _unwrap(self._http.post("/graph/relationships/accept", _accept_body(payload)))


class AsyncOntologyApi:
    def __init__(
        self, http: AsyncLoxtepHttpClient, organization_id: Optional[str] = None
    ) -> None:
        self._http = http
        self._organization_id = organization_id

    async def list_concepts(self, filters: Optional[Mapping[str, Any]] = None) -> Any:
        """GET /graph/organizations/{org}/ontology/concepts (filters: namespace, node_type)."""
        org = _resolve_org(self._organization_id, (filters or {}).get("organization_id"))
        return _concepts_result(await self._http.get(_concepts_path(org, filters)))

    async def discover_ontology_relationships(
        self, payload: Optional[Mapping[str, Any]] = None
    ) -> Any:
        return _unwrap(
            await self._http.post("/graph/relationships/discover", _discover_body(payload))
        )

    async def accept_ontology_relationships(self, payload: Mapping[str, Any]) -> Any:
        return _unwrap(await self._http.post("/graph/relationships/accept", _accept_body(payload)))
