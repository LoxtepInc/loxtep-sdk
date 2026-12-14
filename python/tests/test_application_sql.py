from unittest.mock import patch

import pytest

from loxtep import AsyncLoxtepClient, LoxtepClient

PAGE = {
    "query_id": "q1",
    "status": "completed",
    "rows": [{"id": 2}],
    "columns": ["id"],
    "row_count": 1,
    "total_count": 3,
    "execution_time_ms": 2,
}
SQL = "SELECT id FROM customers WHERE name = ? ORDER BY id"


def test_bound_page():
    with LoxtepClient(api_url="https://api.example.com") as client:
        with patch.object(client._http, "post", return_value={"data": PAGE}) as post:
            result = client.query.sql(SQL, parameters=["O'Brien"], limit=1, offset=1)
            assert result == {**PAGE, "next_offset": 2}
            post.assert_called_once_with(
                "/dataproducts/warehouse/execute",
                {"sql": SQL, "parameters": ["O'Brien"], "limit": 1, "offset": 1},
            )


@pytest.mark.parametrize(
    "change",
    [
        {"status": "partial"},
        {"sampled": True},
        {"status": "failed"},
        {"total_count": None},
        {"files_expected": 2, "files_read": 1},
        {"rows": []},
    ],
)
def test_incomplete_page(change):
    with LoxtepClient(api_url="https://api.example.com") as client:
        with patch.object(client._http, "post", return_value={**PAGE, **change}):
            with pytest.raises(RuntimeError, match="q1"):
                client.query.sql(SQL, limit=1)


@pytest.mark.asyncio
async def test_async_page():
    async with AsyncLoxtepClient(api_url="https://api.example.com") as client:
        with patch.object(client._http, "post", return_value=PAGE):
            result = await client.query.sql(SQL, parameters=["A"], limit=1, offset=2)
            assert result["next_offset"] is None


def test_instance_table_and_named_query():
    with LoxtepClient(api_url="https://api.example.com") as client:
        with patch.object(client._http, "post", return_value={**PAGE, "total_count": 1}) as post:
            client.query.run("overview", instance_id="i", parameters=[2])
            post.assert_called_once_with(
                "/dataproducts/warehouse/application",
                {
                    "name": "overview",
                    "instance_id": "i",
                    "parameters": [2],
                    "limit": 100,
                    "offset": 0,
                },
            )
            client.table("a.b", instance_id="i", execution="instance").select("id").where(
                'a"b', "O'Brien"
            ).where("x", None).order_by("id", "desc").limit(1).execute()
            post.assert_called_with(
                "/dataproducts/warehouse/application",
                {
                    "instance_id": "i",
                    "parameters": ["O'Brien"],
                    "limit": 1,
                    "offset": 0,
                    "sql": 'SELECT "id" FROM "a.b" WHERE "a""b" = ? AND "x" IS NULL ORDER BY "id" DESC',
                },
            )
            with pytest.raises(ValueError, match="instance_id"):
                client.query.sql("SELECT 1", execution="instance")


@pytest.mark.asyncio
async def test_published_and_grant_routes():
    async with AsyncLoxtepClient(api_url="https://api.example.com") as client:
        with patch.object(client._http, "post", return_value={"data": {"revoked": True}}) as post:
            scope = {"instance_id": "i", "api_token_id": "t", "operation": "revoke"}
            assert await client.query.grants(**scope) == {"revoked": True}
            post.assert_awaited_once_with("/dataproducts/warehouse/grants", scope)
            post.return_value = {**PAGE, "total_count": 1, "cache": "hit"}
            assert (await client.query.run("catalog", instance_id="i"))["cache"] == "hit"
            post.assert_awaited_with(
                "/dataproducts/warehouse/application",
                {
                    "instance_id": "i",
                    "name": "catalog",
                    "parameters": [],
                    "limit": 100,
                    "offset": 0,
                },
            )
