# Data plane CLI

Commands added in `@loxtep/sdk` 0.9.25. They run through the SDK workspace client
(`client.build.data_products.*`, `client.define.*`, `client.meaning.*`).
Organization, project, and instance come from `loxtep attach` and `~/.loxtep`.
`--instance <uuid>` overrides the attached instance for that command.

Source in this checkout is 0.9.25. The published npm package and the deployed
data-products service are separate. A queued rebuild is acceptance of a job,
not a finished table.

Stage targets used while checking these commands:

| Name | Id |
| --- | --- |
| EventLog | `fc5773cd-889c-57ba-ac0f-1d6ec96fc684` |
| EventDataLog | `b1b6b3ab-43d8-580a-a1ec-9e2113e19016` |
| Instance | `a9da8b2d-5ef0-44ba-80c9-9039f5b9a8f0` |
| Project | `ee84d9f6-97da-45d2-a07a-fb0d31ac9f4a` |

Production is outside this work. Do not reset MongoDB capture identities,
retained queues, checkpoints, or namespace exclusions.

## Iceberg rebuild

```bash
loxtep data-products iceberg rebuild <product-id> \
  --backfill-from <z/|z/…eid> \
  [--end-checkpoint <z/eid>] \
  [--dry-run] [--confirm] [--wait 30s] [--interval 5s] [--json]
```

Scope is required. `--backfill-from` is a queue eid: `z/` is the start of the
queue, and a longer `z/…` eid starts at that event. The CLI rejects a missing
value. It also rejects `start`, `all`, `now`, `checkpoint`, `start_of_queue`,
and the enable windows `1h`, `6h`, `1d`, `7d`, `30d`. Omitting
`--end-checkpoint` is evergreen and the receipt says `end_bound: evergreen`.

`--confirm` is required for a real rebuild. `--dry-run` does not require it.
The request still sends `confirm: true` because the platform requires that
literal. The receipt says `confirm_sent_for_api_gate: true` and
`destructive: false` for a dry run.

A dry run in the data-products service skips schema-stamp persistence, the
partition write, and the Iceberg config write. It still asks the instance
worker to plan. The response includes `pending_mutations` for the writes a real
rebuild would make. That read-only control plane is in source. It is live only
after the data-products service that contains it is deployed.

Exit 0 means the dry run was accepted, or a real rebuild was accepted with
`completed: false`. Exit 1 is validation, request failure, `already_running`, or
`endpoint_missing`.

`--wait` (on `rebuild` and on `status`) polls Iceberg health
(`client.build.data_products.iceberg.health`; MCP `loxtep_observe` →
`get_iceberg_health`) and reads the writer's LeoCron checkpoint from
`data_sync.queue_lag` (`status` `caught_up` | `lag` | `unknown`, `checkpoint_eid`,
`queue_head_eid`, `lag_events`, `reason`). Rebuild and backfill status and job
ids are labels. `--wait` never reads or compares them.

- Exit 0: the checkpoint reached the queue head seen on the first poll (or health
  says `caught_up`). The JSON has `completed: true`, `checkpoint_eid`, and
  `target_eid`.
- Exit 2: the checkpoint did not advance for the `--wait` duration. The JSON has
  `code: wait_timeout`, the last `checkpoint_eid`, `queue_head_eid`, and
  `lag_events`. The command does not resubmit and does not cancel.
- Exit 1 with `writer_lag_missing`: health has no usable `data_sync.queue_lag`
  (an older data-products service). Exit 1 with `writer_lag_unknown`: health
  reports the lag as `unknown`; the message carries its `reason`. Neither is
  treated as caught up.

`status --wait` does not take `--job-id`.

```bash
loxtep data-products iceberg rebuild b1b6b3ab-43d8-580a-a1ec-9e2113e19016 \
  --backfill-from z/2026/10/10/00/00/1 \
  --dry-run --json

loxtep data-products iceberg status b1b6b3ab-43d8-580a-a1ec-9e2113e19016 \
  --wait 30s --json

loxtep data-products iceberg cancel b1b6b3ab-43d8-580a-a1ec-9e2113e19016 --json
```

Cancel calls `client.build.data_products.iceberg.cancel(id)`. When the instance
does not support cancel yet, the error code stays `endpoint_missing`. That is
not a cancelled job.

## Enable, config, and inspection

