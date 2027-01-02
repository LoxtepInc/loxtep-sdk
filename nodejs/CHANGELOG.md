# Changelog

## Unreleased

### Fixed

- `client.observe.get_reader_checkpoint`, `client.build.data_products.get_reader_checkpoint` and `loxtep queue checkpoint` return the bot's saved read position from `GET /observe/source-checkpoint/{bot_id}`, including for archived bots. `checkpoint` is `null` when the bot reads the queue and has no saved position; the type is `string | null`. A queue the bot does not read throws `not_a_reader`. (LoxtepInc/loxtep#6559)

## [0.15.22] - 2027-01-02

### Added

- `client.define.shapes.discard` drops one Shape draft from review. It PUTs `{ status: "discarded", expected_updated_at }` to `/semantic-layer/schemas/{schema_id}/versions/{schema_version_id}`. `expected_updated_at` is the `updated_at` the caller read. Other drafts and the published version stay. Part of LoxtepInc/loxtep#6504.
- `loxtep lint` checks external Shape pins with a strict publication preview.

### Fixed

- `client.build.triggers.list` sends the configured instance as the `instance_id` query parameter on `GET /workflows/projects/{project_id}/entities`. The platform reads that query value when opening project workspace storage; `x-loxtep-instance-id` is not used on this route. (LoxtepInc/loxtep#6513)
- Workflow graph reads send the configured instance as `instance_id`.
- `loxtep push` includes `quality-rules/<id>.json` in the workflow bundle.
- Deploy-token signing stays separate from interactive credentials.
- Consumption suggestions use the in-service path once, so the gateway does not double `/dataproducts`. (LoxtepInc/loxtep#6533)

## [0.15.21] - 2027-01-01

### Added

- `trigger.query_trigger.mode` in `workflow.json`: `snapshot` (default) expects the full result and withdraws keys it stops returning, `incremental` expects only rows changed between `{{from}}` and `{{to}}` and withdraws nothing, `stream` writes each row as its own event. `incremental` needs `incremental: { start_at, max_window?, overlap? }`. `loxtep lint` accepts all three. Vendored entity schemas are resynced from LoxtepInc/loxtep `deff955f5886b8147b0e815ac61c6ef21188e328`. (LoxtepInc/loxtep#6500)
- `client.build.workflows.preview_query_trigger` accepts `mode` and `incremental`, to try settings before saving them. CLI: `--mode`, `--start-at`, `--max-window` and `--overlap` on `workflows preview-query-trigger`.

Ships in `@loxtep/sdk` 0.15.21 and Python `loxtep` 0.12.11.

## [0.15.20] - 2026-12-29

### Fixed

- `loxtep projects get --project-id <id>` reads the project id from the flag. A flag is never sent as the `GET /workflows/projects/{project_id}` path parameter. `projects get --debug` and `projects get --project-id` with no value exit locally with usage.

Ships in `@loxtep/sdk` 0.15.20. Python is unchanged at 0.12.10.

## [0.15.19] - 2026-12-25

### Fixed

- `loxtep lint` accepts a saved multi-input Query Trigger (`trigger.query_trigger.input_data_product_ids`) and a workflow quality evaluator (`rules`, `upstream_entity_id`, `upstream_entity_type`, `upstream_label`, severity `warning`) that omits catalog `condition` and `threshold`. Vendored entity schemas are resynced from LoxtepInc/loxtep `fd46f841f69b1e836a8390d5da2857ed305dbfb7`. That pin also includes data-product `storage.iceberg_enabled`, a project delivery grant that is not limited to `event_stream`, and workflow-graph edge `label`. Duplicate pins and unknown Query Trigger fields still fail lint. (LoxtepInc/loxtep#6376)

Ships in `@loxtep/sdk` 0.15.19. Python is unchanged at 0.12.10.

## [0.15.18] - 2026-12-23

### Added

- `resolve_publication_target` and `plan_publication` on `client.build.workflows`. Strict `save_workflow_bundle` accepts `publication_mode`, `expected_plan_digest`, and `expected_content_hashes`.
- `loxtep plan` prints a read-only publication plan as JSON. `loxtep push --plan` does the same. `loxtep push --strict` sends that plan digest so a stale preview fails before a write. Exit 0 when every decision can publish, 2 on conflict, 3 on invalid, 4 on forbidden.
- Python `WorkflowsApi` and `AsyncWorkflowsApi` have the same three surfaces. Ships in `@loxtep/sdk` 0.15.18 and Python `loxtep` 0.12.10.
- `publish_declarations` on `client.build.workflows` posts `POST /workflows/projects/{project_id}/declarations`. `loxtep push --declarations-only --target <path>` publishes the named project-root Shape or contract files and does not upload a workflow, reindex, or deploy. Repeat `--target`. `--dry-run` calls that route with `dry_run` and writes nothing. `--remove-target` and `--rename` are refused before any request. Ships in `@loxtep/sdk` 0.15.18.
- Workspace Shape fields accept `pii_classification`: `public`, `internal`, `confidential`, `restricted`, or `highly_restricted`. `loxtep lint` and the push and deploy preflight accept a tier, including when `pii_type` names a different category. Null, a missing property, or a blank string omits the tier. `is_pii: false` or `pii_tagged: false` with a tier is rejected. An unknown or non-string tier is rejected. A tier with neither flag stays valid in the file; `readWorkspaceFieldPii` reports `pii_tagged: true` for that field. `loxtep push` copies the tier through unchanged. Vendored `schema.json` is the platform blob `9ad199e606ddd1f540a2e66416a50c31298848a1` from LoxtepInc/loxtep `fec8d12b17ef8a25e3d493ed720028d4ad5680cf`. The other entity schemas stay pinned to `1c814673b115871c385b7f4f09b64fca9f1f1808`. Ships in `@loxtep/sdk` 0.15.18. (LoxtepInc/loxtep#6337)

### Fixed

- Local→Cloud inventory and `loxtep status` / `status --unpublished` include project-root `contracts/{id}.json` through the same collector `loxtep push` uses (`listProjectShapeContractFiles`, `collectProjectShapeContractFiles`). An added, edited, renamed, or deleted root contract stays dirty against `.loxtep/push-manifest.json` until the next push. Workflow-local contracts stay on their workflow. Selecting a workflow still includes those project-root files and leaves other workflows out of that delta. (LoxtepInc/loxtep#6342)

## [0.15.17] - 2026-12-22

### Added

- Export `exchangeDeployToken`, `DeployTokenExchangeResponse` and `DeployTokenAwsCredentials` from `@loxtep/sdk` so CI scripts can create a signed client with `LoxtepClient.fromDeployTokenExchange()`.

## [0.15.16] - 2026-12-19

### Fixed

- `loxtep status` lists deployments for the attached instance. Rows for another instance, and rows with a blank instance, are left out. Parity is unknown when none of the rows match the attached instance.

## [0.15.15] - 2026-12-15

### Changed

- `resolve_canonical_key` calls `GET /graph/organizations/{organization_id}/thesaurus?resolve=`. One match returns that canonical key. No match returns null. Several matches throw `AmbiguousCanonicalKeyError` (`AMBIGUOUS_CANONICAL_KEY`) with `details.match_count` and `details.candidates`. A response that omits `terms`, contradicts `ambiguous`, or omits `canonical_key` or `term_id` throws `LoxtepError` (`THESAURUS_RESOLVE_RESPONSE_INVALID`). (LoxtepInc/loxtep#5990)

### Added

- `resolve_canonical_key_matches` returns `{ ambiguous, match_count, canonical_key, candidates }`. `canonical_key` is set only when `match_count` is 1.

### Fixed

- `SemanticBundle` and `SemanticBundleArtifact` match the ADR 0008 envelope (`organization_id`, `envelope.artifact_id`, `artifactType`, `payload`). Import and export reject a flat `artifact_id` / `artifact_type` artifact instead of posting it (LoxtepInc/loxtep#5985).
- Quality rule suggestion reads, requests, and decisions use the in-service path `/dataproducts/{id}/quality/suggestions`. Workspace and CLI clients resolve that to the deployed route `/dataproducts/dataproducts/{id}/quality/suggestions` (LoxtepInc/loxtep#5963).

## [0.15.14] - 2026-12-14

### Added

- Application SQL table queries on the client (`select`, `where`, `order_by`, `limit`, `offset`, paged results), documented in the README.
- `aws_credentials_scope` on `LoxtepClient` (`'all'` default, or `'control_plane'`). With `'control_plane'`, API-token exchange and `set_aws_credentials` update control-plane HTTP SigV4 only; writers, queues, and the stream bus use the ambient AWS credential chain (for example an ECS task role). Credential refresh still re-exchanges the token and drops a materialized stream SDK so bus access does not keep stale exchanged STS keys.

## [0.15.13] - 2026-12-14

### Fixed

- `get_lineage_impact` and `get_governance_flags` return the fields inside a successful tool envelope (`data_product_id`, `downstream_count`, `classification`, `pii_fields`) at the top level.
- An event-stream delivery grant accepts a project principal (`party_subject_type: project`) when `consuming_project_id` is set and differs from the containing project.
- `get_graph` and `get_workflow_graph` are typed as a workflow graph keyed by entity id, with edges that use `from`, `to`, and `type`.
- Usage-map grant edges omit `projection_spec_id`. Projection edges still require it.

## [0.15.12] - 2026-12-13

### Added

- `loxtep report --file <path>` and `client.session.submit_agent_report` submit a bug, improvement, or other product feedback to `POST /ai/agent-reports`. The CLI sets `client_surface` to `cli`. The method sets it to `sdk` when the caller omits it. The result is the submission id and acceptance message.

## [0.15.11] - 2026-12-13

### Added

- Transformation `runtime_settings.event_writer` accepts `flush_ms`, `chunk_bytes`, and `sections_per_file`. Leave them unset to flush once at the end of each run (LoxtepInc/loxtep#5930).

### Changed

- Connection polling `batch_size` must be an integer from 1 to 10000. Entity schemas are pinned to LoxtepInc/loxtep `1c814673b`.

## [0.15.10] - 2026-12-10

### Added

- `loxtep data-products archive <id> [--force]` and `client.build.data_products.archive(id, { force })` archive a catalog data product (soft delete). They send `PUT /dataproducts/{data_product_id}` with `status: archived`, the same call as the MCP `archive_data_product` operation. The row and stored data are kept. `--force` archives despite active downstream consumers (LoxtepInc/loxtep#5899).

### Changed

- `loxtep data-products iceberg rebuild|status --wait` now polls the writer checkpoint from `data_sync.queue_lag` in Iceberg health until it reaches the queue head seen when the wait started (exit 0). If the checkpoint does not move for the `--wait` duration it exits 2 with the last checkpoint. Health without usable lag fields exits 1 (`writer_lag_missing` / `writer_lag_unknown`). Job ids and rebuild status are no longer compared; `job_not_current` and `status --job-id` are removed (LoxtepInc/loxtep#2976, #68).

## [0.15.9] - 2026-12-10

### Added

- Long-lived API tokens. `auth: { type: 'api_token', token }` exchanges an `lxat_` secret for a 15-minute JWT and bus STS, then re-exchanges within 60 seconds of expiry and copies the new STS keys into the credentials object an open writer already holds. The CLI uses `LOXTEP_API_TOKEN` after `LOXTEP_DEPLOY_TOKEN` and before `LOXTEP_AUTH_TOKEN` or `credentials.json`.
- `loxtep api-tokens` and `loxtep deploy-tokens` create, list, and revoke tokens. Create prints the secret once and does not write it to `credentials.json`.

### Fixed

- `loxtep lint` accepts transformation `runtime_settings.timeout_threshold` (a fraction greater than 0 and at most 1, default 0.85). Entity schemas are pinned to LoxtepInc/loxtep `0b7bf992c`, which also brings connection `source_settings` and logical capture ids, and workflow-graph `workspace_revision` (LoxtepInc/loxtep#5887).

## [0.15.8] - 2026-12-09

### Added

- `loxtep observe save-bot <bot-id> --paused true|false --instance <uuid>` and `client.observe.save_bot(bot_id, paused)` pause or unpause a bot by saving it: `POST /observe/cron/save` with exactly `{ id, paused }`, the call Studio makes (`instances:update`; LoxtepInc/loxtep#5774). Failures print `{ code }` on stderr and exit 1: `session_expired`, `permission_denied` (with `required_grant`), or the API's `error_code` such as `runtime_authorization_failed`. `loxtep bots update --paused` stays BYOL custom-Lambda only.

## [0.15.7] - 2026-12-08

### Added

- `LoxtepClient.fromDeployTokenExchange()` builds a SigV4-signed client from a deploy-token exchange response, including `aws_credentials`. It throws when they are missing (#129).
- `loxtep instances register` and `client.workspace.instances.register_infrastructure` accept `meter_role_arn`, `bus_lifecycle_role_arn`, `workflow_deploy_role_arn` and `attach_control_plane` (#101, LoxtepInc/loxtep#4170). Invalid combinations fail before the request.

### Fixed

- `loxtep projects pull|push` use `LOXTEP_PROJECT_ID` when `--project-id` is not given, before falling back to `.loxtep/project.json` (#129).
- `loxtep data-products query` keeps quote characters that belong to the SQL (a trailing quoted identifier or string literal) and strips only a quote pair wrapping the whole argument (#151).
- `loxtep instances create --type self-hosted` no longer requires `--rstreams-secret-arn` / `--rstreams-auth-arn` (the API provisions them); only `--cross-account-role-arn` is required. Removed hard-coded plan tier names from help and errors (#71).
- `loxtep projects clone` reports the missing project metadata key on export 409 `project_metadata_unavailable` and no longer prints the "deploy workflows MS" hint (#89).
- `loxtep login`, `logout`, `whoami` and `deploy` exit 1 with usage on unknown arguments or flags missing a value, instead of silently ignoring them (e.g. `loxtep deploy list` no longer deploys) (#62).
- Show the real cause when `POST /workflows/projects/{id}/export` fails with the opaque "Project export failed" title (#90).
- `loxtep queue info --instance` now exits 1 with `no_queue` or `not_visible` instead of printing an empty queue with exit 0 (#94).
- `exchangeDeployToken` now accepts only the documented `{ success: true, data }` response and throws on a flat `{ access_token }` body (#128).

## [0.15.6] - 2026-12-07

### Added

- Apply a pinned Shape version and update the Iceberg bucket partition in one SDK request (#148, LoxtepInc/loxtep#5768).

### Fixed

- Pin the patched `fast-xml-parser` version for Node SDK AWS clients (#147).

## [0.15.5] - 2026-12-07

### Fixed

- `loxtep workflows deploy` rejects workflow IDs before a project-wide CLI deploy instead of deploying the whole project (#145, LoxtepInc/loxtep#5735).

## [0.15.4] - 2026-12-03

### Added

- Observe status accepts an optional range: `minute_15`, `hour`, `hour_6`, `day`, or `week`. Omitting it keeps the last 15 minutes.

## [0.15.3] - 2026-12-02

### Fixed

- `loxtep whoami` shows the attached Instance's name and says that push, pull and deploy
  use that Instance's copy of the project, the same copy Studio shows when that Instance
  is selected. `loxtep attach`, help and the workflows error say which Instance you push,
  pull and deploy to.

## [0.15.1] - 2026-12-01

### Fixed

- `loxtep push --instance-id` overrides the attached Instance and carries that selection
  through workflow-bundle save and workspace reindex. Push without a selected Instance
  fails before saving. SDK bundle saves accept `instance_id` and otherwise use the
  client's current Instance header; reindex accepts the same per-call selector.

## [0.15.0] - 2026-11-28

### Added

- **Semantic grounding (#135):** `client.context` exposes `query`, `checkReadiness`, and
  `checkAnswerability` for grounded context queries and preflight (read-only; preflight never
  grants execution). Types: `GroundedContextQueryInput`, `SemanticPreflightResult`,
  `SemanticGroundingAnswerability`, `GroundingReceipt`.

- **Node execution configuration (#134):** `NodeExecutionConfig` type (`single`, `fanout`,
  `partitioning`) on connection/trigger workspace entities; forwarded through source create and
  partial update. Entity JSON schemas synced for connection, transformation, data product, grant,
  and related manifests.

## [0.14.12] - 2026-11-26

### Fixed

- **CLI `init --template` (loxtep-sdk#88):** Resolve `@loxtep/sdk` package root from
  the CLI module location and via `realpathSync(process.argv[1])` so npm/npx `.bin`
  shims load bundled templates. Non-bundled / catalog-only slugs exit non-zero instead
  of silently writing AGENTS.md + skill stubs without workflows.

## [0.14.11] - 2026-11-24

### Added

- **Phase 5 scope pin visibility (loxtep#5161, #5166):** `loxtep whoami` and `loxtep status`
  print workspace scope (`project_id`, attached Instance id, `environment_key` from the API
  when resolvable) and the matching `loxtep://workspace_context` URI. `loxtep attach` lists
  `environment_key` when multiple Instances require `--instance`. Deploy help/errors use
  Instance language and document `--expected-environment-key`.

- **`instances.update` / `loxtep instances update --environment-key`** (loxtep#5068):
  first-class open segregation key → PUT `metadata.environment_key`. Empty/null
  clears (env missing). Not a stage/prod/dev enum; franchise/location slugs
  allowed. Also accepts `metadata.environment_key`.

## [0.14.10] - 2026-11-24

### Changed

- **GitHub pull fail-closed (loxtep-sdk#123):** `client.workspace.projects.github_pull`
  and `loxtep projects pull` require an explicit `instance_id` (throws / exit 1 when
  missing; accepts attach `.loxtep/project.json`). Optional `branch` and `commit_sha`
  are forwarded; platform resolves per-instance Pull branch from
  `metadata.repository_branch` when `branch` is omitted.
- **`instances list` summaries** include `environment_key` from
  `metadata.environment_key` (null when unset/blank; never invents `prod`).
- **Project default branch SoT:** `repository()` / workspace status / attach / clone
  prefer `repository_branch` over legacy `github_branch`.

## [0.14.9] - 2026-11-22

### Added

- **Workflows deploy fail-closed (loxtep#4867):** `client.build.workflows.deploy` and
  `loxtep workflows deploy` require an explicit `instance_id` (throws or exits when
  blank; no soft-prefer fallback). Optional `expected_environment_key` is forwarded to
  the platform deploy POST; a mismatch returns 409 `environment_key_mismatch`. CLI:
  `--instance-id` and `--expected-environment-key`.
- **Declared connection bindings lint (loxtep#4876):** `workspace-lint` validates
  per-connection `bindings[]` and project `.loxtep/connection-bindings.json`;
  multi-environment projects must declare a `prod` binding (fail closed). Entity JSON
  schemas re-synced from platform.

### Fixed

- Entity JSON schema pin updated to loxtep platform commit `21ceadce` (loxtep#4881).

## [0.14.8] - 2026-11-20

### Added

- **Shared discovery core + directory invite (loxtep#4807):**
  `connect/discovery/{types,fingerprint,auth-issue,metadata}` shared by MCP and
  directory adapters. `client.team.directory` —
  `discoverDirectoryPeople`, `proposeInvitees`, `inviteFromDirectory`. Gate is
  always `human_pick`; `inviteFromDirectory` refuses empty selection (never
  auto-invite all). CLI: `loxtep team directory discover --csv <path> |
  --connector-id <uuid> [--json]` (dry-run propose only). Complements MCP
  discovery (#4801 / loxtep-sdk#114) and Studio directory picker (#4805).
- **MCP discovery (loxtep#4801 P0+P1):** `client.connect.discovery` —
  `discoverLocalMcps`, `proposeConnectors`, `discoverAndPropose`. CLI:
  `loxtep connect discover [--apply] [--include-stdio] [--json]`. Reads Cursor /
  Claude / Codex / VS Code / mcporter MCP configs, proposes connectors, and on
  `--apply` creates `pending_auth` connectors plus human auth issues
  (`Authenticate {name}`, dedupe `connector-auth:{org}:{connector_id}`) for
  **first-party connector maps** and platform **`mcp-http`** for generic hosted
  HTTP/SSE MCPs (loxtep#4813). Never copies IDE vault tokens. Never maps MCP →
  `rest-api`. Disable mcp-http apply with `LOXTEP_MCP_HTTP_APPLY=0`.
- `client.context.issues.create` / `create_issue` (MCP `create_issue`) with
  client-side `dedupe_key` matching.

## [0.14.7] - 2026-11-17

### Added

- Deploy-token clients send `project_id` on Shape and data-contract reads. Interactive sessions do not.

## [0.14.6] - 2026-11-17

### Fixed

- `deployments.get` and `workflows.get` send `project_id` on the query. Pass it on the call, or the client uses its configured project (the deploy token's project). A user JWT with no project still omits it. `loxtep deployments get` does the same, and accepts `--project-id`.

## [0.14.5] - 2026-11-17

### Fixed

- `loxtep data-products iceberg rebuild --backfill-from` takes a `z/` queue eid. `z/` is the start of the queue. `checkpoint` and `start_of_queue` are refused.

## [0.14.4] - 2026-11-16

### Fixed

- Node dependencies: `zod` is `^4.6.7`, and `markdown-it` is pinned to `^14.3.3` so the high-severity advisory is not installed.

All notable changes to `@loxtep/sdk` will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.14.3] - 2026-11-14

### Added

- Schema fields report `nullable` separately from `required`. A field can be required and still allow null.

## [0.14.2] - 2026-11-13

### Added

- `client.build.data_products.iceberg.set_indexes(id, { analytics_indexes_enabled, bloom_filter_columns, row_embeddings })` sets a data product's Iceberg column statistics, bloom-filter columns and row embeddings, sending only what changes. CLI: `loxtep data-products iceberg indexes <id>`, with no flags it prints the current settings.
- `client.build.data_products.iceberg.set_history(id, enabled, { confirm })` turns a data product's event history table (`<name>.history`) on or off. It keeps the product's other storage settings, refuses when Iceberg is off, and needs `{ confirm: true }` to turn history off. CLI: `loxtep data-products iceberg history <id> [on|off] [--confirm]`; with no mode it prints the history status.
- `client.build.data_products.iceberg.trace(id, eid, { max_hops, max_rows })` follows one event upstream through the queues and data products that produced it. CLI: `loxtep data-products iceberg trace <id> --eid <z/eid>`.
- `iceberg.health()` now returns a typed `history` block (`status`, `max_eid`, `row_count`, `gap_after_eid`).

## [0.14.1] - 2026-11-11

### Added

- `client.define.quality_rules.suggestions` (`request`, `get`, `decide`) asks for suggested quality rules for a data product, lists them, and accepts (with optional edits) or dismisses each one. CLI: `loxtep quality-rules suggest|suggestions|accept|dismiss`.
- `client.build.data_products.consumption_suggestions` (`request`, `get`, `decide`) suggests which access methods to offer (SQL, API, webhook, export, BI), with a reason for each. Accepting publishes the method. CLI: `loxtep delivery suggest|suggestions|accept|dismiss`.

### Fixed

- `loxtep data-products query` strips `--json`, `--receipt`, and `--file <path>` before joining the SQL arguments. A statement whose last token starts with `--` is refused instead of being sent.

## [0.14.0] - 2026-11-07

### Added

- CI can authenticate with a long-lived deploy token. The CLI exchanges it for a short-lived project credential, so a pipeline can deploy without a browser or MFA.

### Changed

- `loxtep deploy` says so when the project is already deploying. Your request joins that deploy, and your latest changes deploy as soon as it finishes. The run id printed is the one already running.

## [0.13.1] - 2026-11-03

### Added

- `loxtep approval add` inserts an approval after a step and moves its children onto the approved path.
- `loxtep deploy` writes a declared approval node onto the flow. The handler is not uploaded.

## [0.13.0] - 2026-11-01

### Added

- Event writers and the `ingest create`, `transform create`, and
  `delivery create` commands accept `transport_mode`: `default` is the durable,
  recommended mode; `fast` minimizes latency but may cost more; and `volume`
  supports high throughput with delivery lag.

## [0.12.0] - 2026-10-30

### Added

- `loxtep start` command — interactive guided onboarding that walks a new user through authentication and platform setup.

## [0.11.1] - 2026-10-28

### Fixed

- `loxtep init` now points users to the hosted getting-started and quick-reference docs routes.

## [0.11.0] - 2026-10-25

### Removed

- **Breaking:** HTTP observe-proxy queue publish (`createHttpQueueWriter` /
  `POST /observe/queues/{queue}/events`) for self-hosted writers. Event publish
  is streams-only — configure LEO_* / `streams` in the AWS account that owns the
  bus. Missing stream config fails closed with a clear error.

## [0.10.0] - 2026-10-23

### Changed

- **Breaking:** Stream queue resolution no longer reads `storage.rstreams_queue` (removed from the platform customer API). The SDK requires `deployment_bindings.queue_name` (plus `bot_id` / `instance_id` for runtime writes) after deploy or runtime-queue-reconciliation. Removed the `rstreams_queue` create-input field.

## [0.9.38] - 2026-10-23

### Added

- Connection schema includes top-level `delivery_config` for outbound write policy (`table`, `write_mode`, upsert `primary_key`, batch sizes, `conflict_update`). `loxtep delivery create` scaffolds connector-delivery workflows with write policy under `delivery_config` (not `configuration`). Entity schemas are pinned to `LoxtepInc/loxtep` `4d8f526e7dcc27751d298d87fd32798739274af1`.
- HTTP client sends `x-loxtep-client` (`sdk` by default; CLI uses `cli`) for audit `context.source`.

## [0.9.37] - 2026-10-21

### Added

- Entity schemas accept `output_queue_display_name` and `error_queue_display_name` on connections, transformations, validations, quality rules, agents, and approvals. Data products accept `output_queue_display_name` for the upstream writer's output queue. `loxtep lint` and project push keep these fields. Schemas are pinned to `LoxtepInc/loxtep` `f6be71ea3ee9b1ca0a898a520152cc68c9c48a41`.

## [0.9.36] - 2026-10-21

### Fixed

- `loxtep projects push` resolves the workflows GitHub push Lambda function URL and posts there, so a sync that runs longer than API Gateway's 29 second limit no longer fails with `Endpoint request timed out`. Falls back to the API Gateway path when the stream URL is not published yet.

## [0.9.35] - 2026-10-20

### Fixed

- `loxtep projects pull` resolves the workflows GitHub pull Lambda function URL and posts there, so a sync that runs longer than API Gateway's 29 second limit no longer fails with `Endpoint request timed out`. Falls back to the API Gateway path when the stream URL is not published yet.

## [0.9.34] - 2026-10-20

### Fixed

- `loxtep lint` accepts a connector-free `type: sdk` input (or `connector_type: sdk` when `type` is absent). Native `save_workflow_bundle` already accepts that connection. Other connection types still require `connector_id`.

## [0.9.33] - 2026-10-20

### Added

- `client.build.triggers.reset_backfill` posts to a connection's reset-backfill path. CLI: `loxtep triggers reset-backfill <connection_id>` (`--rebaseline-config-hash`, `--instance-id`).

## [0.9.32] - 2026-10-19

### Fixed

- Vendored entity JSON Schemas re-synced from the platform's single source (`platform-backend/_core/src/workspace/entity-json-schemas/`, LoxtepInc/loxtep#3002). The old copy dated from 2026-07-24 and was read from an unused platform directory, so `loxtep lint` rejected valid entities: connection `connector_type` / `transfer_mechanism` / `ingestion_config.primary_key`, transform types `zip_arrays` / `route`, workflow `status: archived` / `archived_at` / `trigger.query_trigger`, data-product `kind` / `schema`, and more. Adds `projection.json`, `approval.json` and `agent.json`. The source commit (LoxtepInc/loxtep `3dbf25ff`, the #3007 squash merge) is pinned in `schemas/entity-json-schemas/SOURCE.json`.
- `loxtep lint` validates every entity type the SDK ships a schema for: `exports`, `quality-rules`, `containers`, `projections`, `approvals`, `agents`, and `workflows/<id>/_graph.json` (against `workflow-graph.json`). A JSON file at a path lint doesn't recognise is now reported as an error (`Unrecognised file …`) instead of being skipped silently, and it counts in `files_checked`.
- `InstanceCreateInput.connection_details.observe_api` no longer has `namespace`. POST /instances refuses it (LoxtepInc/loxtep#2956); the platform assigns the namespace.

### Added

- `EntityType.CONTAINER`, `PROJECTION`, `APPROVAL`, `AGENT` and `WORKFLOW_GRAPH`, plus `classifyPackagePath()` / `RECOGNISED_PACKAGE_PATHS` from the lint module.
- `pnpm run check:entity-schemas`, run in CI and before publish. It fails when any vendored schema differs from the pinned loxtep commit's git blob, or a file is missing or extra. `--source /path/to/loxtep` also verifies the pin against that checkout. `sync:entity-schemas` now copies from the checkout's HEAD commit, refuses uncommitted source changes, and removes schemas the source no longer has.

### Docs

- README: an SDK `Trigger` is the platform connection entity, not the workflow `trigger` property.

## [0.9.29] - 2026-10-15

### Fixed

- CLI `data-products iceberg rebuild` prints the instance refusal (`details.error` / `downstream_message`) and each failed dry-run check from `details.result.validations`, not only the generic queue-failure title.


## [0.9.28] - 2026-10-13

### Added

- `client.meaning.ontology.create_relationship` accepts `source_uri`, `predicate_uri`, and `target_uri` for a system-pack class assertion. CLI: `loxtep ontology link-class`.

### Fixed

- `client.build.workflows.preview_query_trigger` and `run_query_trigger` send `project_id` from the call or the client. They refuse before any request when neither is set. CLI: `--project-id` on `workflows preview-query-trigger` and `workflows run-query-trigger`.

## [0.9.27] - 2026-10-12

### Added

- `client.governance.policies` and `client.governance.access_requests` wrap policy CRUD and access-request create, list, and decide. `client.build.data_products.semantic_inference` requests, reads, and promotes hosted inference. `client.meaning.ontology` discovers and accepts relationships, and `client.entities.infer_projection` infers an entity projection. `client.review.cdlc` adds `list_artifacts`, `submit_for_review`, `list_cdlc_review_queue` (alias of `list_review_queue`), `list_identity_clusters`, `approve_review`, and `bridge_semantics`. `emit_semantic_gap_candidate` stays MCP-only.

## [0.9.26] - 2026-10-12

### Added

- `client.meaning.proposals.infer_definitions(ids)` drafts glossary text onto
  pending `vocabulary_term` proposals. `accept(id, { definition? })` can supply
  a definition on resolve. CLI: `loxtep proposals list|accept|reject|infer-definitions`.

## [0.9.25] - 2026-10-10

### Added

- `data_products.query_receipt` keeps the native warehouse `query_id`, status, errors, timing, and execution metadata. `query` still returns rows, and only when status is `completed`. A failed query throws `WarehouseQueryError` with `query_id`. Any other status, including a missing status, is an error and is not rewritten to completed.
- `data_products.iceberg` wraps enable, config, health, files, snapshots, rebuild, and cancel.
- `data_products.export_events` reads retained trace events with an explicit start or `from_beginning`. It does not commit a reader checkpoint.
- `define.quality_rules` wraps `/dataproducts/quality-rules`. `get` scans the list because there is no GET-by-id route.
- `meaning.semantic.apply_glossary_bindings` posts `/semantic-layer/glossary/bindings`.
- CLI: `data-products iceberg`, `data-products export`, `data-products primary-entity`, `data-products query --receipt`, `data-contracts update`, `quality-rules`, `define glossary`, and `define apply-glossary`. Usage is in `nodejs/docs/data-plane-cli.md`. `--wait` finishes only when health `job_id` or `backfill_job_id` is the accepted job.
- HTTP requests send `x-loxtep-instance-id` from the client instance. `setInstanceId` changes it. Queue metadata for a name absent from that instance is `not_visible` or `empty_on_selected_instance` and does not invent checkpoints.

### Notes

- Python stays 0.7.2. `loxtep` on Python delegates these commands to the Node CLI. Python `DataProductsApi.query` still returns rows only.
- Rebuild cancel returns the native error. Stage instances without a cancel route report `endpoint_missing`. A queued rebuild is not completion.
- This package is source 0.9.25 until the `v0.9.25` tag is published. The deployed data-products service must include the read-only dry-run handler before a live dry run is read-only.

## [0.9.24] - 2026-10-09

### Added

- **Workspace lint and push include project schemas and contracts.** `loxtep lint`
  checks project-root `schemas/` and `contracts/`, plus workflow-scoped copies.
  A contract `schema_ref.schema_version_id` must name a schema in the package
  or a version id that is already published.
- **`loxtep push`** sends those project files once, on the first workflow's
  `save_workflow_bundle` call.
- **`dataContracts.create`** accepts `schema_ref` and still accepts
  `schema_version_id`. Help documents
  `PUT /dataproducts/datacontracts/{id}` as the way to bind an existing contract.

### Fixed

- **`loxtep generate --help`** prints usage and returns before generate, so it
  does not write `.loxtep/generated/index.ts`.


## [0.9.23] - 2026-10-08

### Fixed

- **Self-hosted `get_writer`** — route writes through
  `POST /observe/queues/{queue}/events` (with `x-loxtep-instance-id`) instead of
  central-account BusWriter Kinesis, which cannot see customer-account streams.
- **`createQueueWriter.close()`** — surface load-stream flush errors as rejected
  promises instead of unhandled `error` events.

## [0.9.22] - 2026-10-07

### Added

- **`client.build.workflows.preview_query_trigger` / `run_query_trigger`** — MCP
  `loxtep_build` ops for enrichment D14 SQL derivation (dry-run SELECT sample /
  on-demand producer invoke).
- **CLI** `loxtep workflows preview-query-trigger` and
  `loxtep workflows run-query-trigger`.

## [0.9.21] - 2026-10-01

### Fixed

- **Workspace lint / push / deploy alignment**
  - Index entities by type-specific primary IDs (`transformation_id`,
    `validation_id`, `connection_id`, …) so upstream references resolve.
  - Require canonical `data-product-trigger` spelling (reject
    `data_product_trigger`).
  - `loxtep push` runs the same entity-package lint as deploy before any
    `save_workflow_bundle` mutation.
  - CLI `transform` / `delivery create` emit `data-product-trigger` (via `type` only; omit invalid `connector_type` so post-create lint passes).

## [0.9.20] - 2026-10-01

> Note: `0.9.19` was accepted by npm as a staged version but never became
> publicly installable (`Cannot publish over previously staged version`).
> This release is the public ship of the same product-definition work.

### Added

- **Product definition proposals** (`client.define.product_definition`)
  - MCP `loxtep_define` ops: evidence, submit/revise/list shape + semantic
    bindings, skill, batch, start procedure.
  - Thin REST: status, approve, apply, withdraw
    (`/semantic-layer/product-definition`).
  - CLI: `loxtep define status|evidence|list|get|submit-shape|submit-semantic|
    approve|apply|withdraw|skill|start-procedure|batch`.
  - Docs: `docs/sdk-mcp-mapping.md` product-definition section.

## [0.9.18] - 2026-09-28

### Added

- **Authored concept registration parity**
  - `create_concept` accepts optional `canonical_key` and `aliases`.
  - `client.meaning.ontology.repair_vocabulary` →
    `POST /semantic-layer/migrations/ontology-vocabulary-repair` (dry-run default).
  - Thesaurus term type includes `concept_uri`.
  - Bundle import result surfaces `loss_report` (Python `import_` too).

## [0.9.17] - 2026-09-28

### Added

- **Phase 2 meaning/define SDK parity**
  - `client.meaning.thesaurus`: `create_term`, `get_term`, `update_term`,
    `delete_term`, `sync_vocabulary`, `create_enterprise_override` (plus existing
    `list_terms` / `resolve_canonical_key` / `append_synonym`).
  - `client.define.shapes`: domain canonical shapes — `create`, `list`, `get`,
    `apply`, `align` (`patch_schema` with `aligned_to_concept_uri`). Distinct
    from `client.define.schemas` (data-product schemas).
  - `client.meaning.proposals`: `list`, `accept`, `reject`, `accept_batch`,
    `reject_batch`.
  - `client.meaning.bundles.import` with Phase 0 skip/error surfacing (`partial`).
  - Docs: `docs/sdk-mcp-mapping.md` + `AGENTS.md` updated for true MCP↔SDK
    parity (and explicit MCP-only gaps).

## [0.9.16] - 2026-09-22

### Added

- **Bundled `shopify-orders` template** — `loxtep init --template shopify-orders`
  materializes a runnable sample: `workflows/orders-enricher.ts`,
  `events/order-created.json`, `package.json` / `tsconfig.json`, `AGENTS.md`,
  and skill YAML (no longer leaves `workflows/` empty).
- **`loxtep setup`** — idempotent provisioning of `orders_raw` +
  `orders_enriched` via `ingest create --deploy` for the shopify-orders sample.
- **Try-it onboarding E2E script** — `pnpm run test:e2e:try-it`.

### Fixed

- **`loxtep test` TypeScript loading** — loads `.ts` workflow modules via bundled
  `tsx`; surfaces underlying import errors instead of only "module not found".
- **`loxtep test` exit codes** — handler failures and guarded-operation
  reject/timeout now exit nonzero (skipped writes can no longer look successful).
- **HandlerContext.toolbox** — typed optional toolbox for authoring handlers.
- Import path in sample workflow: `../.loxtep/generated` (not `./.loxtep/...`).
- **BusWriter STS for stream I/O** — login STS credentials are passed into
  `leo-sdk` Kinesis/DDB/S3/Firehose clients; `get_writer` / `get_reader` use the
  client-wired runtime instead of a bare default-profile SDK (fixes
  AccessDenied on shared/org buses during `loxtep test`).
- **`loxtep deploy` removals** — never call `projects.delete` for local
  entity-package workflow IDs (ingest/transform/delivery); skip remote
  removals until a real workflow-delete API exists.

## [0.9.15] - 2026-09-22

### Fixed

- **CLI `DEP0187` with workspace streams** — `LoxtepClient` no longer constructs
  `leo-sdk` eagerly when `streams` is present in `.loxtep/project.json` /
  config. REST-only commands (e.g. `loxtep connectors list`) skip the stream
  runtime until `resolve_stream_sdk()` / reader-writer use. Completes the
  0.9.6 lazy-import fix for attached workspaces.

## [0.9.14] - 2026-09-21

### Added

- **Instance connector VPC** — `client.workspace.instances.create` /
  `.update` accept `connection_details.connector_vpc` (two private subnet IDs +
  security group). CLI: `loxtep instances update` and `--subnet-id` /
  `--subnet-id-2` / `--security-group-id` on create.
- **On-demand runtimes redeploy** — `client.workspace.instances.redeploy_runtimes(id)`
  and `loxtep instances redeploy-runtimes <id>` (`force_runtimes_redeploy` on
  PUT). Requires the matching organizations PUT from LoxtepInc/loxtep#2204.

## [0.9.13] - 2026-09-14

### Fixed

- **`loxtep attach`** — reject instances with an empty `api_url` before writing
  `.loxtep/project.json`, with a clear error instead of opaque schema validation
  failure. Project config validation errors now include field-level details.

## [0.9.12] - 2026-08-17

### Added

- **`loxtep instances stream-config [<instance_id>]`** — prints bus resource
  names (`LeoCron`, `LeoS3`, …) via JWT
  `GET /organizations/instances/{id}/stream-config`. Defaults to the attached
  workspace instance / `LOXTEP_INSTANCE_ID`. Hosted MCP does not expose this.

## [0.9.11] - 2026-08-12

### Fixed

- **`createRStreamsSdk` / stream I/O** — restore top-level
  `createRequire(import.meta.url)` in `leo-runtime.ts`. The 0.9.7
  `new Function('return import.meta.url')` workaround always throws
  `SyntaxError: Cannot use 'import.meta' outside a module` (Function bodies
  are Scripts, never Modules), breaking `get_writer()` / `get_reader()` for
  every consumer from 0.9.7–0.9.10. Jest maps the module to a CJS-safe stub
  (and excludes it from coverage) instead of breaking the real runtime.

## [0.9.10] - 2026-08-12

### Fixed

- **CLI API host from credentials** — `resolveCliApiUrl` prefers credentials
  `api_base_url` over a stale `~/.loxtep/config.json` `api_url`. Stops sending
  a host-bound login token (e.g. apidev `CLISESS#`) to production and getting
  `users:read` RBAC denials on `loxtep whoami`. `LOXTEP_API_URL` still wins.
  `whoami` prints a hint when the error looks like that mismatch.

## [0.9.9] - 2026-08-11

### Changed

- **Session channels stay isolated** — library `login()` defaults to
  `client_channel: 'sdk_node'` (`SDKSESSNODE#`). CLI console/browser login
  explicitly uses `cli` (`CLISESS#`). Library `browserLogin()` defaults to
  `/auth/sdk?runtime=node`; CLI passes `channel: 'cli'` → `/auth/cli`.

## [0.9.8] - 2026-08-11

### Changed

- **CLI browser login** opens `/auth/cli` instead of `/auth/mcp`. The app mints a
  dedicated CLI session (`CLISESS#`) via `/app/auth/delegate-session`, so web SPA
  token refresh no longer revokes CLI credentials. Re-run `loxtep login` once
  after the platform deploy that ships this change.

## [0.9.7] - 2026-08-10

### Added

- **Phase A SDK/CLI surface parity** — typed REST under the existing 10 MCP
  facades (no new hosted tools):
  - **`client.meaning.ontology`** — ontology concepts CRUD + relationships
    (`list/get/create/update/delete_concept`, `create/get_relationships`).
  - **`client.meaning.packs`** + CLI `loxtep packs list|activate|status` —
    vocabulary pack recommend / enable / activation-state.
  - **`client.meaning.semantic`** — `search_semantic_layer`,
    `get_semantic_artifact`, `get_semantic_completeness`.
  - **`client.review.cdlc`** + CLI `loxtep cdlc transition|review-queue` —
    lifecycle get/transition, propagate, lineage, deps, steward review queue.
  - **`client.review.mining`** + CLI `loxtep candidates list|act` —
    `run_mining_pass`, `list_candidates`, `act_on_candidate`.
  - **`client.context.procedures`** — graph procedures CRUD +
    `import_process_graph` / `export_process_graph` (list path now targets
    authored graph procedures, not PI discovery).
  - **`client.context.process_intelligence.decisionTraces`** — causal chain,
    similar decisions, and create-with-links (LOX-1226 / LOX-1248).
  - **`client.context.issues` / `.goals` / `.workstreams`** — thin agent-
    orchestration **reads** (`list`/`get`); writes remain MCP-only.
- **Docs** — `docs/sdk-mcp-mapping.md` + `AGENTS.md` updated for the Phase A
  surface (ontology/packs/semantic, CDLC/mining/candidates, procedures,
  decisionTraces, agent-workspace reads).

### Changed

- **`client.context.procedures.list`** — now targets authored graph procedures
  (`GET /graph/organizations/{org}/procedures`) instead of the
  process-intelligence discovery list. Filters match MCP (`status`, `name`,
  `domain_id`, …); pagination args from the old PI wrapper are removed.

## [0.9.6] - 2026-08-10

### Fixed

- **CLI `DEP0187` warning** — stop eagerly importing `leo-sdk` on every command.
  REST-only commands (e.g. `loxtep data-products list`) no longer load the stream
  runtime, avoiding Node's `fs.existsSync` deprecation from leo-sdk's
  `leoConfigure` side effect. `leo-sdk` is still required lazily when constructing
  a stream reader/writer.

## [0.9.5] - 2026-08-10

### Fixed

- **CLI auth / expired session** — when JWT or AWS SigV4 STS credentials are expired
  and `/auth/refresh` fails (e.g. session revoked), fail fast with
  `AuthenticationError` and `Run: loxtep login` instead of signing with dead STS
  and dumping `AuthorizationError: The security token included in the request is
  expired`. Also map API Gateway ExpiredToken `403` to authentication (not RBAC),
  retry refresh once on that status, and print a one-line CLI error instead of a
  stack dump.

## [0.9.4] - 2026-08-07

### Fixed

- **Error sanitization** — strip Knex/Postgres SQL statements and column lists from
  platform error messages (e.g. catalog index failures on `loxtep push`). Known
  unique constraints rewrite to plain language ("a data product with this name
  already exists in the project") instead of dumping `insert into "data_products" (…)`.

## [0.9.3] - 2026-08-07

### Fixed

- **`loxtep push` / `parseHttpError`** — surface nested `details.error` when the API
  returns opaque wrappers like `Workflow bundle catalog index failed` (so the
  underlying catalog failure is visible in the push summary).
- **`loxtep lint`** — fail on duplicate workflow or data-product `name` values across
  the local project (matches Postgres `UNIQUE(project_id, name)`), including when
  `--workflow` scopes schema checks to one package.

## [0.9.2] - 2026-08-07

### Fixed

- **`loxtep triggers get` / `targets get`** — when `--workflow-id` is omitted, resolve
  it from the project entities list before calling the workflow-scoped entity API
  (backend requires `workflow_id`). Same for update/delete/test.
- **`triggers list` summary** — include `workflow_id` so list → get is usable
  without psychic powers.

## [0.9.1] - 2026-08-07

### Added

- **`client.observe.list_deployments` / `get_deployment`** — REST parity with MCP
  `loxtep_observe` deployment status ops (`GET /workflows/deployments` and
  `GET /workflows/deployments/{id}`). Also available via
  `client.workspace.deployments`.
- **`loxtep deployments list | get <id>`** — CLI poll surface after `loxtep deploy`
  (replaces the old "CLI status poll TBD" toast).
- **`loxtep approvals list | approve <id> | reject <id>`** — CLI parity with
  `client.review.approvals` / MCP `loxtep_review` HITL inbox.

## [0.9.0] - 2026-08-07

### Added

- **`loxtep projects clone` (LOX-1188)** — Cloud→Local project materialization
  (GitHub clone when linked, or workspace export for unbound projects), plus
  `projects pull` / `projects push` GitHub sync wrappers.
- **`loxtep link` / `projects link` (LOX-1186)** — bind a cloud project to a local
  directory and track known locals in `~/.loxtep/workspaces.json`.
- **Unpublished inventory (LOX-1187)** — `loxtep status --unpublished` and
  `loxtep projects changes` list Local→Cloud / Cloud→Deployed file+entity
  deltas (workflows, connections, data products, schema package) using the same
  discovery as `loxtep push`. Compares against `.loxtep/push-manifest.json`
  (written on successful push); escalates with cloud workflow ids when linked.
  `loxtep deploy` **warns** (does not block) when Local→Cloud is dirty.
- **`loxtep status`** — cwd-first project workspace status
  (local attach + API host, GitHub linked|unbound, never-deployed / deployed /
  stale, Local→Cloud and Cloud→Deployed dirty summaries, next-action hint).
  Distinct from `loxtep observe status`. `--json` emits the full
  `ProjectWorkspaceStatus` payload.
- **Enriched `loxtep projects list|get`** — cheap flags for github / local path
  (when cwd matches) / deployed when detectable via deployments list.
- **Deployments list client** — `client.workspace.deployments.list` →
  `GET /workflows/deployments`.
- **Project workspace status schema (LOX-1184)** — Zod + TypeScript types for
  three-layer local / cloud / deployed status, unpublished deltas, list
  enrichment, and population cost ceilings. Docs:
  `docs/project-workspace-status.md`. Consumers: CLI `status` /
  enriched `projects list|get`, MCP `get_project_workspace_status`
  (planned).

### Fixed

- **`loxtep deploy` tracking** — surfaces a real deployment / tracking id from
  the deploy response instead of printing `undefined` for `run_id`.

## [0.8.0] - 2026-08-03

### Added

- **`loxtep connectors test <connector_id>`** — connectivity probe
  (`POST /connectors/{id}/test`), distinct from sample capture and from
  `loxtep test <module>` (workflow modules).
- **`loxtep connectors capture-samples <connector_id> --entity-type <name> [--limit N]`** —
  bounded entity sample fetch (`POST /connectors/{id}/capture-samples`, limit 1–25).
- Matching SDK client methods on `client.connect.connectors` for `test` and
  `capture_samples`.

### Fixed

- Jest CI no longer fails with a green suite when CLI tests leave a sticky
  `process.exitCode = 1` on worker processes (`jest.setup.cjs` clears it after
  each test).
- CLI help no longer mentions internal MCP operation names (customer-facing
  surface only).

## [0.7.30] - 2026-07-28

### Added

- **`LOXTEP_CONFIG_DIR`** — `getConfigDir()` honors this env override (parity with
  Python), so tests and CI can isolate `~/.loxtep` without mocking `homedir`.
- **`requireAutoConfig()`** — shared ValidationError paths for missing
  `project.json` / `credentials.json` (used by `fromWorkspace`).

### Changed

- **`fromWorkspace` tests** use `shared/fixtures/workspace/` + `LOXTEP_CONFIG_DIR`
  instead of conditional skips when the developer machine has real credentials.

## [0.7.29] - 2026-07-25

### Fixed

- **Update-available notice** is now styled (bold yellow, `⚠` marker) instead of
  plain text, so it's harder to miss among other CLI output.
- **Update-available notice now prints on every command**, not just ones that
  succeed. `requireCliClient()`'s `process.exit(1)` (hit on any command run
  without valid login) used to hard-kill the process before `main()`'s
  `finally` block could await the pending update check, silently dropping the
  notice. Added `startUpdateCheck()`/`waitForUpdateCheck()` so early-exit
  paths can wait for it too.

## [0.7.28] - 2026-07-25

### Fixed

- **`loxtep deploy`** now recognizes and activates local `workflows/<id>/workflow.json`
  packages (the `ingest`/`transform`/`delivery create` output), not just flat
  `.ts`/`.js` modules. Previously it printed `No workflow modules found in
  workflows/. Nothing to deploy.` for SDK-first projects even after a
  successful `provision`/`lint`/`push`, silently no-op'ing the documented
  golden path (`provision → lint → deploy`). It now pushes
  (`save_workflow_bundle`) + reindexes + activates (`workflows.deploy`) any
  local JSON-entity packages when no `.ts`/`.js` modules are found — the same
  sequence `loxtep ingest create --deploy` already used successfully.

## [0.7.27] - 2026-07-24

### Fixed

- **Workspace context loads** paginate at the platform max page size (100)
  instead of requesting `1000` in a single call, which exceeded the platform
  ceiling and silently dropped results past the cap. Affects `loxtep generate`
  and any client that resolves the full workspace context.
- **`buildPlatformRequestUrl`** scopes the `/dataproducts` URL-doubling fix to
  the `/dataproducts` resource itself, instead of rewriting every sibling path
  that shares the prefix (e.g. `/dataproducts/<id>/tables`).
- **Ajv loader** resolves the vendored schema validator relative to the
  `validate-entity` module, not the process entry point, so `validateEntity()`
  works under `pnpm`'s symlinked node layout.

## [0.7.26] - 2026-07-24

### Added

- **CLI update notifier:** after each command, if a newer `@loxtep/sdk` is on npm,
  print an upgrade hint to stderr (cached 24h under `~/.loxtep/update-check.json`).
  Opt out: `LOXTEP_NO_UPDATE_NOTIFIER=1` / `NO_UPDATE_NOTIFIER=1`, or any truthy `CI`.
- **CLI stage creates:** `loxtep ingest create` (alias `provision`), `transform create`,
  `delivery create` (`workflow_type: delivery`), `loxtep push` (bundle + reindex).
- **`--iceberg`** on ingest create → `storage.iceberg_enabled` on the source DP.
- **`projects.reindex`** client method for post-push index refresh.
- **Targets / triggers API** uses project entities
  (`/workflows/projects/{project_id}/entities/.../connections`), not the removed
  consumptions or `/workflows/connections` routes.

### Changed

- Hard cutover terminology: delivery workflows use `workflow_type: delivery`;
  ingest = trigger connection, delivery = target connection.

## [0.7.25] - 2026-07-24

### Fixed

- **`buildPlatformRequestUrl`** preserves query strings (`?page_size=…`, filters).
  Default URL resolution previously stripped them, silently defeating pagination
  and filtered list/search calls.
- **`login --console`** persists `api_base_url` into `credentials.json` (same as
  browser OAuth), so later commands do not fall back to prod when `LOXTEP_API_URL`
  is unset.
- **`credentials.json`** is written/chmod'd to mode `0600`.
- **HTTP 400 parsing** also reads `field_errors` nested under the platform
  `error` envelope.

## [0.7.24] - 2026-07-24

### Added

- **Vendored entity JSON schemas** under `schemas/entity-json-schemas/` with Ajv
  `validateEntity()` for offline validation. Sync from platform with
  `pnpm run sync:entity-schemas -- /path/to/loxtep`.
- **`loxtep connectors list [--type sdk]`** — API-backed connector listing.
- **`loxtep lint [--workflow <id>]`** — offline schema + relationship lint of the
  local entity package.
- **`loxtep deploy --dry-run`** — lint-only preflight (same engine as `loxtep lint`).

### Changed

- **`loxtep ingest provision`** is local-first: reuse/create an SDK connector via
  API, write `connectors/` + `workflows/<id>/` JSON, validate, then stop. No
  `save_workflow_bundle` / deploy by default. Pass `--deploy` to publish; use
  `--connector-id` to force reuse; `--dry-run` validates without writing files.

## [0.7.23] - 2026-07-24

### Fixed

- **`loxtep ingest provision`** now sends `metadata.instance_id` (and `project_id` /
  `region` when known) when creating the SDK connector. Multi-instance orgs were
  getting a opaque `ValidationError: Validation Error` because the platform
  requires an explicit instance for SDK connectors.
- **HTTP 400 parsing** prefers a string `error.details` over a generic title like
  `"Validation Error"`, so CLI failures show the real platform reason.

## [0.7.22] - 2026-07-24

### Changed

- **`sdk-first-ingest.md`** — rewritten for the developer mental model (workspace
  → attach → create data product → `get_writer`); removed internal platform jargon.
- **Docs / READMEs** — removed `node_modules/@loxtep/sdk/docs/examples/*.mjs` run
  instructions and deleted the example scripts; write path is inline `get_writer` +
  `write()` in application code only.
- **CLI help** — `loxtep --help`, `ingest provision`, and `config init` no longer
  point readers at `node_modules/.../docs` or example scripts.

## [0.7.21] - 2026-07-23

### Fixed

- **HTTP errors** from the Loxtep API now surface the platform message
  (`{ success: false, error: { message, details } }`) instead of generic `HTTP 404`.
- **`instances.get_stream_config` / `loxtep attach`** call only the primary organizations
  endpoint (`GET /organizations/instances/{id}/stream-config`); client-side observe/metadata
  fallbacks removed.

## [0.7.20] - 2026-07-23

### Fixed

- **`loxtep attach`** no longer fails when `GET /organizations/instances/{id}/stream-config`
  returns **404** (endpoint not yet deployed): falls back to **`GET /observe/stream-config`**
  with `x-loxtep-instance-id`, then inline `metadata.rstreams` on the instance record.
- **`instances.get_stream_config`** uses the same resolution chain and returns `{ config, source }`.

### Deprecated in 0.7.21

- Client-side observe/metadata fallbacks introduced in 0.7.20 were removed; fix resolution on
  the organizations stream-config endpoint instead.

## [0.7.19] - 2026-07-23

### Fixed

- **`instances.get_stream_config`** (and **`loxtep attach`**) called
  `/instances/{id}/stream-config`, which resolves to a non-existent public route and
  returned **403 Forbidden**. Now uses
  `/organizations/instances/{id}/stream-config`, matching the platform API and
  `DataProductResolver` / `resolve_stream_sdk`.

## [0.7.18] - 2026-07-23

### Fixed

- **`loxtep attach`** now fetches `GET /instances/{id}/stream-config` and writes
  `region` + `streams` (LeoEvent, LeoStream, LeoCron, LeoS3, LeoKinesisStream,
  LeoFirehoseStream, LeoSettings) into `.loxtep/project.json` so `get_writer` /
  queue I/O work without manual LEO_* env or `~/.loxtep/config.json` bus setup.
- **`LoxtepClient.fromWorkspace()`** passes workspace `region` and `streams` into
  the client constructor.
- **`loxtep config list`** indicates when streams come from project.json vs global
  config.

## [0.7.17] - 2026-07-23

### Added

- **`workflows.save_workflow_bundle(project_id, { files, dry_run? })`** — HTTP
  wrapper for `POST /workflows/projects/{project_id}/workflow-bundle` (same
  bundle shape as agent `save_workflow_bundle`; requires platform workflows MS
  with the new endpoint deployed).
- **`buildSdkIngestBundle()`** — builds SDK-ingest topology (SDK connector
  connection node → source data product) for programmatic or CLI provisioning.
- **CLI `loxtep ingest provision`** — create SDK connector, save workflow
  bundle, and deploy to the attached instance (`--dry-run`, `--no-deploy`,
  `--name`, `--domain-id`).
- **CLI `loxtep bundle save`** — persist a workflow bundle JSON file
  (default `.loxtep/sdk-ingest-bundle.json`; supports `--dry-run`).
- **Docs** — [SDK-first ingest](./docs/sdk-first-ingest.md), example scripts
  (`generate-ingest-bundle.mjs`, `write-events.mjs`), and Getting Started updates
  for the MCP-free greenfield path.

## [0.7.16] - 2026-07-23

### Changed

- **CLI `list` stdout** is now a bare JSON **array** of summary rows (same as
  `instances list`), not `{ items, pagination }`. Pagination and cursor metadata
  remain in the raw API response, visible with `--debug` or `LOXTEP_DEBUG=1`.
  Affected: `projects`, `domains`, `data-products`, `workflows`, `triggers`,
  `standards`, `data-contracts`, `activity`, and `improvements`.

## [0.7.15] - 2026-07-23

### Changed

- **All CLI `list` commands** print pruned summary rows (IDs, names, status, and
  other fields needed to pick resources or configure workflows) instead of full
  API records. Affected: `domains`, `data-products`, `workflows`, `triggers`,
  `standards`, `data-contracts`, `improvements`, and `activity` (plus existing
  `instances list`). Use `--debug` or `LOXTEP_DEBUG=1` to dump the raw API payload to
  stderr. *(0.7.16: stdout is a bare array; pagination only in debug output.)*
- **`loxtep projects list | get <id>`** — discover project UUIDs in your org.
- **Getting Started** — documents what a project is, where `project_id` comes
  from (`init` / `config list`), and that `workflows list` uses the workspace
  project automatically (no `--project-id` required after `init`).

### Fixed

- **`loxtep config list`** and CLI client defaults now merge `.loxtep/project.json`
  (from `loxtep init` / `attach`) with `~/.loxtep/config.json`. Previously only
  the global config file was read, so `organization_id`, `project_id`, and
  `instance_id` showed as `(not set)` even after a successful init+attach.
  When attach sets a per-instance API gateway URL, `config list` also shows
  `workspace_api_url` separately from the platform `api_url`.
- **`loxtep init`** — requires authentication to register (or `--project-id` to
  bind) a platform project. No more silent `proj_local_*` ids that pass init but
  fail on `attach`/`generate`. Re-running `init` after login upgrades stale local
  ids. Lifecycle commands reject local-only `project_id` values with a clear fix.

## [0.7.14] - 2026-07-23

### Fixed

- **`instances.get()` / `loxtep attach --instance`** — production returns the
  instance as `{ success, data: Instance }`, not `{ data: { instance } }`. The
  SDK now normalizes both shapes (same pattern as `instances list` and
  `whoami`), fixing `TypeError: Cannot read properties of undefined (reading
  'instance_id')` on attach.

## [0.7.13] - 2026-07-23

### Changed

- **`loxtep instances list`** prints a pruned summary (`instance_id`, `name`,
  `api_url`, `region`, `status`, `instance_type`) instead of full API records
  (no `stack_id`, `connection_details`, or internal metadata). Use
  `LOXTEP_DEBUG=1 loxtep instances list --debug` for the raw API payload.

### Fixed

- **CLI HTTP auth** — `whoami` and `instances list` no longer use hardcoded dummy
  SigV4 (`cli`/`cli`). They share `createCliHttpClient`, which loads STS credentials
  from `credentials.json`, proactively refreshes when missing/expired, and warns when
  only dummy creds remain (empty HTTP 200 bodies).
- **`whoami`** — debug prints the resolved request URL; detects empty/non-JSON
  `{ "message": "OK" }` bodies; fetches organization name when JWT only has
  `organization_id`.

## [0.7.12] - 2026-07-23

### Fixed

- **`loxtep instances list`** no longer silently returns `[]` when the API uses
  alternate list shapes (`data` as an array, `data.instances`, double-wrapped
  envelopes). Empty output now exits non-zero with guidance.
- **CLI API host resolution** prefers `api_base_url` saved at browser login over
  the baked-in production default when you have not set `api_url` in config —
  fixes dev/prod mismatches that returned empty lists and blank `whoami`.

## [0.7.11] - 2026-07-23

### Fixed

- **`loxtep whoami`** parses double-wrapped `{ success, data }` envelopes, camelCase
  `/users/me` payloads, and falls back to JWT claims when the API body is sparse.
- **Browser login** persists `api_base_url` from the app OAuth callback (matches the
  API host you actually authenticated against).
- **`whoami`** exits non-zero and prints guidance when identity fields are still
  placeholders; use `LOXTEP_DEBUG=1 loxtep whoami` or `loxtep whoami --debug` to
  inspect the raw API response.

## [0.7.10] - 2026-07-23

### Fixed

- **`loxtep whoami`** parses the production `{ success, data: { user, organization } }`
  envelope instead of expecting flat top-level fields (which showed `—` for email/org).

### Added

- **CLI integration test suite** — mock platform API, read-only and mutating command
  tests, local lifecycle (`init` → `attach` → `generate` → `deploy`), and opt-in
  staging smoke (`LOXTEP_CLI_SMOKE=1`).
- **`parseCurrentUserResponse`** shared helper for session/whoami envelope parsing.
- **`fetch_fn`** on CLI client creation; **`cliOptions`** injection on
  `generate`, `deploy`, and `test` commands for integration tests.

### Changed

- **README and docs** rewritten for greenfield onboarding:
  `login` → `init` → `attach` → `generate` before stream I/O or manual client config.
- **`tsconfig.json`** excludes `**/__tests__/**` from the publish build.

## [0.7.9] - 2026-07-23

### Fixed

- **Browser login** no longer hangs after printing success: the localhost callback
  server now destroys keep-alive connections and closes immediately so the CLI
  process exits as soon as tokens are saved.

## [0.7.8] - 2026-07-23

### Changed

- **README and quick reference** use customer-facing API area names instead of
  internal MCP facade terminology (`loxtep_session`, "MCP-aligned facades", etc.).
  SDK paths (`client.build`, …) are unchanged.

## [0.7.7] - 2026-07-23

### Changed

- **CLI help** no longer exposes internal MCP facade names (`loxtep_session`,
  `client.build`, etc.). Commands are grouped under customer-facing headings
  (Authentication, Workspace, Build & deploy, Governance, …).

## [0.7.6] - 2026-07-23

### Added

- **`loxtep --version`** (also `-V` and `loxtep version`) prints the installed
  `@loxtep/sdk` semver, e.g. `@loxtep/sdk 0.7.6`.

## [0.7.5] - 2026-07-23

### Changed

- **CLI help** (`loxtep --help`) reorganized under **MCP-aligned SDK facades**
  (Session, Workspace, Build, Define, Review, Query, Observe, Context) instead
  of a flat command list. Help text lives in `src/cli/help.ts`.

## [0.7.4] - 2026-07-23

### Changed

- **Documentation** defaults to **pnpm** (`pnpm add`, `pnpm exec loxtep`) instead of
  npm/npx across README, getting started, quick reference, and SDK pairing.
- **New guide:** [`docs/code-first-cli.md`](./docs/code-first-cli.md) documents the
  `loxtep init → attach → generate → test → deploy` workflow, when init is
  required vs login-only programmatic use, and cross-links from getting started
  and quick reference.
- CLI auth hints now reference `pnpm exec loxtep login` for consistency with docs.

## [0.7.3] - 2026-07-23

### Fixed

- **`loxtep login`** now saves credentials to **`./.loxtep/credentials.json`** in
  the current working directory by default (not `~/.loxtep/credentials.json`).
  Use `--global` for the home-directory path. Read resolution walks upward for
  a local `credentials.json` before falling back to global.

## [0.7.2] - 2026-07-23

### Changed

- **Documentation** aligned with **v0.7.0+ MCP facade API**: README, getting
  started, quick reference, event replay cookbook, and AGENTS guidance now use
  `client.get_writer` / `client.get_reader` and facade paths
  (`client.build.*`, `client.observe.*`, etc.) instead of removed flat
  namespaces (`client.data_products`, `client.workflows`, …).
- **Module export docs** corrected: import from `@loxtep/sdk` (and
  `@loxtep/sdk/errors` only for the errors subpath).

## [0.7.1] - 2026-07-23

### Security

- **js-yaml** upgraded to **4.3.0+** ([GHSA-52cp-r559-cp3m](https://github.com/advisories/GHSA-52cp-r559-cp3m) /
  CVE-2026-59869): fixes quadratic CPU use from chained YAML merge-key (`<<:`) documents.

### Changed

- **leo-sdk** bumped **7.1.12 → 7.1.21** (latest npm; lodash already at 4.18.x upstream).
- **Dependency overrides** (transitive hardening for npm consumers):
  - `uuid` → **^11.1.0** (leo-sdk still declares 8.x)
  - `fast-csv` → **^5.0.7** (drops deprecated `lodash.isequal`; leo-sdk still declares 4.x)
  - `lodash` → **^4.18.0** (unchanged)

## [0.7.0] - 2026-07-23

### Breaking changes — MCP-aligned client facades

`LoxtepClient` now exposes **10 namespaces** that mirror the hosted MCP tool
facades (`loxtep_session`, `loxtep_connect`, `loxtep_workspace`, etc.). The
previous flat top-level namespaces (`projects`, `workflows`, `connectors`,
`improvements`, …) are removed from the public client surface.

| MCP facade | SDK namespace | Former top-level namespaces (removed) |
| --- | --- | --- |
| `loxtep_session` | `client.session` | — |
| `loxtep_connect` | `client.connect` | `connectors`, `templates` |
| `loxtep_workspace` | `client.workspace` | `projects`, `instances`, `versions` |
| `loxtep_build` | `client.build` | `workflows`, `triggers`, `data_products`, `targets` |
| `loxtep_define` | `client.define` | `schemas`, `quality`, `standards`, `data_contracts`, `domains` |
| `loxtep_meaning` | `client.meaning` | `thesaurus` |
| `loxtep_review` | `client.review` | `approvals`, `improvements` |
| `loxtep_query` | `client.query` | `catalog`, `discovery` |
| `loxtep_observe` | `client.observe` | `observe`, `queues` (partial) |
| `loxtep_context` | `client.context` | `procedures`, `activity`, `process_intelligence` |

CLI commands and internal tooling were updated to use the new facade paths
(e.g. `client.workspace.projects.get`, `client.review.improvements.list`,
`client.connect.connectors.get`).

### Added

- Facade modules: `session`, `connect`, `workspace`, `build`, `define`,
  `meaning`, `review`, `query`, `observe` (facade), `context`.

### Changed

- SDK docs and MCP mapping updated for the 10-tool MCP surface.

## [0.6.0] - 2026-07-14

### Added

- **`client.approvals`** — programmatic parity with the web inbox and
  Slack/email channels for pipeline HITL gates. `list(filters)`,
  `list_pending(organization_id?)`, `resolve(id, action, organization_id?)`,
  `approve(id, organization_id?)`, `reject(id, organization_id?)`. Backed by
  the agent-orchestration `approval-requests` REST API; resolving an approval
  via the SDK resolves the same shared record as the inbox, Slack, and email
  buttons. Mirrors the `loxtep_review` MCP tool
  (`list_pending_approvals` / `resolve_approval`).

## [0.5.0] - 2026-07-13

### Breaking changes — API surface redesign

The client surface was reorganized around the ingest → define → deliver journey
and made consistent. All renames are clean breaks (no deprecated aliases).

- **Casing** — every method is now `snake_case`. Renamed:
  `workflows.listWorkflows → list`, `workflows.getWorkflowGraph → get_graph`,
  `workflows.createWorkflow → create`,
  `discovery.getEvidence → get_evidence`,
  `discovery.getLineageImpact → get_lineage_impact`,
  `discovery.getGovernanceFlags → get_governance_flags`,
  `discovery.runDiscovery → run`,
  `connectors.getOauthUrl → get_oauth_url`,
  `projects.applyTemplate → apply_template`,
  `thesaurus.listTerms → list_terms`,
  `thesaurus.resolveCanonicalKey → resolve_canonical_key`,
  `data_products.getUsageMap → get_usage_map`.
- **`flows` merged into `workflows`** — `client.flows` is removed. Use
  `client.workflows` (`list`, `get`, `create`, `get_graph`, `deploy`). The
  low-level `get_writer` escape hatch remains on `workflows` but is `@internal`
  and undocumented; use `data_products.get_writer(name)`.
- **`connections` → `triggers`** — ingest source bindings. Types
  `Connection*` → `Trigger*`; `CONNECTION_TYPES`/`CONNECTION_STATUSES` →
  `TRIGGER_TYPES`/`TRIGGER_STATUSES`.
- **`delivery` → `targets`** — delivery sink bindings. Types
  `DeliveryInterface`/`DeliveryType`/`Delivery*Input` → `Target`/`TargetType`/
  `Target*Input`; the `deliveryType` discriminator → `targetType`.
- **`improvements`, `activity`, `process_intelligence`** marked `@internal`
  (still on the client, excluded from docs and the generated API reference).

### CLI

- `flows *` commands removed; use `workflows list | get | create | deploy`.
- `connections *` commands renamed to `triggers *`.

## [0.4.0] - 2026-07-13

### Breaking changes

- **`consumptions` namespace removed** — use `data_products.delivery` and `DeliveryInterface` instead.

### Added

- **`data_products.delivery` namespace** — `list`, `create`, `update`, and `delete` for delivery interfaces.
- **`data_products.readiness` / `data_products.promote`** — medallion tier promotion APIs.
- **`instances` client namespace** and **`loxtep instances` CLI** — list, get, create, and update runtime instances.
- **Data product promotion CLI** — `loxtep data-products readiness` and `loxtep data-products promote`.
- **Data contracts CLI** — `loxtep data-contracts create`.

### Changed

- Flow and data-product writers now delegate buffering/batching to the rstreams `load` stream via `createQueueWriter`.

---

## [0.3.0] - 2026-06-08

### Terminology Migration

The SDK now uses "delivery" terminology as the primary interface, replacing the
overloaded "consumption" vocabulary. This aligns the SDK with the platform UI,
documentation, and MCP tool names.

**Namespace rename:** `consumptions` → `delivery`

```ts
const interfaces = await client.dataProducts.delivery.list(dpId);
```

**Type:** `DeliveryInterface`

```ts
import type { DeliveryInterface } from '@loxtep/sdk';
```

**`deliveryType` field on `DeliveryInterface`:**

```ts
const webhook: DeliveryInterface = {
  id: 'di_...',
  deliveryType: 'webhook',
  endpointUrl: 'https://example.com/hook',
  method: 'POST',
  // ...
};
```

The old `consumptions` namespace and `Consumption` type have been removed.

### New features

- **`dataProducts.delivery` namespace** — Primary namespace for managing delivery
  interfaces with `list()`, `create()`, `update()`, and `delete()` methods.
- **`DeliveryInterface` type** — Includes a `deliveryType` discriminator field
  (`'webhook' | 'api_endpoint' | 'export' | 'database_sync' | 'bi_connect' | 'event_stream'`).

### Removed

- `dataProducts.consumptions` namespace — removed. Use `dataProducts.delivery`.
- `Consumption` type — removed. Use `DeliveryInterface`.

---

## [0.2.0] - Unreleased

### Breaking changes

- **`createDataProduct()` now requires a `kind` argument.** Every data product
  must declare whether it is a `'source'` (atomic, domain-owned) or `'consumer'`
  (composed projection) data product. Calls without `kind` will throw a
  validation error.

  **Migration:** Add `kind` to every `createDataProduct` call:

  ```ts
  // Before
  await client.dataProducts.createDataProduct({ name: 'Orders', domain: 'sales' });

  // After
  await client.dataProducts.createDataProduct({ name: 'Orders', domain: 'sales', kind: 'source' });
  ```

- The `DataProduct` interface now includes `kind: 'source' | 'consumer'` as a
  required field. TypeScript consumers that destructure or extend `DataProduct`
  may need to account for the new field.

### New features

- **`getUsageMap()`** — Returns the source→consumer data product usage graph for
  the caller's organization as `{ nodes: UsageMapNode[], edges: UsageMapEdge[] }`.
  Each node includes `id`, `kind`, `name`, and `fanout`; each edge includes
  `source`, `target`, and `projection_spec_id`.

  ```ts
  const { nodes, edges } = await client.dataProducts.getUsageMap();
  ```

- **Optional `kind` filter on `listDataProducts()`** — Pass `kind: 'source'` or
  `kind: 'consumer'` to scope the list to one side of the data mesh. Omit to
  retrieve all data products (existing behaviour).

  ```ts
  const sourceDPs = await client.dataProducts.listDataProducts({ kind: 'source' });
  ```

### Changed

- `GET /dataproducts/:id` responses now include the `kind` field. This is
  additive and non-breaking for existing consumers — the field is simply present
  on every `DataProduct` object returned by `getDataProduct()` and
  `listDataProducts()`.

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
- FlowWriter with transparent batching
- QueueReader with async iteration
- Stream helpers (`mapStream`, `filterStream`)
- CLI (`loxtep`) with login, config, data-products, flows, connections, queues
  commands
- Typed errors (`@loxtep/sdk/errors`)
- Generated API types from Zod schemas
