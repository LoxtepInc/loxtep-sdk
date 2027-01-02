"""Reader checkpoints come from the bot's saved read position (LoxtepInc/loxtep#6559)."""

import asyncio

import httpx
import pytest

from loxtep import AsyncLoxtepClient, LoxtepClient
from loxtep.errors import LoxtepError

EID = "z/2026/12/31/00/00/1798675200000-0000001"
INSTANCE = "11111111-1111-4111-8111-111111111111"


class Api:
    """Serves the node checkpoint and one data product; records requests."""

    def __init__(self, data, status=200, asset=None):
        self.data, self.status, self.asset, self.requests = data, status, asset, []

    def __call__(self, request):
        self.requests.append(request)
        if "/source-checkpoint/" in request.url.path:
            return httpx.Response(self.status, json={"success": self.status < 400, "data": self.data})
        return httpx.Response(200, json={"success": True, "data": self.asset})


def call(kind, api, method):
    """Run ``method(client)`` on a sync or async client backed by ``api``."""
    transport = httpx.MockTransport(api)
    if kind == "sync":
        client = LoxtepClient(api_url="https://api.example.com", instance_id=INSTANCE)
        client._http._client = httpx.Client(transport=transport)
        return method(client)

    async def run():
        client = AsyncLoxtepClient(api_url="https://api.example.com", instance_id=INSTANCE)
        client._http._client = httpx.AsyncClient(transport=transport)
        return await method(client)

    return asyncio.run(run())


def node(position, **extra):
    return {"kind": "rstreams", "location": "node", "position": position, "paused": False, "idle": False, **extra}


both = pytest.mark.parametrize("kind", ["sync", "async"])


@both
@pytest.mark.parametrize("queue,bot", [("q-events", "bot-1"), ("queue:Q-Events", "bot:bot-1")])
def test_returns_saved_position_on_the_client_instance(kind, queue, bot):
    api = Api(node({"queue:other": "z/9", "queue:q-events": EID}))
    result = call(kind, api, lambda c: c.observe.get_reader_checkpoint(queue, bot))
    assert result == {"bot_id": bot, "queue_name": queue, "checkpoint": EID, "paused": False, "idle": False}
    assert api.requests[0].url.path == "/app/observe/source-checkpoint/bot-1"
    assert api.requests[0].headers["x-loxtep-instance-id"] == INSTANCE


@both
def test_configured_queue_never_read_is_none(kind):
    result = call(kind, Api(node({"queue:q-events": None})), lambda c: c.observe.get_reader_checkpoint("q-events", "b"))
    assert result["checkpoint"] is None


@both
@pytest.mark.parametrize("data", [node({"queue:other": EID}), {"kind": "native_source", "checkpoint": None}])
def test_queue_the_bot_does_not_read_raises(kind, data):
    with pytest.raises(LoxtepError) as err:
        call(kind, Api(data), lambda c: c.observe.get_reader_checkpoint("q-events", "b"))
    assert err.value.code == "not_a_reader"


@both
def test_failed_read_raises(kind):
    with pytest.raises(LoxtepError) as err:
        call(kind, Api(None, status=404), lambda c: c.observe.get_reader_checkpoint("q-events", "b"))
    assert err.value.status_code == 404


@both
def test_data_product_uses_its_deployed_queue(kind):
    api = Api(node({"queue:q-events": EID}), asset={"deployment_bindings": {"queue_name": "q-events"}})
    result = call(kind, api, lambda c: c.build.data_products.get_reader_checkpoint("dp-1", "bot-1"))
    assert result["queue_name"] == "q-events"
    assert result["checkpoint"] == EID


@both
def test_data_product_without_a_queue_raises(kind):
    with pytest.raises(ValueError, match="deploy the workflow first"):
        call(kind, Api(None, asset={}), lambda c: c.build.data_products.get_reader_checkpoint("dp-1", "bot-1"))
