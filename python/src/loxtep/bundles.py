"""
Semantic bundles API (Phase 2 + package stage cutover).
MCP: import_semantic_bundle → client.meaning.bundles.import_
MCP: export_semantic_bundle → client.meaning.bundles.export_

  POST /semantic-layer/bundles/import
  GET  /semantic-layer/bundles/export

Note: Python uses ``import_`` / ``export_`` because ``import``/``export`` are
keywords or reserved. Node SDK exposes ``.import`` / ``.export``.
"""

from __future__ import annotations

import re
from typing import Any, Mapping, Optional
from urllib.parse import urlencode

from .errors import LoxtepError
from .http_client import AsyncLoxtepHttpClient, LoxtepHttpClient

BUNDLES_IMPORT_PATH = "/semantic-layer/bundles/import"
BUNDLES_EXPORT_PATH = "/semantic-layer/bundles/export"

SEMANTIC_BUNDLE_ARTIFACT_TYPES = frozenset(
    {
        "canonical_schema",
        "canonical_shape",
        "lexicon_entry",
        "thesaurus_entry",
        "concept_scheme",
        "ontology_concept",
        "ontology_relationship",
        "metric_definition",
        "classification_policy",
        "source_schema",
        "canonical_mapping",
        "semantic_attachment",
    }
)

_UUID = re.compile(
    r"^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-"
    r"[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000)$"
)

_BUNDLE_FIELDS = (
    "bundle_version",
    "organization_id",
    "domain_id",
    "label",
    "exported_at",
    "meaning_status",
    "provenance",
    "artifacts",
)


def _require_uuid(value: Any, path: str) -> None:
    if not isinstance(value, str):
        raise ValueError(f"{path} expected string")
    if _UUID.match(value) is None:
        raise ValueError(f"{path} expected uuid")


def assert_semantic_bundle(bundle: Any) -> None:
    """Reject a bundle that is not the ADR 0008 envelope.

    Does not rewrite flat artifact_id / artifact_type fields into an envelope.
    """
    if not isinstance(bundle, Mapping):
        raise ValueError("bundle expected object")
    if bundle.get("bundle_version") != "1.0.0":
        raise ValueError('bundle.bundle_version expected "1.0.0"')
    _require_uuid(bundle.get("organization_id"), "bundle.organization_id")
    if "domain_id" in bundle and bundle.get("domain_id") is not None:
        _require_uuid(bundle.get("domain_id"), "bundle.domain_id")
    if "meaning_status" in bundle and bundle.get("meaning_status") is not None:
        if bundle.get("meaning_status") != "published":
            raise ValueError("bundle.meaning_status invalid option")
    if "provenance" in bundle and bundle.get("provenance") is not None:
        provenance = bundle.get("provenance")
        if not isinstance(provenance, Mapping):
            raise ValueError("bundle.provenance expected object")
        if provenance.get("origin") not in ("agent", "import", "induction", "person"):
            raise ValueError("bundle.provenance.origin invalid option")
    artifacts = bundle.get("artifacts")
    if not isinstance(artifacts, list) or len(artifacts) == 0:
        raise ValueError("bundle.artifacts expected non-empty array")
    for index, artifact in enumerate(artifacts):
        prefix = f"bundle.artifacts[{index}]"
        if not isinstance(artifact, Mapping):
            raise ValueError(f"{prefix} expected object")
        envelope = artifact.get("envelope")
        if not isinstance(envelope, Mapping):
            raise ValueError(f"{prefix}.envelope expected object")
        artifact_id = envelope.get("artifact_id")
        if not isinstance(artifact_id, str) or artifact_id == "":
            raise ValueError(f"{prefix}.envelope.artifact_id expected string")
        _require_uuid(envelope.get("organization_id"), f"{prefix}.envelope.organization_id")
        version = envelope.get("version")
        if version is not None and (not isinstance(version, str) or version == ""):
            raise ValueError(f"{prefix}.envelope.version expected string")
        artifact_type = artifact.get("artifactType")
        if not isinstance(artifact_type, str) or artifact_type not in SEMANTIC_BUNDLE_ARTIFACT_TYPES:
            raise ValueError(f"{prefix}.artifactType invalid option")
        if not isinstance(artifact.get("payload"), Mapping):
            raise ValueError(f"{prefix}.payload expected object")


