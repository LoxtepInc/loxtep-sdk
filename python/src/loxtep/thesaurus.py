"""
Thesaurus API (LOX-1476 + Phase 2 meaning parity).
list_terms / get_term / create_term / update_term / delete_term /
sync_vocabulary / create_enterprise_override / resolve_canonical_key /
resolve_canonical_key_matches / append_synonym.

Backend:
  GET|POST /graph/organizations/:organization_id/thesaurus
  GET|PUT|DELETE /graph/organizations/:organization_id/thesaurus/:term_id
  POST /graph/organizations/:organization_id/thesaurus/sync
  POST /graph/organizations/:organization_id/thesaurus/synonyms
"""

from __future__ import annotations

from typing import Any, Mapping, Optional
from urllib.parse import quote

from .errors import AmbiguousCanonicalKeyError, LoxtepError
from .http_client import AsyncLoxtepHttpClient, LoxtepHttpClient


def _unwrap(res: Any) -> Any:
    return res.get("data", res) if isinstance(res, dict) else res


def _terms(res: Any) -> list[dict[str, Any]]:
    data = _unwrap(res)
    terms = data.get("terms") if isinstance(data, dict) else None
    return terms if isinstance(terms, list) else []


_ABSENT = object()


def _invalid_resolve(message: str) -> None:
    raise LoxtepError(message, code="THESAURUS_RESOLVE_RESPONSE_INVALID")


def _read_candidate(term: Any, index: int) -> dict[str, Any]:
    if not isinstance(term, dict):
        _invalid_resolve(f"thesaurus resolve term {index} is not an object")
    canonical_key = term.get("canonical_key")
    term_id = term.get("term_id")
    if not isinstance(canonical_key, str) or canonical_key == "":
        _invalid_resolve(f"thesaurus resolve term {index} is missing canonical_key")
    if not isinstance(term_id, str) or term_id == "":
        _invalid_resolve(f"thesaurus resolve term {index} is missing term_id")
    if "term_uri" in term and term["term_uri"] is not None and not isinstance(term["term_uri"], str):
        _invalid_resolve(f"thesaurus resolve term {index} term_uri is not a string")
    precedence = term["precedence"] if "precedence" in term else None
    if precedence is not None and (isinstance(precedence, bool) or not isinstance(precedence, (int, float))):
        _invalid_resolve(f"thesaurus resolve term {index} precedence is not a number")
    term_uri = term.get("term_uri")
    return {
        "canonical_key": canonical_key,
        "term_id": term_id,
        "term_uri": term_uri if isinstance(term_uri, str) else None,
        "precedence": precedence,
    }


def _resolution_from_body(res: Any) -> dict[str, Any]:
    data = res.get("data") if isinstance(res, dict) else None
    if not isinstance(data, dict):
        _invalid_resolve("thesaurus resolve response missing data")
    terms = data.get("terms", _ABSENT)
    if not isinstance(terms, list):
        _invalid_resolve("thesaurus resolve response missing terms")
    flag = data.get("ambiguous", _ABSENT)
    if flag is not _ABSENT and not isinstance(flag, bool):
        _invalid_resolve("thesaurus resolve response ambiguous is not a boolean")
    if flag is False and len(terms) > 1:
        _invalid_resolve("thesaurus resolve response says unambiguous but returned multiple terms")
    if flag is True and len(terms) < 2:
        _invalid_resolve("thesaurus resolve response says ambiguous but returned fewer than two terms")
    candidates = [_read_candidate(term, index) for index, term in enumerate(terms)]
    count = len(candidates)
    return {
        "ambiguous": count > 1,
        "match_count": count,
        "canonical_key": candidates[0]["canonical_key"] if count == 1 else None,
        "candidates": candidates,
    }


def _require_resolve_key(key_or_alias: str) -> None:
    if not isinstance(key_or_alias, str) or key_or_alias == "":
        raise ValueError("key_or_alias is required")


def _resolve_url(org: str, key_or_alias: str) -> str:
    return f"{_thesaurus_base(org)}?resolve={quote(key_or_alias, safe='')}"


def _raise_if_ambiguous(key_or_alias: str, resolution: dict[str, Any]) -> Optional[str]:
    if resolution["ambiguous"]:
        count = resolution["match_count"]
        raise AmbiguousCanonicalKeyError(
            f'Ambiguous: {count} thesaurus terms match "{key_or_alias}".',
            {
                "key_or_alias": key_or_alias,
                "match_count": count,
                "candidates": resolution["candidates"],
            },
        )
    return resolution["canonical_key"]


def _thesaurus_base(org: str) -> str:
    return f"/graph/organizations/{quote(org)}/thesaurus"