```bash
loxtep data-products iceberg enable <product-id> \
  --config '<json>' | --file <path> \
  [--backfill-from now|1h|6h|1d|7d|30d|all]

loxtep data-products iceberg config <product-id>
loxtep data-products iceberg config <product-id> --put --file <path>
loxtep data-products iceberg health <product-id>
loxtep data-products iceberg files <product-id>
loxtep data-products iceberg snapshots <product-id>
loxtep data-products iceberg schema <product-id> --json
```

Enable history windows are only `now`, `1h`, `6h`, `1d`, `7d`, `30d`, and `all`.
Omitting the window sends no history. A `z/` event id is not accepted on enable.
The command does not invent a partition; `--config` or `--file` supplies
`iceberg_config`.

`config` without `--put` reads `client.build.data_products.iceberg.status(id)`
and prints its `iceberg_config`. `--put` writes through
`client.build.data_products.iceberg.put_config(id, config)`.

`schema` prints four blocks:

- `catalog` — the product schema, including fields such as `event_type`.
- `physical` — Iceberg metadata fields, partition, file and snapshot counts, plus the configured partition from status.
- `materialization` — assessment status, rebuild and backfill status, writer sync.
- `inspection` — `ok` when metadata was read (including `schema_mismatch`), `empty_ok`, `unknown` for `unknown` and `managed_s3_tables`, `unreadable`, or `not_applicable`.

`schema_mismatch` stays a materialization status. The catalog field is not removed.

## Event history and traces

```bash
loxtep data-products iceberg history <product-id> [--json]
loxtep data-products iceberg history <product-id> on
loxtep data-products iceberg history <product-id> off --confirm
loxtep data-products iceberg trace <product-id> --eid <z/eid> \
  [--max-hops 1-10] [--max-rows 1-200] [--json]
```

`history` with no mode prints the `history` block of the Iceberg health result
(`iceberg.health(id)`; MCP `loxtep_observe` → `get_iceberg_health`):
`status` (`not_enabled`, `waiting_for_first_write`, `ok`, `unknown`), `max_eid`
(compare it with `data_sync.queue_lag.checkpoint_eid`), `row_count`, and
`gap_after_eid` when history was turned off and on again.

`on` / `off` send only `metadata.storage_indexing_preferences.history_enabled`;
the platform merges that object per key, so the product's other storage settings
stay. Iceberg must be enabled (409 `iceberg_required` otherwise). `off` needs
`--confirm`: events while history is off are never recorded. Rows already
written stay queryable as `"<name>.history"`.

`trace` walks one event upstream over history tables (`iceberg.trace(id, eid)`;
MCP `loxtep_observe` → `trace_iceberg_event`).
The product must keep history (409 `history_not_enabled` otherwise). The result
has `steps` (one per hop: product, queue, events with their rows, `truncated`)
and `stops` with a reason such as `no_upstream` (the start of the pipeline) or
`source_history_not_enabled` (the upstream product does not keep history).

## Iceberg indexes

```bash
loxtep data-products iceberg indexes <product-id> [--json]
loxtep data-products iceberg indexes <product-id> --analytics on --bloom customer_id,order_id
loxtep data-products iceberg indexes <product-id> --bloom none
loxtep data-products iceberg indexes <product-id> \
  --embeddings-fields title,body [--embeddings-dimensions 256|512|1024] \
  [--embeddings-mode live|batch|hybrid]
loxtep data-products iceberg indexes <product-id> --embeddings-off
```

No flags prints the current settings. Each flag sends only its own setting:
`--analytics` turns manifest column statistics on or off; `--bloom` sets up to 20
scalar schema fields with bloom-filter sidecars (`none` clears); the embeddings
flags set or turn off row embeddings for semantic search. The platform validates
each change (unknown or non-scalar bloom columns, non-string or PII embedding
fields, Iceberg off, organization privacy). New settings apply to files written
after the config syncs; a rebuild applies them to existing data.

SDK: `client.build.data_products.iceberg.set_indexes(id, { analytics_indexes_enabled, bloom_filter_columns, row_embeddings })`.

SDK: `client.build.data_products.iceberg.set_history(id, enabled, { confirm })`
and `.trace(id, eid, { max_hops, max_rows })`.

## SQL receipt

```bash
loxtep data-products query <product-id> "SELECT event_type FROM t LIMIT 10" --receipt
loxtep data-products query <product-id> --file ./query.sql --json
```

`--json`, `--receipt`, and `--file <path>` are CLI flags. They are removed before the SQL is joined, so they are not part of the statement. Any other `--` token is left in the SQL. If the statement's last token starts with `--`, the CLI prints an error and does not send the query.

