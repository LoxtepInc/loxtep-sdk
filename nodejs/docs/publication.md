# Publication plan and strict save

`loxtep plan` asks the project what would happen to each local Shape and contract.
It does not save, apply a pin, or reindex. `loxtep push --plan` is the same command.
`loxtep push --dry-run` stays a local file list and does not call the service.

## Commands

| Command | Writes | Instance |
| --- | --- | --- |
| `loxtep plan [--project-id] [--workflow-id] [--json]` | No | Not required |
| `loxtep push --plan` | No | Not required |
| `loxtep push --dry-run` | No | Required, same as push |
| `loxtep push --strict [--plan-digest <digest>] [--workflow-id]` | Only when the plan can publish | Required |

Stdout for `loxtep plan` is always JSON. `--json` selects that same document.
Human notes go to stderr.

Exit codes: 0 when every decision is `create`, `no_op`, `revise_same_version`, or `new_version`.
2 on `conflict` (also HTTP 409 `publication_version_conflict`, `publication_target_ambiguous`, `publication_precondition_failed`).
3 on `invalid` (also HTTP 400 `publication_request_invalid`, `publication_invalid_raw_json`, `publication_database_required`, and local JSON that does not parse).
4 on `forbidden` (also HTTP 403 `publication_forbidden`, and HTTP 404 `publication_target_unavailable`).
1 is usage, transport, or an unexpected status. When several decisions are blocking, conflict wins, then forbidden, then invalid.

## Digest

`loxtep plan --workflow-id <id>` uses bundle-relative keys (`schemas/orders.json`, `contracts/orders.json`) plus project-root `schemas/` and `contracts/` files. That `plan_digest` is the value `loxtep push --strict` sends.

`loxtep plan` with several workflows prefixes keys as `workflows/<id>/...`. That digest is a preview. Pass `--workflow-id` before using it with `--plan-digest`.

`--plan-digest` is valid only with `--strict`. When the fresh plan can publish and the caller digest differs, the save sends the caller digest and omits content hashes so the service reports a stale plan. A blocking fresh plan does not save.

A strict save with no Shape or contract files omits the digest, so a connection-only bundle still applies. When every declaration is `no_op`, the save is still posted and the CLI does not reindex.

## SDK

Node and Python:

- `resolve_publication_target(project_id, { schema_id | name, domain_id, data_product_id })`
- `plan_publication(project_id, { files, project_files, publication_mode })`
- `save_workflow_bundle(..., { publication_mode: "strict", expected_plan_digest, expected_content_hashes })`

Paths: `POST /workflows/projects/{project_id}/publication-resolution`, `POST .../publication-plan`, and `POST .../workflow-bundle`. Resolve and plan require `workflows:read`. Strict save requires `workflows:update`.

Decisions: `create`, `no_op`, `revise_same_version`, `new_version`, `conflict`, `invalid`, `forbidden`.

The next release after `@loxtep/sdk` 0.15.17 carries this. This change does not bump the package version.
