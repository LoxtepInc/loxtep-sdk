"""Query facade (MCP: loxtep_query)."""

from __future__ import annotations

from dataclasses import dataclass
from inspect import isawaitable
from typing import Any, Callable, Literal

from .catalog import CatalogApi
from .discovery import DiscoveryApi


@dataclass
class QueryFacade:
    _post: Callable[..., Any]
    catalog: CatalogApi
    discovery: DiscoveryApi
    _query: Callable[..., Any]
    _list_tables: Callable[..., Any]
    _search: Callable[..., Any]

    def query(self, *args: Any, **kwargs: Any) -> Any:
        return self._query(*args, **kwargs)

    def list_tables(self, *args: Any, **kwargs: Any) -> Any:
        return self._list_tables(*args, **kwargs)

    def search(self, *args: Any, **kwargs: Any) -> Any:
        return self._search(*args, **kwargs)

    def grants(
        self,
        *,
        operation: Literal["get", "replace", "revoke"],
        api_token_id: str,
        instance_id: str,
        policy: dict[str, Any] | None = None,
    ) -> Any:
        body: dict[str, Any] = {
            "operation": operation,
            "instance_id": instance_id,
            "api_token_id": api_token_id,
        }
        if policy is not None:
            body["policy"] = policy
        response = self._post("/dataproducts/warehouse/grants", body)
        if isawaitable(response):

            async def read_grant() -> Any:
                result = await response
                return result.get("data", result)

            return read_grant()
        return response.get("data", response)

    def run(
        self,
        name: str,
        *,
        instance_id: str,
        parameters: list[str | int | float | bool | None] | None = None,
        limit: int = 100,
        offset: int = 0,
    ) -> Any:
        return self._execute(
            {
                "name": name,
                "instance_id": instance_id,
                "parameters": parameters or [],
                "limit": limit,
                "offset": offset,
            },
            "instance",
        )

    def sql(
        self,
        sql: str,
        *,
        parameters: list[str | int | float | bool | None] | None = None,
        instance_id: str | None = None,
        domain_id: str | None = None,
        execution: Literal["warehouse", "instance"] = "warehouse",
        limit: int = 100,
        offset: int = 0,
    ) -> Any:
        """Execute one complete page. Await this method with AsyncLoxtepClient."""
        body: dict[str, Any] = {
            "sql": sql,
            "parameters": parameters or [],
            "limit": limit,
            "offset": offset,
        }
        if instance_id is not None:
            body["instance_id"] = instance_id
        if domain_id is not None:
            body["domain_id"] = domain_id
        return self._execute(body, execution)

    def _execute(self, body: dict[str, Any], execution: str) -> Any:
        if execution not in ("instance", "warehouse"):
            raise ValueError("Unknown SQL execution target")
        if execution == "instance" and (not body.get("instance_id") or "domain_id" in body):
            raise ValueError("Instance queries require instance_id and use the grant scope")
        limit, offset = body["limit"], body["offset"]
        route = "application" if execution == "instance" else "execute"
        response = self._post("/dataproducts/warehouse/" + route, body)
        if isawaitable(response):

            async def read_page() -> dict[str, Any]:
                return _sql_page(await response, limit, offset)

            return read_page()
        return _sql_page(response, limit, offset)


def _sql_page(response: dict[str, Any], limit: int, offset: int) -> dict[str, Any]:
    page = response.get("data", response)
    rows = page.get("rows")
    total = page.get("total_count")
    if (
        page.get("status") != "completed"
        or page.get("sampled")
        or page.get("applied_caps") is not None
        or page.get("error")
        or ("files_expected" in page and page.get("files_read") != page["files_expected"])
        or not page.get("query_id")
        or not isinstance(page.get("columns"), list)
        or not isinstance(page.get("execution_time_ms"), (int, float))
        or not isinstance(rows, list)
        or len(rows) != page.get("row_count")
        or type(total) is not int
        or total < 0
        or len(rows) != min(limit, max(0, total - offset))
    ):
        message = page.get("error") or "Warehouse did not return a complete SQL page"
        raise RuntimeError(f"{message} (query_id={page.get('query_id')})")
    end = offset + len(rows)
    return {**page, "next_offset": end if end < total else None}


def _identifier(name: str) -> str:
    if not name or "\0" in name:
        raise ValueError("Expected a column or table name")
    return '"' + name.replace('"', '""') + '"'


class TableQuery:
    def __init__(self, query: QueryFacade, name: str, options: dict[str, Any]):
        self._query = query
        self._name = _identifier(name)
        self._options = options
        self._fields = "*"
        self._filters: list[str] = []
        self._values: list[str | int | float | bool | None] = []
        self._order: list[str] = []

    def select(self, *fields: str) -> TableQuery:
        self._fields = ", ".join(map(_identifier, fields)) or "*"
        return self

    def where(self, field: str, value: str | int | float | bool | None) -> TableQuery:
        self._filters.append(_identifier(field) + (" IS NULL" if value is None else " = ?"))
        if value is not None:
            self._values.append(value)
        return self

    def order_by(self, field: str, direction: Literal["asc", "desc"] = "asc") -> TableQuery:
        if direction not in ("asc", "desc"):
            raise ValueError("Invalid sort direction")
        self._order.append(_identifier(field) + " " + direction.upper())
        return self

    def limit(self, value: int) -> TableQuery:
        self._options["limit"] = value
        return self

    def offset(self, value: int) -> TableQuery:
        self._options["offset"] = value
        return self

    def execute(self) -> Any:
        sql = f"SELECT {self._fields} FROM {self._name}"
        if self._filters:
            sql += " WHERE " + " AND ".join(self._filters)
        if self._order:
            sql += " ORDER BY " + ", ".join(self._order)
        return self._query.sql(sql, parameters=self._values.copy(), **self._options)
