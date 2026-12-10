"""API-token exchange and session rotation."""

from datetime import datetime, timedelta, timezone

import pytest

from loxtep.api_token import ApiTokenSession, exchange_api_token
from loxtep.client import LoxtepClient


class _Response:
    def __init__(self, status_code: int, payload: dict):
        self.status_code = status_code
        self.reason_phrase = "OK" if status_code < 400 else "error"
        self._payload = payload

    def json(self):
        return self._payload


def _payload(access_token: str, access_key: str, expires_in: int, expiration: str) -> dict:
    return {
        "success": True,
        "data": {
            "access_token": access_token,
            "expires_in": expires_in,
            "role": "integration",
            "aws_credentials": {
                "access_key_id": access_key,
                "secret_access_key": "secret",
                "session_token": "sess",
                "expiration": expiration,
            },
        },
    }


def test_exchange_posts_the_secret_and_instance_id():
    seen = {}

    def request(method, url, headers=None, json=None, timeout=None):
        seen["method"] = method
        seen["url"] = url
        seen["headers"] = headers
        seen["json"] = json
        return _Response(200, _payload("jwt", "ASIA", 900, "2099-01-01T00:00:00Z"))

    data = exchange_api_token(
        "https://apidev.loxtep.io",
        "lxat_abc",
        instance_id="11111111-1111-1111-1111-111111111111",
        request=request,
    )
    assert data["role"] == "integration"
    assert seen["method"] == "POST"
    assert seen["url"] == "https://apidev.loxtep.io/organizations/auth/api-token"
    assert seen["headers"]["Authorization"] == "Bearer lxat_abc"
    assert seen["json"] == {"instance_id": "11111111-1111-1111-1111-111111111111"}


def test_exchange_rejects_a_response_without_bus_credentials():
    def request(method, url, headers=None, json=None, timeout=None):
        return _Response(200, {"success": True, "data": {"access_token": "jwt", "expires_in": 900}})

    with pytest.raises(RuntimeError, match="Invalid api-token exchange response"):
        exchange_api_token("https://apidev.loxtep.io", "lxat_abc", request=request)


def test_session_reexchanges_inside_60s_and_updates_the_same_credential_dict():
    soon = (datetime.now(timezone.utc) + timedelta(seconds=30)).isoformat()
    later = (datetime.now(timezone.utc) + timedelta(seconds=900)).isoformat()
    calls = {"n": 0}

    def request(method, url, headers=None, json=None, timeout=None):
        calls["n"] += 1
        if calls["n"] == 1:
            return _Response(200, _payload("jwt-1", "OLD", 30, soon))
        return _Response(200, _payload("jwt-2", "NEW", 900, later))

    held = {}
    session = ApiTokenSession(
        "https://apidev.loxtep.io",
        "lxat_abc",
        credentials=held,
        request=request,
    )
    assert session.get_token() == "jwt-1"
    assert held["access_key_id"] == "OLD"
    assert session.get_token() == "jwt-2"
    assert held["access_key_id"] == "NEW"
    assert calls["n"] == 2


def test_client_accepts_api_token_auth_without_exchanging_at_construction(monkeypatch):
    def boom(*_args, **_kwargs):
        raise AssertionError("exchanged during construction")

    monkeypatch.setattr("loxtep.api_token.httpx.post", boom)
    client = LoxtepClient(
        "https://apidev.loxtep.io",
        auth={"type": "api_token", "token": "lxat_abc"},
        instance_id="11111111-1111-1111-1111-111111111111",
    )
    assert client.auth == {"type": "api_token", "token": "lxat_abc"}
    assert client.instance_id == "11111111-1111-1111-1111-111111111111"
