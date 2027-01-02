# Changelog

## Unreleased

### Fixed

- `observe.get_reader_checkpoint` and `build.data_products.get_reader_checkpoint` return the bot's saved read position from `GET /observe/source-checkpoint/{bot_id}` on the client's `instance_id`, on the sync and async clients. `checkpoint` is `None` when the bot reads the queue and has no saved position. A queue the bot does not read raises `LoxtepError` with code `not_a_reader`. A data product with no deployed queue raises `ValueError`. (LoxtepInc/loxtep#6559)

## [0.12.12] — 2027-01-02

### Added

- `ShapesApi.discard` and `AsyncShapesApi.discard` drop one Shape draft from review. Both PUT `{ status: "discarded", expected_updated_at }` to `/semantic-layer/schemas/{schema_id}/versions/{schema_version_id}`. `expected_updated_at` is the `updated_at` the caller read. Other drafts and the published version stay. Part of LoxtepInc/loxtep#6504.

### Fixed

- `TriggersApi.list` and `AsyncTriggersApi.list` send the configured instance as the `instance_id` query parameter on `GET /workflows/projects/{project_id}/entities`. (LoxtepInc/loxtep#6513)
- Workflow graph reads send the configured instance as `instance_id`.
- Consumption suggestions use the in-service path once, so the gateway does not double `/dataproducts`. (LoxtepInc/loxtep#6533)

## [0.12.11] — 2027-01-01

### Added

- `preview_query_trigger` accepts `mode` (`snapshot`, `incremental` or `stream`) and `incremental` (`start_at`, optional `max_window` and `overlap`) on the sync and async workflows clients, to try settings before saving them. Ships in 0.12.11. (LoxtepInc/loxtep#6500)

## [0.12.10] — 2026-12-23

### Added

- `resolve_publication_target`, `plan_publication`, and strict `save_workflow_bundle` arguments `publication_mode`, `expected_plan_digest`, and `expected_content_hashes` on the sync and async workflows clients. Ships in 0.12.10.
- `publish_declarations` on the sync and async workflows clients posts `POST /workflows/projects/{project_id}/declarations` for named project-root Shapes and contracts. Ships in 0.12.10.
- `SchemaField.pii_classification` may be `public`, `internal`, `confidential`, `restricted`, or `highly_restricted`. Workspace lint for that tier is in the Node SDK. Ships in 0.12.10. (LoxtepInc/loxtep#6337)

## [0.12.9] — 2026-12-19

### Fixed

- `loxtep status` lists deployments for the attached instance. Rows for another instance, and rows with a blank instance, are left out. Parity is unknown when none of the rows match the attached instance.

## [0.12.8] — 2026-12-15

### Changed

- `resolve_canonical_key` calls `GET /graph/organizations/{organization_id}/thesaurus?resolve=`. One match returns that canonical key. No match returns null. Several matches raise `AmbiguousCanonicalKeyError` (`AMBIGUOUS_CANONICAL_KEY`) with `details.match_count` and `details.candidates`. A response that omits `terms`, contradicts `ambiguous`, or omits `canonical_key` or `term_id` raises `LoxtepError` (`THESAURUS_RESOLVE_RESPONSE_INVALID`). (LoxtepInc/loxtep#5990)

### Added

- `resolve_canonical_key_matches` returns `{ ambiguous, match_count, canonical_key, candidates }`. `canonical_key` is set only when `match_count` is 1.

### Fixed

- `bundles.import_` and `bundles.export_` require the ADR 0008 envelope (`organization_id`, `envelope.artifact_id`, `artifactType`, `payload`). A flat `artifact_id` / `artifact_type` artifact raises `ValueError` and is not posted (LoxtepInc/loxtep#5985).
- Quality rule suggestion reads, requests, and decisions use the in-service path `/dataproducts/{id}/quality/suggestions`. Workspace and CLI clients resolve that to the deployed route `/dataproducts/dataproducts/{id}/quality/suggestions` (LoxtepInc/loxtep#5963).

## [0.12.7] — 2026-12-14

### Added

- Application SQL table queries on the client (`select`, `where`, `order_by`, `limit`, `offset`, `execute`), documented in the README.

## [0.12.6] — 2026-12-14

### Fixed

- Lineage impact and governance flag reads return the object nested under `data` when that object holds the advertised fields.
- An event-stream delivery grant accepts a project principal when `consuming_project_id` is set and differs from the containing project.
- Workflow graph reads are typed as nodes keyed by entity id and edges with `from`, `to`, and `type`.
- Usage-map grant edges omit `projection_spec_id`. Projection edges still require it.

## [0.12.5] — 2026-12-13

### Added

- `SessionApi.submit_agent_report` posts a product bug, improvement, or other feedback to `POST /ai/agent-reports`. `client_surface` defaults to `sdk`. The Node command is `loxtep report --file <path>`.

## [0.12.4] — 2026-12-10

### Added

- `auth={"type": "api_token", "token": ...}` on `LoxtepClient` and `AsyncLoxtepClient`. `exchange_api_token` trades an `lxat_` secret for a short JWT and bus STS. The session re-exchanges within 60 seconds of expiry, and stream readers and writers rebuild boto clients when that session token changes.

## [0.12.3] — 2026-12-08

### Added

- Add sync/async `meaning.ontology.list_concepts(filters)` for parity with the TypeScript SDK (#95).
- Add sync/async `workflows.save_workflow_bundle(..., instance_id=...)` and pass the
  selected Instance through `projects.reindex(..., instance_id=...)`.

## [0.12.2] — 2026-12-03

### Added

- Observe status accepts an optional range: `minute_15`, `hour`, `hour_6`, `day`, or `week`. Omitting it keeps the last 15 minutes.

## [0.12.0] — 2026-11-28

### Added

- **Semantic grounding (#135):** `client.context` exposes `query`, `check_readiness`, and
  `check_answerability` via `SemanticGroundingApi` / `AsyncSemanticGroundingApi`. Preflight is
  read-only and never grants execution.

## [0.11.7] — 2026-11-24

### Added

- **`instances.update` `environment_key`** (loxtep#5068): first-class open
  segregation key → PUT `metadata.environment_key`. Empty/None clears. Not a
  stage/prod/dev enum. Also accepts `metadata.environment_key`.

## [0.11.6] — 2026-11-24

### Changed

- **GitHub pull fail-closed (loxtep-sdk#123):** `ProjectsApi.github_pull` /
  `AsyncProjectsApi.github_pull` require `instance_id` (raises when blank). Optional
  `commit_sha` / `branch`. Also adds `github_push` for parity with Node.
- **`repository()` / workspace status** prefer `repository_branch` over legacy
  `github_branch`.
- **`instance_list_summary`:** new helper surfaces `environment_key` from metadata
  (null when unset; never invents `prod`).

## [0.11.5] — 2026-11-17

### Fixed

- `deployments.get` and `workflows.get` send `project_id` on the query. Pass it on the call, or the client uses its configured project (the deploy token's project). A user JWT with no project still omits it.

## [0.11.4] — 2026-11-16

### Fixed

- `certifi` is 2026.10.23, which closes GHSA-6q48-6c7w-9gw2.

All notable changes to `loxtep` (Python SDK) will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.11.3] — 2026-11-14

### Added

- Schema fields report `nullable` separately from `required`. A field can be required and still allow null.

## [0.11.2] — 2026-11-13

### Added

- `iceberg.set_indexes(id, *, analytics_indexes_enabled, bloom_filter_columns, row_embeddings)` sets Iceberg column statistics, bloom-filter columns and row embeddings (`row_embeddings=None` turns them off).
- `client.build.data_products.iceberg`, matching the Node SDK: `rebuild`, `health`, `status`, `cancel`, `enable`, `put_config`, `files`, `snapshots`.
- `iceberg.set_history(id, enabled, *, confirm=False)` turns a data product's event history table on or off, keeping its other storage settings. Turning history off needs `confirm=True`.
- `iceberg.trace(id, eid, *, max_hops=None, max_rows=None)` follows one event upstream through the queues and data products that produced it.

## [0.11.1] — 2026-11-11

### Added

- `client.define.quality_rules`: list, get, create, update, and delete product quality rules, matching the Node SDK.
- `client.define.quality_rules.suggestions` (`request`, `get`, `decide`) asks for suggested quality rules, lists them, and accepts (with optional edits) or dismisses each one.
- `client.build.data_products.consumption_suggestions` (`request`, `get`, `decide`) suggests which access methods to offer, with a reason for each. Accepting publishes the method.

## [0.11.0] — 2026-11-01

### Added

- Sync and async event writers accept `transport_mode`: `default` is the
  durable, recommended mode; `fast` minimizes latency but may cost more; and
  `volume` supports high throughput with delivery lag.

## [0.10.0] — 2026-10-27

### Removed

- **Breaking:** HTTP fallbacks for `data_products.get_writer` and
  `queues.open_writer`. Writers require stream-bus config (`streams=` / LEO_*).
  HTTP queue publish is not supported.

## [0.9.0] — 2026-10-23

### Changed

- **Breaking:** The platform API no longer exposes `storage.rstreams_queue`. The SDK resolves stream queue names from `deployment_bindings.queue_name` after deploy (or runtime-queue-reconciliation).

## [0.8.1] — 2026-10-20

### Added

- `client.build.triggers.reset_backfill` posts to a connection's reset-backfill path (sync and async).

## [0.7.4] — 2026-10-12

### Added

- `client.governance.policies` and `client.governance.access_requests` wrap policy CRUD and access-request create, list, and decide. `client.build.data_products.semantic_inference` requests, reads, and promotes hosted inference. `client.meaning.semantic.apply_glossary_bindings`, `client.meaning.ontology` relationship discover/accept, and `client.entities.infer_projection` cover the matching HTTP routes. `client.review.cdlc` adds the CDLC HTTP surface, including `list_artifacts`, `submit_for_review`, `list_cdlc_review_queue`, `list_identity_clusters`, `approve_review`, and `bridge_semantics`. `emit_semantic_gap_candidate` stays MCP-only.

## [0.7.3] — 2026-10-12

### Added

- `client.meaning.proposals.infer_definitions(ids)` and optional `definition=` on
  `accept` (Node/MCP parity for vocabulary proposal review).

### Changed

- `DataProductsApi.query` keeps the warehouse `query_id` on the row result
  metadata and on a failed-query error. The return value stays row-shaped.

## [0.7.2] — 2026-10-07

### Added

- **`client.build.workflows.preview_query_trigger` / `run_query_trigger`**
  (sync + async) — MCP `loxtep_build` parity with Node for enrichment
  `query_trigger` dry-run and on-demand run.
- **Semantic package lifecycle** (`client.meaning.packages`, sync + async) —
  `save` / `plan` / `approve` / `deploy` / `verify` / `status` /
  `import_external` → `POST /semantic-layer/packages`.
- **`bundles.export_`** — export semantic bundles (Node: `bundles.export`).
- **`bundles.import_`** — `activation` (`stage`|`deploy`), `package_id`,
  `package_label`; staged responses are not treated as partial failures.

## [0.7.1] — 2026-10-01

### Added

- **Product definition proposals** (`client.define.product_definition`, sync +
  async) — Node 0.9.19 parity for MCP `loxtep_define` definition ops and thin
  REST status / approve / apply / withdraw.

## [0.7.0] — 2026-09-28

### Added

- **Meaning / define Phase 2** (Node SDK parity):
  - `client.meaning.thesaurus` — `create_term`, `get_term`, `update_term`,
    `delete_term`, `sync_vocabulary`, `create_enterprise_override` (keeps
    `list_terms` / `resolve_canonical_key` / `append_synonym`)
  - `client.define.shapes` — `create`, `list`, `get`, `apply`, `align`
  - `client.meaning.proposals` — `list`, `accept`, `reject`, `accept_batch`,
    `reject_batch`
  - `client.meaning.bundles.import_` — semantic bundle import with
    `skipped_count` / `errors` / `partial` surfacing (Python keyword: use
    `import_`; Node uses `.import`)

## [0.6.4] — 2026-09-21

### Added

- **`instances.create` / `instances.update` / `instances.redeploy_runtimes`**
  — persist `connection_details.connector_vpc` and reapply the per-instance
  runtimes stack (`force_runtimes_redeploy`). Same contract as Node SDK and
  MCP `update_instance`. Requires LoxtepInc/loxtep#2204 on the platform.

## [0.6.3] — 2026-08-17

### Fixed

- **`instances.get_stream_config`** now calls
  `GET /organizations/instances/{id}/stream-config` (same public route as Node).
  The previous `/instances/{id}/stream-config` path is not a gateway route.

### Changed

- Docs: bus physical names are SDK/CLI/REST, not MCP `list_instances` /
  `get_sdk_config`. Python uses `client.workspace.instances.get_stream_config`;
  the CLI verb lives on the Node `loxtep` binary.

## [0.6.2] — 2026-08-11

### Added

- **Programmatic auth** — `loxtep.auth.login` / `refresh` / `browser_login`
  mint isolated `sdk_python` sessions (`SDKSESSPY#`) via
  `client_channel=sdk_python` and `/auth/sdk?runtime=python`. Does not share
  CLI, web, Node SDK, or MCP session families.

## [0.6.1] — 2026-08-10

### Added

- **Agent workspace reads** — `IssuesApi` / `GoalsApi` / `WorkstreamsApi`
  (sync + async) on `client.context.issues|goals|workstreams` for
  `list`/`get` (MCP aliases `list_issues`/`get_issue`, etc.) against
  `/agent-orchestration/...`. **Writes deferred** — use MCP `loxtep_context`.
- **Decision-trace causal / similar (LOX-1226)** —
  `decision_traces_get_chain`, `decision_traces_get_similar`, and
  create-with-links on process-intelligence (sync + async).

## [0.6.0] — 2026-08-07

### Added

- **Deployments API** — `DeploymentsApi` / `AsyncDeploymentsApi` (`list`, `get`,
  `pick_latest_deployment`). Wired on `client.workspace.deployments` and
  `client.observe.list_deployments` / `get_deployment` (Node 0.9.x parity).
- **Approvals API** — real `ApprovalsApi` replaces `ApprovalsApiStub`
  (`list`, `list_pending`, `approve`, `reject`, `resolve`) via
  `/agent-orchestration/organizations/{org}/approval-requests`.
- **`connectors.capture_samples`** — POST `…/capture-samples` (sync + async).
- **`project_workspace_status`** — pure `build_project_workspace_status` /
  `derive_next_action` / `format_project_workspace_status_lines` helpers.
  Full unpublished FS inventory remains on the Node CLI path (Python CLI still
  delegates lifecycle commands via `npx`).

## [0.5.1] — 2026-08-03

### Fixed

- **`config export --from-connector` tests** mock `client.connect.connectors.get`
  (the facade path the CLI uses), so connector type / sdk_config assertions work.
- **Ruff** — pin an explicit lint `select` in `pyproject.toml` and drop unused
  imports so CI is not at the mercy of unconfigured `ruff` default-rule churn.

## [0.5.0] — 2026-07-28

### Added

- **`LoxtepClient.from_workspace()` / `AsyncLoxtepClient.from_workspace()`** —
  port of Node `fromWorkspace()`: env > explicit kwargs > `.loxtep/project.json`
  + credentials (project-local then `~/.loxtep`). Loads `region` and `streams`
  from attach so `get_writer` works without manual `LEO_*` env.
- **`loxtep.workspace_config`** — `load_workspace_config` / `resolve_auto_config` /
  `require_auto_config`.
- **Docs** — [sdk-first-ingest.md](docs/sdk-first-ingest.md) (Python app write path;
  Node CLI for lifecycle).

### Changed

- **`require_auto_config()`** — validation errors for missing `api_url` / token live in
  `workspace_config` (shared by sync + async `from_workspace`).
- **Shared fixtures** — `from_workspace` / workspace_config tests load
  `shared/fixtures/workspace/` so Node and Python stay on the same attach contract.

## [0.4.0] — Bug-fix parity with Node.js SDK

Ports the fixes made to the Node.js SDK (`@loxtep/sdk` 0.7.24–0.7.29) in response to
end-to-end testing that found several critical/high bugs.

(Most of this shipped as `0.2.0`; the Leo→Loxtep stream-class rename below landed after
that release and is new in `0.4.0`. Versions `0.2.0`/`0.3.0` are otherwise skipped here —
see the historical entries further down for unrelated, long-superseded `0.1.0`–`0.3.0`
"Unreleased" drafts from an earlier `delivery`/`consumptions` namespace design that never
shipped under those numbers.)

### Fixed

- **Critical — gateway URL routing.** Added `loxtep.gateway_url.build_platform_request_url`
  (port of `nodejs/src/config/platform-request-url.ts`) and wired it into
  `LoxtepHttpClient`/`AsyncLoxtepHttpClient` (on by default via
  `use_platform_path_resolution=True`). Fixes `/dataproducts` routes not being prefixed
  correctly against the shared gateway host, while correctly *not* doubling sibling
  resources (`datacontracts`, `quality-metrics`, `templates`, `warehouse`, etc.) and
  preserving query strings.
- **High — error detail swallowing.** `parse_http_error` now extracts messages/details
  from the nested `{success, error: {...}}` platform envelope, prefers a concrete string
  `details` over generic titles like "Validation Error", and reads `field_errors` from
  `field_errors`, `error.field_errors`, or `errors` (with `field`/`path` fallback for the
  field name) instead of only a bare top-level `field_errors` array.
- **High — stale triggers/targets routes.** `TriggersApi`/`TargetsApi` (sync + async)
  rewritten onto the project entities API
  (`/workflows/projects/{project_id}/entities/connections/...`), matching
  `nodejs/src/client/triggers.ts`/`targets.ts`. The old `/workflows/connections` and
  `/dataproducts/{id}/consumptions` routes were removed on the backend. **Breaking:**
  `Target` model fields changed from the `consumptions`-table shape
  (`consumption_id`, `target_type`/`delivery_type`, `is_active`, `endpoint_url`, ...) to
  the connection-entity shape (`connection_id`, `type`, `direction`, `verified`,
  `draft`, ...); both APIs now require `project_id` (and `workflow_id` for `create`).
  Added a parallel `Trigger` model.
- **Medium — data_products warehouse routes.** `query()`/`list_tables()` moved off the
  API-key-only `/dataproducts/query` / `/dataproducts/{id}/tables` onto the JWT-compatible
  `/dataproducts/warehouse/execute` / `/dataproducts/warehouse/tables`, matching
  `nodejs/src/client/data-products.ts`.
- **Critical — SDK ingest bundle missing `template_id`.** Added
  `loxtep.sdk_ingest_bundle` (port of `nodejs/src/lib/sdk-ingest-bundle.ts`):
  `build_sdk_ingest_bundle`/`build_sdk_ingest_local_package` now set
  `template_id=SDK_INGEST_TEMPLATE_ID` on the generated workflow entity, which the
  backend's `save_workflow_bundle` schema requires.
- **Medium — headless login environment.** `load_config()`/`load_credentials()` now
  read `api_base_url` from `credentials.json` as an `api_url` fallback (env → config
  file → credentials `api_base_url`), matching Node's `resolveCliApiUrl` precedence —
  previously a dev/staging login's target host was silently lost, and later calls fell
  back to the production default.
- **Medium — local-first credentials resolution.** `load_credentials()`/
  `get_token_from_env_or_file()`/`load_config()` now accept an optional `cwd` and walk
  up from it for a project-local `.loxtep/credentials.json` before falling back to the
  global `~/.loxtep/credentials.json`, matching Node's `resolveCredentialsPath`
  (`nodejs/src/cli/credentials.ts`). Previously Python only ever read the global file,
  so a project-scoped `loxtep login` (no `--global`, the Node CLI default) was silently
  ignored by every Python-side command run from that project.
- **Codegen parity (`loxtep generate`).** Added a native Python `generate` command
  (`codegen.py`, `project_context.py`) that emits `.loxtep/generated/__init__.py`
  (typed `DATA_PRODUCTS`/`CONNECTORS`/`DOMAINS`/`QUEUES`/`FLOWS`/`WORKFLOWS`/`WORKSPACE`
  dict constants) instead of delegating to the Node CLI, which would otherwise write a
  TypeScript file (`.loxtep/generated/index.ts`) into a Python project. Ports
  `nodejs/src/codegen/{load-workspace-context,normalize,emit,write-artifact}.ts` and the
  attached-project precondition from `nodejs/src/cli/project-context.ts` — the first time
  Python's CLI reads `.loxtep/project.json` at all (every other command previously relied
  solely on global config/env).
- **High — workflow creation.** `WorkflowsApi.create()`/`AsyncWorkflowsApi.create()` now
  require `workflow_type` and `domain_id` (the backend 500s with a raw DB error without
  them), matching `nodejs/src/client/flow-types.ts` `FlowCreateInput`.
- **High — deploy visibility.** Added `ProjectsApi.reindex()`/`AsyncProjectsApi.reindex()`
  (`POST /workflows/projects/:id/reindex`) — required after saving a workflow bundle and
  before `deploy` will see the new entities; the deploy path reads from an index table
  that a bundle save alone doesn't refresh.
- **CLI parity.** `loxtep` (Python CLI) now delegates any command it doesn't natively
  implement to the canonical Node.js CLI (`npx loxtep ...`) instead of failing with an
  "invalid choice" error — covers `ingest`, `deploy`, `transform`, `push`, `delivery`,
  `workflows create`, and everything else Node's CLI supports that Python's thin native
  command set (`query`, `stream`, `replay`, `workflows list/deploy`, `observe status`,
  `projects`, `templates`, `config export`) doesn't reimplement. One CLI implementation,
  not one per language — matches the existing `login` delegation pattern.
- **Breaking — removed "Leo" branding from public stream classes.** `LeoStreamWriter` →
  `LoxtepStreamWriter`, `AsyncLeoStreamWriter` → `AsyncLoxtepStreamWriter`,
  `LeoStreamReader` → `LoxtepStreamReader`, `AsyncLeoStreamReader` →
  `AsyncLoxtepStreamReader` (`loxtep.rstreams`, and the classes actually returned by
  `get_writer()`/`get_reader()`). "Leo" is the name of the internal streaming engine
  (leo-sdk/rStreams) the platform's event bus is built on — an implementation detail
  that had leaked into customer-visible type names/error messages. Matches the Node.js
  SDK's own convention of exporting `LoxtepStreamRuntime`, not `LeoStreamRuntime`, while
  keeping the internal module still named `rstreams`. Real backend resource/env-var
  names that legitimately use "Leo" (`LEO_*` env vars, the `LeoStream`/`LeoCron`/etc.
  DynamoDB table names in `StreamConfig`, the `storage.rstreams_queue` API field) are
  unaffected — those are wire-format contracts, not SDK branding.

## [Unreleased] — API surface redesign (parity with Node.js SDK)

Clean breaks (no deprecated aliases). Mirrors the Node.js SDK redesign so both
SDKs present the same surface, names, and journey grouping.

### Breaking changes

- **`flows` merged into `workflows`** — `client.flows` removed. Use
  `client.workflows` (`list`, `get`, `create`, `get_graph`, `deploy`,
  `get_writer`). `get_writer` is a low-level escape hatch (internal); prefer
  `data_products.get_writer`.
- **`connections` → `triggers`** — ingest source bindings.
- **`delivery` → `targets`** — delivery sink bindings. Model `DeliveryInterface`
  → `Target`, `DeliveryType` → `TargetType`, field `delivery_type` →
  `target_type` (the wire field stays `delivery_type` via a pydantic alias).
  `DeliveryApi`/`AsyncDeliveryApi` → `TargetsApi`/`AsyncTargetsApi`.
- **Short method names** for cross-language parity:
  `workflows.list_workflows→list`, `get_workflow_graph→get_graph`,
  `create_workflow→create`; `projects.list_projects→list`, `get_project→get`,
  `create_project→create`, `update_project→update`, `delete_project→delete`;
  `templates.list_templates→list`, `get_template→get`;
  `data_products.create_data_product→create`; `discovery.run_discovery→run`.
- **`process_intelligence`** de-emphasized to experimental (parity with Node).

### Added (Node.js parity)

- `data_products`: `get_writer`, `get_reader` (resolve name→id, HTTP data path),
  `get_lexicon`, `readiness`, `promote`, `invalidate_cache`.
- `schemas`: `list`, `tag_pii_fields`. `quality`: `create`.
- `projects`: `repository`. `instances`: `get_stream_config`.
- New `thesaurus` namespace (`list_terms`, `resolve_canonical_key`,
  `append_synonym`).
- Internal `improvements` (`list`/`apply`/`reject`) and `activity` (`list`)
  namespaces (excluded from the documented surface, matching Node).
- `domains`, `standards`, `data_contracts` are now real HTTP-backed namespaces
  (previously stubs). `data_contracts` gains `create`/`update`/`delete`.
  (`metrics` remains a no-op, matching Node.)
- **Native `loxtep.rstreams` stream data-plane module** (no external Leo SDK
  dependency): `resolve_stream_config` + `LeoStreamWriter` (Kinesis producer —
  gzipped NDJSON envelopes, batching, retry). `data_products.get_writer` and
  `workflows.get_writer` (sync) produce to the bus when `streams=` config (or
  `LEO_*` env) is present and `boto3` is installed (`pip install loxtep[streams]`),
  else HTTP fallback.
- **rstreams read path**: `LeoStreamReader` (LeoEvent/LeoCron bootstrap →
  LeoStream range query → inline-gzip/S3 NDJSON → per-event eid reconstruction →
  cursor advance), with optional **LeoCron checkpoint persistence**
  (`auto_checkpoint=` / `reader.checkpoint()`).
- **Async bus I/O**: `AsyncLeoStreamWriter`/`AsyncLeoStreamReader` (sync boto3 run
  via `asyncio.to_thread`); async `data_products.get_writer`/`get_reader` and
  `workflows.get_writer` use the bus when configured, else HTTP.
- **Large-payload S3 write-offload**: events whose JSON exceeds 600 KiB are
  uploaded to S3 as gzipped NDJSON and replaced on Kinesis with the leo-sdk
  S3-pointer chunk record (`{event, start, end, s3, offsets, gzipSize, size,
  records, stats, correlations}`); requires an S3 bucket in stream config.
- Remaining rstreams follow-ups (perf/edge only): S3 byte-range fast-read,
  snapshot/archive queue transitions.

## [0.3.0] - Unreleased

### Terminology Migration

The SDK now uses "delivery" terminology as the primary interface, replacing the
overloaded "consumption" vocabulary. This aligns the SDK with the platform UI,
documentation, and MCP tool names.

**Namespace rename:** `consumptions` → `delivery`

```python
# Use the delivery namespace
interfaces = client.data_products.delivery.list(dp_id)
```

**Type:** `DeliveryInterface`

```python
from loxtep.models import DeliveryInterface
```

**`delivery_type` field on `DeliveryInterface`:**

```python
webhook = DeliveryInterface(
    id="di_...",
    delivery_type="webhook",
    endpoint_url="https://example.com/hook",
    method="POST",
)
```

The old `consumptions` namespace and `Consumption` model have been removed.

### New features

- **`data_products.delivery` namespace** — Primary namespace for managing delivery
  interfaces with `list()`, `create()`, `update()`, and `delete()` methods.
- **`DeliveryInterface` model** — Includes a `delivery_type` discriminator field
  (`'webhook' | 'api_endpoint' | 'export' | 'database_sync' | 'bi_connect' | 'event_stream'`).

### Removed

- `data_products.consumptions` namespace — removed. Use `data_products.delivery`.
- `Consumption` model — removed. Use `DeliveryInterface`.

---

## [0.2.0] - Unreleased

### Breaking changes

- **`create_data_product()` now requires a `kind` argument.** Every data product
  must declare whether it is a `'source'` (atomic, domain-owned) or `'consumer'`
  (composed projection) data product. Calls without `kind` will raise a
  validation error.

  **Migration:** Add `kind` to every `create_data_product` call:

  ```python
  # Before
  client.data_products.create_data_product(name="Orders", domain="sales")

  # After
  client.data_products.create_data_product(name="Orders", domain="sales", kind="source")
  ```

- The `DataProduct` model now includes `kind: Literal['source', 'consumer']` as
  a required field. Code that constructs or validates `DataProduct` instances
  must account for the new field.

### New features

- **`get_usage_map()`** — Returns the source→consumer data product usage graph
  for the caller's organization as a tuple of `(nodes, edges)`. Each node
  includes `id`, `kind`, `name`, and `fanout`; each edge includes `source`,
  `target`, and `projection_spec_id`.

  ```python
  nodes, edges = client.data_products.get_usage_map()
  ```

- **Optional `kind` filter on `list_data_products()`** — Pass `kind="source"` or
  `kind="consumer"` to scope the list to one side of the data mesh. Omit to
  retrieve all data products (existing behaviour).

  ```python
  source_dps = client.data_products.list_data_products(kind="source")
  ```

### Changed

- `GET /dataproducts/:id` responses now include the `kind` field. This is
  additive and non-breaking for existing consumers — the field is simply present
  on every `DataProduct` object returned by `get_data_product()` and
  `list_data_products()`.

## [0.1.0] - Unreleased

### Added

- Initial SDK release
- `LoxtepClient` with JWT and SigV4 authentication
- Data products API (list, get, search, query, stream, replay)
- Flows API (list, get, create, get_writer)
- Connections API (list, get, create, test)
- Queues API (metadata, checkpoints, open_reader, open_writer)
- Quality API (list, get)
- Catalog and Discovery APIs
- Schemas, Projects, Domains, Standards, Data Contracts APIs
- Process Intelligence API (entity context, decision traces)
- Observe API (status, stream_config)
- Typed errors (`loxtep.errors`)
- Generated API types from Pydantic models