def _create_term_body(input: Mapping[str, Any]) -> dict[str, Any]:
    body: dict[str, Any] = {
        "canonical_key": input["canonical_key"],
        "scheme": input.get("scheme", "field"),
        "precedence": input.get("precedence", 100),
        "aliases": list(input.get("aliases") or []),
    }
    for key in ("definition", "broader", "narrower", "related", "domain"):
        if key in input:
            body[key] = input[key]
    return body


def _update_term_body(input: Mapping[str, Any]) -> dict[str, Any]:
    body: dict[str, Any] = {}
    for key, value in input.items():
        if key == "organization_id":
            continue
        body[key] = value
    return body


def _enterprise_override_body(input: Mapping[str, Any]) -> dict[str, Any]:
    body: dict[str, Any] = {
        "canonical_key": input["canonical_key"],
        "enterprise_definition": input["enterprise_definition"],
        "divergence_reason": input["divergence_reason"],
        "is_override": True,
        "override_source": input.get("override_source", "manual"),
        "scheme": input.get("scheme", "field"),
        "precedence": input.get("precedence", 100),
        "aliases": list(input.get("aliases") or []),
    }
    for key in (
        "definition",
        "broader",
        "narrower",
        "related",
        "baseline_assumption",
        "linked_data_product_ids",
    ):
        if key in input:
            body[key] = input[key]
    return body


def _delete_result(res: Any) -> dict[str, Any]:
    warnings = res.get("warnings") if isinstance(res, dict) else None
    out: dict[str, Any] = {"term": _unwrap(res)}
    if warnings is not None:
        out["warnings"] = warnings
    return out


class ThesaurusApi:
    """Sync thesaurus surface."""

    def __init__(self, http: LoxtepHttpClient, organization_id: Optional[str] = None) -> None:
        self._http = http
        self._organization_id = organization_id

    def _resolve_org(self, org_id: Optional[str] = None) -> str:
        org = org_id or self._organization_id
        if not org:
            raise ValueError("organization_id required (pass org_id or set it on the client)")
        return org

    def list_terms(self, org_id: Optional[str] = None) -> list[dict[str, Any]]:
        org = self._resolve_org(org_id)
        return _terms(self._http.get(_thesaurus_base(org)))

    def get_term(self, term_id: str, org_id: Optional[str] = None) -> dict[str, Any]:
        if not term_id:
            raise ValueError("term_id is required")
        org = self._resolve_org(org_id)
        res = self._http.get(f"{_thesaurus_base(org)}/{quote(term_id)}")
        return _unwrap(res)

    def create_term(self, input: Mapping[str, Any]) -> dict[str, Any]:
        if not input.get("canonical_key"):
            raise ValueError("canonical_key is required")
        org = self._resolve_org(input.get("organization_id"))
        res = self._http.post(_thesaurus_base(org), _create_term_body(input))
        return _unwrap(res)

    def update_term(self, term_id: str, input: Mapping[str, Any]) -> dict[str, Any]:
        if not term_id:
            raise ValueError("term_id is required")
        org = self._resolve_org(input.get("organization_id"))
        res = self._http.put(
            f"{_thesaurus_base(org)}/{quote(term_id)}",
            _update_term_body(input),
        )
        return _unwrap(res)

    def delete_term(self, term_id: str, org_id: Optional[str] = None) -> dict[str, Any]:
        if not term_id:
            raise ValueError("term_id is required")
        org = self._resolve_org(org_id)
        res = self._http.delete(f"{_thesaurus_base(org)}/{quote(term_id)}")
        return _delete_result(res)

    def sync_vocabulary(self, input: Mapping[str, Any]) -> dict[str, Any]:
        org = self._resolve_org(input.get("organization_id"))
        body = {
            "domain": input["domain"],
            "terms": input["terms"],
            "mode": input["mode"],
            "dry_run": input.get("dry_run", False),
        }
        res = self._http.post(f"{_thesaurus_base(org)}/sync", body)
        return _unwrap(res)

    def create_enterprise_override(self, input: Mapping[str, Any]) -> dict[str, Any]:
        for key in ("canonical_key", "enterprise_definition", "divergence_reason"):
            if not input.get(key):
                raise ValueError(f"{key} is required")
        org = self._resolve_org(input.get("organization_id"))
        res = self._http.post(_thesaurus_base(org), _enterprise_override_body(input))
        return _unwrap(res)

    def resolve_canonical_key(self, key_or_alias: str, org_id: Optional[str] = None) -> Optional[str]:
        return _raise_if_ambiguous(key_or_alias, self.resolve_canonical_key_matches(key_or_alias, org_id))

    def resolve_canonical_key_matches(self, key_or_alias: str, org_id: Optional[str] = None) -> dict[str, Any]:
        _require_resolve_key(key_or_alias)
        org = self._resolve_org(org_id)
        return _resolution_from_body(self._http.get(_resolve_url(org, key_or_alias)))

    def append_synonym(
        self,
        canonical_key: str,
        alias_path: str,
        *,
        system: Optional[str] = None,
        precedence: int = 100,
        org_id: Optional[str] = None,
    ) -> dict[str, Any]:
        org = self._resolve_org(org_id)
        body = {
            "canonical_key": canonical_key,
            "alias_path": alias_path,
            "system": system,
            "precedence": precedence,
        }
        res = self._http.post(f"{_thesaurus_base(org)}/synonyms", body)
        return _unwrap(res)


