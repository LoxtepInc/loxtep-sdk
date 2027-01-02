from unittest.mock import AsyncMock, Mock

import pytest

from loxtep.client import AsyncLoxtepClient, LoxtepClient

GRAPH = "/workflows/workflows/workflow/graph?project_id=project"


@pytest.mark.parametrize("instance", ["stage", "production", None])
def test_graph_instance(instance):
    client = LoxtepClient("https://example.invalid", instance_id=instance, get_token=lambda: None)
    client._http.get = Mock(return_value={"data": {}})
    client.build.workflows.get_graph("workflow", "project")
    client._http.get.assert_called_once_with(GRAPH + (f"&instance_id={instance}" if instance else ""))


@pytest.mark.asyncio
@pytest.mark.parametrize("instance", ["stage", "production", None])
async def test_async_graph_instance(instance):
    client = AsyncLoxtepClient("https://example.invalid", instance_id=instance, get_token=lambda: None)
    client._http.get = AsyncMock(return_value={"data": {}})
    await client.build.workflows.get_graph("workflow", "project")
    client._http.get.assert_awaited_once_with(GRAPH + (f"&instance_id={instance}" if instance else ""))