def semantic_bundle_from_export(exported: Mapping[str, Any]) -> dict[str, Any]:
    """Portable bundle from an export response. Drops completeness and s3_archive."""
    bundle = {key: exported[key] for key in _BUNDLE_FIELDS if key in exported}
    assert_semantic_bundle(bundle)
    return bundle


def read_exported_semantic_bundle(value: Any) -> dict[str, Any]:
    """Read a GET /bundles/export body. Throws when the portable bundle is flat or absent."""
    assert_semantic_bundle(value)
    if not isinstance(value, Mapping):
        raise ValueError("bundle expected object")
    exported = semantic_bundle_from_export(value)
    if "completeness" in value and value.get("completeness") is not None:
        completeness = value.get("completeness")
        if not isinstance(completeness, Mapping):
            raise ValueError("completeness expected object")
        exported["completeness"] = dict(completeness)
    if "s3_archive" in value and value.get("s3_archive") is not None:
        archive = value.get("s3_archive")
        if not isinstance(archive, Mapping):
            raise ValueError("s3_archive expected object")
        bucket, key, s3_uri = archive.get("bucket"), archive.get("key"), archive.get("s3_uri")
        if not all(isinstance(part, str) for part in (bucket, key, s3_uri)):
            raise ValueError("s3_archive expected bucket, key, and s3_uri strings")
        exported["s3_archive"] = {"bucket": bucket, "key": key, "s3_uri": s3_uri}
    return exported


def _unwrap(res: Any) -> Any:
    return res.get("data", res) if isinstance(res, dict) else res


def _as_record(value: Any) -> Optional[dict[str, Any]]:
    return value if isinstance(value, dict) else None


def normalize_import_result(
    raw: Any,
    *,
    partial: Optional[bool] = None,
    status_code: Optional[int] = None,
) -> Optional[dict[str, Any]]:
    data = _unwrap(raw)
    rec = _as_record(data)
    if not rec:
        return None
    if (
        not isinstance(rec.get("applied_count"), int)
        and not isinstance(rec.get("skipped_count"), int)
        and not isinstance(rec.get("errors"), list)
        and not isinstance(rec.get("applied"), list)
        and not isinstance(rec.get("package"), dict)
    ):
        nested = _as_record(rec.get("data"))
        if nested:
            return normalize_import_result(nested, partial=partial, status_code=status_code)
        return None
    out: dict[str, Any] = {
        "dry_run": bool(rec.get("dry_run")),
        "applied_count": rec["applied_count"] if isinstance(rec.get("applied_count"), int) else 0,
        "skipped_count": rec["skipped_count"] if isinstance(rec.get("skipped_count"), int) else 0,
        "errors": rec["errors"] if isinstance(rec.get("errors"), list) else [],
        "applied": rec["applied"] if isinstance(rec.get("applied"), list) else [],
        "loss_report": rec["loss_report"] if isinstance(rec.get("loss_report"), list) else [],
    }
    if rec.get("activation") in ("stage", "deploy"):
        out["activation"] = rec["activation"]
    if isinstance(rec.get("package"), dict):
        out["package"] = rec["package"]
    if isinstance(rec.get("plan"), dict):
        out["plan"] = rec["plan"]
    if partial is not None:
        out["partial"] = partial
    if status_code is not None:
        out["status_code"] = status_code
    return out


def _try_result_from_error(err: LoxtepError) -> Optional[dict[str, Any]]:
    status = err.status_code
    if status not in (207, 422):
        return None
    return normalize_import_result(err.details, partial=True, status_code=status)