class AsyncThesaurusApi:
    """Async thesaurus surface."""

    def __init__(self, http: AsyncLoxtepHttpClient, organization_id: Optional[str] = None) -> None:
        self._http = http
        self._organization_id = organization_id

    def _resolve_org(self, org_id: Optional[str] = None) -> str:
        org = org_id or self._organization_id
        if not org:
            raise ValueError("organization_id required (pass org_id or set it on the client)")
        return org

    async def list_terms(self, org_id: Optional[str] = None) -> list[dict[str, Any]]:
        org = self._resolve_org(org_id)
        return _terms(await self._http.get(_thesaurus_base(org)))

    async def get_term(self, term_id: str, org_id: Optional[str] = None) -> dict[str, Any]:
        if not term_id:
            raise ValueError("term_id is required")
        org = self._resolve_org(org_id)
        res = await self._http.get(f"{_thesaurus_base(org)}/{quote(term_id)}")
        return _unwrap(res)

    async def create_term(self, input: Mapping[str, Any]) -> dict[str, Any]:
        if not input.get("canonical_key"):
            raise ValueError("canonical_key is required")
        org = self._resolve_org(input.get("organization_id"))
        res = await self._http.post(_thesaurus_base(org), _create_term_body(input))
        return _unwrap(res)

    async def update_term(self, term_id: str, input: Mapping[str, Any]) -> dict[str, Any]:
        if not term_id:
            raise ValueError("term_id is required")
        org = self._resolve_org(input.get("organization_id"))
        res = await self._http.put(
            f"{_thesaurus_base(org)}/{quote(term_id)}",
            _update_term_body(input),
        )
        return _unwrap(res)

    async def delete_term(self, term_id: str, org_id: Optional[str] = None) -> dict[str, Any]:
        if not term_id:
            raise ValueError("term_id is required")
        org = self._resolve_org(org_id)
        res = await self._http.delete(f"{_thesaurus_base(org)}/{quote(term_id)}")
        return _delete_result(res)

    async def sync_vocabulary(self, input: Mapping[str, Any]) -> dict[str, Any]:
        org = self._resolve_org(input.get("organization_id"))
        body = {
            "domain": input["domain"],
            "terms": input["terms"],
            "mode": input["mode"],
            "dry_run": input.get("dry_run", False),
        }
        res = await self._http.post(f"{_thesaurus_base(org)}/sync", body)
        return _unwrap(res)

    async def create_enterprise_override(self, input: Mapping[str, Any]) -> dict[str, Any]:
        for key in ("canonical_key", "enterprise_definition", "divergence_reason"):
            if not input.get(key):
                raise ValueError(f"{key} is required")
        org = self._resolve_org(input.get("organization_id"))
        res = await self._http.post(_thesaurus_base(org), _enterprise_override_body(input))
        return _unwrap(res)

    async def resolve_canonical_key(
        self, key_or_alias: str, org_id: Optional[str] = None
    ) -> Optional[str]:
        resolution = await self.resolve_canonical_key_matches(key_or_alias, org_id)
        return _raise_if_ambiguous(key_or_alias, resolution)

    async def resolve_canonical_key_matches(
        self, key_or_alias: str, org_id: Optional[str] = None
    ) -> dict[str, Any]:
        _require_resolve_key(key_or_alias)
        org = self._resolve_org(org_id)
        return _resolution_from_body(await self._http.get(_resolve_url(org, key_or_alias)))

    async def append_synonym(
        self,
        canonical_key: str,
        alias_path: str,
        *,
        system: Optional[str] = None,
        precedence: int = 100,
        org_id: Optional[str] = None,
    ) -> dict[str, Any]:
        org = self._resolve_org(org_id)
        body = {
            "canonical_key": canonical_key,
            "alias_path": alias_path,
            "system": system,
            "precedence": precedence,
        }
        res = await self._http.post(f"{_thesaurus_base(org)}/synonyms", body)
        return _unwrap(res)
