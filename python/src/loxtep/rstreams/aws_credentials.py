"""Map exchanged STS credentials onto boto3 client kwargs.

Writers and readers keep the same dict the API-token session updates. A new
session token means the next call builds a new client; boto3 copies keys at
construction time.
"""

from __future__ import annotations

from typing import Any, Mapping, Optional


def session_token(credentials: Optional[Mapping[str, str]]) -> Optional[str]:
    """Stable marker for the keys currently in ``credentials``.

    ``None`` means no explicit keys (default boto chain). An empty string means
    long-lived keys with no session token, so a later STS token is a change.
    """
    if not credentials:
        return None
    token = credentials.get("session_token")
    if isinstance(token, str) and token:
        return token
    access = credentials.get("access_key_id")
    if isinstance(access, str) and access:
        return ""
    return None


def boto_client_kwargs(region: str, credentials: Optional[Mapping[str, str]]) -> dict[str, Any]:
    kwargs: dict[str, Any] = {"region_name": region}
    if not credentials:
        return kwargs
    access = credentials.get("access_key_id")
    secret = credentials.get("secret_access_key")
    if not (isinstance(access, str) and access and isinstance(secret, str) and secret):
        return kwargs
    kwargs["aws_access_key_id"] = access
    kwargs["aws_secret_access_key"] = secret
    token = credentials.get("session_token")
    if isinstance(token, str) and token:
        kwargs["aws_session_token"] = token
    return kwargs