class BundlesApi:
    """Sync semantic bundles surface."""

    def __init__(self, http: LoxtepHttpClient) -> None:
        self._http = http

    def import_(self, input: Mapping[str, Any]) -> dict[str, Any]:
        """Import a semantic bundle (Node: ``bundles.import``)."""
        bundle = input.get("bundle") if isinstance(input, Mapping) else None
        if not bundle:
            raise ValueError("bundle is required")
        assert_semantic_bundle(bundle)
        body: dict[str, Any] = {"bundle": bundle, "dry_run": input.get("dry_run", False)}
        if input.get("activation"):
            body["activation"] = input["activation"]
        if input.get("package_id"):
            body["package_id"] = input["package_id"]
        if input.get("package_label"):
            body["package_label"] = input["package_label"]
        try:
            res = self._http.post(BUNDLES_IMPORT_PATH, body)
            normalized = normalize_import_result(res)
            if normalized is None:
                raise ValueError("Unexpected semantic bundle import response shape")
            if (
                normalized.get("dry_run")
                or normalized.get("activation") == "stage"
                or normalized.get("package")
            ):
                return normalized
            has_loss = bool(normalized.get("loss_report"))
            if normalized["skipped_count"] > 0 or normalized["errors"] or has_loss:
                return {**normalized, "partial": True}
            return normalized
        except LoxtepError as err:
            from_err = _try_result_from_error(err)
            if from_err is not None:
                return from_err
            raise

    def export_(self, query: Optional[Mapping[str, Any]] = None) -> dict[str, Any]:
        """Export a semantic bundle (Node: ``bundles.export``)."""
        qs = urlencode({k: str(v) for k, v in dict(query or {}).items() if v is not None})
        path = f"{BUNDLES_EXPORT_PATH}?{qs}" if qs else BUNDLES_EXPORT_PATH
        return read_exported_semantic_bundle(_unwrap(self._http.get(path)))


class AsyncBundlesApi:
    """Async semantic bundles surface."""

    def __init__(self, http: AsyncLoxtepHttpClient) -> None:
        self._http = http

    async def import_(self, input: Mapping[str, Any]) -> dict[str, Any]:
        """Import a semantic bundle (Node: ``bundles.import``)."""
        bundle = input.get("bundle") if isinstance(input, Mapping) else None
        if not bundle:
            raise ValueError("bundle is required")
        assert_semantic_bundle(bundle)
        body: dict[str, Any] = {"bundle": bundle, "dry_run": input.get("dry_run", False)}
        if input.get("activation"):
            body["activation"] = input["activation"]
        if input.get("package_id"):
            body["package_id"] = input["package_id"]
        if input.get("package_label"):
            body["package_label"] = input["package_label"]
        try:
            res = await self._http.post(BUNDLES_IMPORT_PATH, body)
            normalized = normalize_import_result(res)
            if normalized is None:
                raise ValueError("Unexpected semantic bundle import response shape")
            if (
                normalized.get("dry_run")
                or normalized.get("activation") == "stage"
                or normalized.get("package")
            ):
                return normalized
            has_loss = bool(normalized.get("loss_report"))
            if normalized["skipped_count"] > 0 or normalized["errors"] or has_loss:
                return {**normalized, "partial": True}
            return normalized
        except LoxtepError as err:
            from_err = _try_result_from_error(err)
            if from_err is not None:
                return from_err
            raise

    async def export_(self, query: Optional[Mapping[str, Any]] = None) -> dict[str, Any]:
        """Export a semantic bundle (Node: ``bundles.export``)."""
        qs = urlencode({k: str(v) for k, v in dict(query or {}).items() if v is not None})
        path = f"{BUNDLES_EXPORT_PATH}?{qs}" if qs else BUNDLES_EXPORT_PATH
        return read_exported_semantic_bundle(_unwrap(await self._http.get(path)))