`data_products.query` still returns rows, and only when the native status is
`completed`. Any other status, including a missing status, throws
`WarehouseQueryError` and does not rewrite the status to completed. The error
includes `query_id` when the body has one.

`--receipt` and `--json` print `query_id`, `status`, columns, rows, `row_count`,
`execution_time_ms`, `error`, `error_code`, `tables_referenced`, `recovery`,
`iceberg_health_status`, and `completion_evidence` (`native` or `missing`).
Failed and unfinished queries exit 1. Warehouse execute is synchronous. There
is no separate poll step.

SDK:

```typescript
const receipt = await client.build.data_products.query_receipt(productId, sql);
const rows = await client.build.data_products.query(productId, sql);
```

Python `DataProductsApi.query` still returns rows only. The Python CLI delegates
unknown commands to the Node CLI.

## Read-only export

```bash
loxtep data-products export <product-id> \
  --start <eid> | --from-beginning \
  [--end <eid>] [--limit 100] [--max-pages 1] \
  [--instance <uuid>] [--json]
```

This pages the product's queue with
`client.build.data_products.export_events(id, { start, end, limit, max_pages })`.
For agents, MCP `loxtep_observe` → `read_queue_events` reads the same queue
forward from an `eid` (no end bound; page with `next_cursor`). It does not open a
reader, commit a checkpoint, or trigger a workflow. The result says
`read_only: true` and `checkpoint_committed: false`. The underlying queue read
has no limit or cursor of its own, so the client slices the page. `truncated` is true when the page is longer than
`--limit` or `--max-pages` stops the loop. `next_start` may repeat the last
included event id because trace start is inclusive. If the server sends `next`
or `next_start`, that cursor is preferred.

`--from-beginning` sends `start=0`. With neither `--start` nor
`--from-beginning`, the command exits 1 and does not fetch. Export and queue
reads require an instance id. A queue name missing from that instance's list is
`not_visible`. An empty list for that instance is `empty_on_selected_instance`.
Neither result is an empty checkpoint.

`data_products.replay()` remains the path that delivers events to a destination.
Iceberg rebuild is the history-delivery path. Export is not replay.

## Governance

```bash
loxtep data-contracts update <contract-id> --schema-version-id <uuid> --json
loxtep quality-rules list [--data-product-id <uuid>] [--rule-type <type>] [--severity <level>]
loxtep quality-rules get <id> [--data-product-id <uuid>]
loxtep quality-rules create --file <json>
loxtep quality-rules update <id> --file <json>
loxtep quality-rules delete <id>
loxtep define glossary <product-id>
loxtep define apply-glossary <product-id> [--mapping-revision N]
loxtep data-products primary-entity <product-id>
```

Contract update is `client.define.data_contracts.update(id, { schema_version_id })`.
MCP `loxtep_build` → `update_data_contract` does not accept `schema_version_id`;
use the CLI or SDK for that change. Quality rules use `client.define.quality_rules`
(MCP `loxtep_define` → `list_quality_rules`, `get_quality_rule`,
`create_quality_rule`, `update_quality_rule`, `delete_quality_rule`). The service
has no single-rule read, so `quality_rules.get` and CLI `get` scan the list and return
`not_in_list` when the id is absent. Create allows `uniqueness`. The list filter enum on the service
may omit it.

Glossary apply calls `client.meaning.semantic.apply_glossary_bindings` (MCP
`loxtep_meaning` → `apply_glossary_bindings`) with
`{ data_product_id, mapping_revision? }`. `define glossary` reads the product
lexicon. Primary entity is read from `schema.entities`. Changing it goes through
`define submit-shape`, then approve and apply. The command does not write a key.
A source trigger or delivery id is not treated as a unique lookup key.

## Release and deploy

1. Data-products dry-run and warehouse schema-mismatch behavior ship with the
   platform service. Until that service is deployed, a CLI dry run can still hit
   the previous handler.
2. Publish Node `@loxtep/sdk` 0.9.25 with tag `v0.9.25`. Python stays 0.7.2
   unless `data_products.py` changes. Do not use a bare `v*` tag for a Python-only
   release.
3. After npm publish, install the global CLI and run `hash -r`. Confirm
   `loxtep --version` and `loxtep data-products iceberg --help` (or `loxtep --help`)
   show 0.9.25 and the new commands. A pnpm global shim can keep pointing at an
   older copy after install.
4. Stage checks of EventLog and EventDataLog come after the package is installed
   and the data-products deploy is confirmed. Cancel may still return
   `endpoint_missing` until the instance supports cancel.
