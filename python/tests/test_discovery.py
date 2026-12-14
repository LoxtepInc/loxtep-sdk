"""Discovery reads that must match the flat response objects the SDK types name."""

import asyncio
import json
from unittest.mock import AsyncMock, MagicMock

from loxtep.discovery import AsyncDiscoveryApi, DiscoveryApi


def _mcp_http(payload: dict, *, async_client: bool = False):
    body = {
        "success": True,
        "data": {"content": [{"type": "text", "text": json.dumps(payload)}]},
    }
    http = AsyncMock() if async_client else MagicMock()
    http.post.return_value = body
    return http


def test_get_lineage_impact_unwraps_when_data_product_id_is_only_under_data():
    api = DiscoveryApi(
        _mcp_http(
            {
                "success": True,
                "data": {"data_product_id": "dp-1", "downstream_count": 5},
                "message": "lineage loaded",
            }
        )
    )

    result = api.get_lineage_impact("dp-1")

    assert result["data_product_id"] == "dp-1"
    assert result == {"data_product_id": "dp-1", "downstream_count": 5}


def test_get_governance_flags_unwraps_when_data_product_id_is_only_under_data():
    api = DiscoveryApi(
        _mcp_http(
            {
                "success": True,
                "data": {
                    "data_product_id": "dp-1",
                    "classification": "confidential",
                    "pii_fields": ["email"],
                },
                "message": "governance loaded",
            }
        )
    )

    result = api.get_governance_flags("dp-1")

    assert result["data_product_id"] == "dp-1"
    assert result == {
        "data_product_id": "dp-1",
        "classification": "confidential",
        "pii_fields": ["email"],
    }


def test_lineage_and_governance_stay_unchanged_when_flat_or_data_lacks_fields():
    flat = DiscoveryApi(_mcp_http({"data_product_id": "dp-flat", "downstream_count": 1}))
    assert flat.get_lineage_impact("dp-flat") == {
        "data_product_id": "dp-flat",
        "downstream_count": 1,
    }

    partial = {
        "success": True,
        "data": {"data_product_id": "dp-partial"},
        "message": "missing downstream_count",
    }
    assert DiscoveryApi(_mcp_http(partial)).get_lineage_impact("dp-partial") == partial

    partial_flags = {
        "success": True,
        "data": {"data_product_id": "dp-partial", "classification": None},
        "message": "missing pii_fields",
    }
    assert DiscoveryApi(_mcp_http(partial_flags)).get_governance_flags("dp-partial") == partial_flags


def test_async_lineage_and_governance_unwrap_the_same_envelope():
    lineage = AsyncDiscoveryApi(
        _mcp_http(
            {
                "success": True,
                "data": {"data_product_id": "dp-1", "downstream_count": 2},
                "message": "ok",
            },
            async_client=True,
        )
    )
    flags = AsyncDiscoveryApi(
        _mcp_http(
            {
                "success": True,
                "data": {
                    "data_product_id": "dp-1",
                    "classification": None,
                    "pii_fields": None,
                },
                "message": "ok",
            },
            async_client=True,
        )
    )

    assert asyncio.run(lineage.get_lineage_impact("dp-1")) == {
        "data_product_id": "dp-1",
        "downstream_count": 2,
    }
    assert asyncio.run(flags.get_governance_flags("dp-1"))["data_product_id"] == "dp-1"
