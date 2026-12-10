"""
Exchange a long-lived ``lxat_`` secret for a short control-plane JWT and bus STS.

No browser and no user refresh token. Call it again when the session is inside
60 seconds of expiry. The same credential dict is updated in place so an open
stream writer can rebuild its boto clients on the next flush.
"""

from __future__ import annotations

import time
from datetime import datetime
from typing import Any, Callable, MutableMapping, Optional

import httpx

OnCredentials = Callable[[MutableMapping[str, str]], None]
RequestFn = Callable[..., httpx.Response]


def _auth_url(api_url: str) -> str:
    return f"{api_url.rstrip('/')}/organizations/auth/api-token"


def _error_message(response: httpx.Response) -> str:
    try:
        body = response.json()
    except Exception:
        return response.reason_phrase or f"api-token exchange failed ({response.status_code})"
    raw = body.get("error") if isinstance(body, dict) else None
    if isinstance(raw, str) and raw:
        return raw
    if isinstance(raw, dict) and raw.get("message"):
        return str(raw["message"])
    return response.reason_phrase or f"api-token exchange failed ({response.status_code})"


def exchange_api_token(
    api_url: str,
    api_token: str,
    *,
    instance_id: Optional[str] = None,
    timeout: float = 30.0,
    request: Optional[RequestFn] = None,
) -> dict[str, Any]:
    """POST ``/organizations/auth/api-token`` and require bus credentials."""
    url = _auth_url(api_url)
    body: dict[str, Any] = {}
    if instance_id:
        body["instance_id"] = instance_id
    headers = {
        "Content-Type": "application/json",
        "Authorization": f"Bearer {api_token}",
    }
    try:
        if request is not None:
            response = request("POST", url, headers=headers, json=body, timeout=timeout)
        else:
            response = httpx.post(url, headers=headers, json=body, timeout=timeout)
    except httpx.HTTPError as exc:
        raise RuntimeError(f"POST {url} failed: {exc}") from exc

    try:
        payload = response.json()
    except Exception:
        payload = {}
    if response.status_code >= 400:
        raise RuntimeError(_error_message(response))
    data = payload.get("data") if isinstance(payload, dict) else None
    if not (isinstance(payload, dict) and payload.get("success") is True and isinstance(data, dict)):
        raise RuntimeError("Invalid api-token exchange response")
    access_token = data.get("access_token")
    aws = data.get("aws_credentials")
    if not isinstance(access_token, str) or not access_token:
        raise RuntimeError("Invalid api-token exchange response")
    if not isinstance(aws, dict) or not aws.get("access_key_id"):
        raise RuntimeError("Invalid api-token exchange response")
    return data


def _expiry_seconds(expires_in: object, aws: dict[str, Any]) -> int:
    now = int(time.time())
    try:
        jwt_exp = now + int(expires_in)  # type: ignore[arg-type]
    except (TypeError, ValueError):
        jwt_exp = now + 900
    raw = aws.get("expiration")
    if not isinstance(raw, str) or not raw:
        return jwt_exp
    try:
        sts = datetime.fromisoformat(raw.replace("Z", "+00:00"))
    except ValueError:
        return jwt_exp
    return min(jwt_exp, int(sts.timestamp()))


class ApiTokenSession:
    """Sync session. ``get_token`` re-exchanges within 60s of JWT or STS expiry."""

    def __init__(
        self,
        api_url: str,
        api_token: str,
        *,
        instance_id: Optional[str] = None,
        credentials: Optional[MutableMapping[str, str]] = None,
        on_credentials: Optional[OnCredentials] = None,
        request: Optional[RequestFn] = None,
        timeout: float = 30.0,
    ) -> None:
        self._api_url = api_url
        self._api_token = api_token
        self._instance_id = instance_id
        self._credentials: MutableMapping[str, str] = credentials if credentials is not None else {}
        self._on_credentials = on_credentials
        self._request = request
        self._timeout = timeout
        self._access_token: Optional[str] = None
        self._expires_at = 0

    def get_token(self) -> Optional[str]:
        now = int(time.time())
        if not self._access_token or self._expires_at - now < 60:
            self._exchange()
        return self._access_token

    def _exchange(self) -> None:
        data = exchange_api_token(
            self._api_url,
            self._api_token,
            instance_id=self._instance_id,
            timeout=self._timeout,
            request=self._request,
        )
        aws = data["aws_credentials"]
        assert isinstance(aws, dict)
        fresh = {
            "access_key_id": str(aws["access_key_id"]),
            "secret_access_key": str(aws.get("secret_access_key") or ""),
        }
        token = aws.get("session_token")
        if isinstance(token, str) and token:
            fresh["session_token"] = token
        self._credentials.clear()
        self._credentials.update(fresh)
        if self._on_credentials is not None:
            self._on_credentials(self._credentials)
        self._expires_at = _expiry_seconds(data.get("expires_in"), aws)
        access = data.get("access_token")
        self._access_token = access if isinstance(access, str) else None
