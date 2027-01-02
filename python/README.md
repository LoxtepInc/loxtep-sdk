# Loxtep Python SDK

Python client for the Loxtep API, organized around the customer journey:
**Connect → Products ↔ Meaning → Use**. Reach for the job-aligned namespace that
owns the work:

- **Connect** — `client.connect.connectors`, `client.connect.templates`
- **Products** — `client.build.workflows`, `.triggers`, `.data_products`,
  `.targets`; top-level `client.get_writer` / `client.get_reader` for event I/O
- **Meaning** — `client.define.*`, `client.meaning.*`, `client.review.*`
- **Use** — `client.query.*`, `client.context.*`
- **Observe / Organization** — `client.observe`, `client.workspace.*`,
  `client.governance`, `client.entities`, `client.metrics`*

<sub>* `metrics` is a no-op reporter — matching the Node.js SDK, where it is
also a no-op stub.</sub>

The namespace names, casing, and method names match the Node.js SDK — see
**Parity with the Node.js SDK** at the bottom.

Save a workflow to a selected Instance with
`client.build.workflows.save_workflow_bundle(project_id, files, instance_id=instance_id)`.
Then refresh that workspace with
`client.workspace.projects.reindex(project_id, instance_id=instance_id)`.
Both methods are also available on the async client.

Preview a publication with `plan_publication(project_id, files=..., publication_mode="strict")`.
Resolve one workspace Shape with `resolve_publication_target(project_id, name=...)`.
A strict save passes `publication_mode="strict"` and `expected_plan_digest` from that plan.
Omit those arguments for a draft save. Publish named project-root files with
`publish_declarations(project_id, targets=[...], project_files=..., dry_run=True)`.
That call does not upload a workflow. The same methods exist on the async client.

> **Stream bus:** `loxtep.rstreams` is a native Leo data-plane client (Kinesis
> **write** + DynamoDB/S3 **read**). Enable it with `pip install loxtep[streams]`
> and pass `streams=` (or set `LEO_*` env), or use `from_workspace()` after Node
> `loxtep attach` (writes `streams` into `.loxtep/project.json`).
>
> **Not yet ported from the Node.js SDK:** skills / workflow authoring helpers.
> Codegen (`loxtep generate`) and workspace auto-config (`from_workspace`) are
> native Python. rstreams follow-ups: S3 byte-range fast-read, snapshot/archive
> queue transitions.

## Install

```bash
pip install -e .
# or from repo root: pip install -e sdks/python
```

## Login from code

Mint an **`sdk_python`** session (isolated from CLI, web, Node SDK, and MCP):

```python
from loxtep import LoxtepClient, login, browser_login

api_url = "https://api.loxtep.io"  # or apidev.loxtep.io

# Email / password (optional mfa_code=...). Defaults to client_channel="sdk_python".
tokens = login(api_url, "you@co.com", "secret")
# Or browser handoff → /auth/sdk?runtime=python:
# tokens = browser_login("https://app.loxtep.io")

client = LoxtepClient(
    api_url=api_url,
    auth={"type": "jwt", "token": tokens["access_token"]},
)
```

Refresh with `from loxtep import refresh` then
`refresh(api_url, tokens["refresh_token"])`. For CLI credentials on disk, keep
using Node `loxtep login` (that mints a **CLI** session) +
`LoxtepClient.from_workspace()`.

## Quick start

### Sync client (workspace auto-config)

After Node CLI `login` → `init` → `attach` (writes `.loxtep/project.json` +
credentials):

```python
from loxtep import LoxtepClient

client = LoxtepClient.from_workspace()
writer = client.get_writer("app-events")
writer.write({"user_id": "u_1", "action": "signup"})
writer.close()
client.close()
```

See **[Write to a data product](docs/sdk-first-ingest.md)** for the full flow.

### Sync client (explicit config)

```python
from loxtep import LoxtepClient

client = LoxtepClient(
    api_url="https://api.loxtep.com",
    auth={"type": "jwt", "token": "YOUR_JWT"},
    organization_id="org-id",
    project_id="project-id",
)

# --- Ingest: connect a source and write events ---
triggers = client.build.triggers.list()
# With stream config (streams= / LEO_* env + pip install loxtep[streams]) this
# writer produces to the Kinesis bus; otherwise it uses the HTTP data path.
writer = client.get_writer("my-data-product")  # resolves name→id
writer.write({"id": "e1", "name": "Alice"})
writer.close()

# Workflows (the ingestion → transformation → export DAG)
workflows = client.build.workflows.list(project_id="project-id")
graph = client.build.workflows.get_graph("workflow-id", "project-id")
# Enrichment query_trigger (D14): preview_query_trigger / run_query_trigger

# --- Define: data products, schema, quality, discovery ---
asset = client.build.data_products.get("data-product-id")
items, pagination = client.build.data_products.list(page=1, page_size=20)
results = client.query.query("data-product-id", "SELECT * FROM t LIMIT 10")
client.define.quality.list()
client.query.catalog.search("query")
# Discovery (access-filtered when user context present)
client.query.discovery.search("events", include_evidence=True)
client.define.schemas.get("data-product-id")
# Suggested quality rules: ask, review, then accept (optionally edited) or dismiss
client.define.quality_rules.suggestions.request("data-product-id")
review = client.define.quality_rules.suggestions.get("data-product-id")
# client.define.quality_rules.suggestions.decide("data-product-id", {"run_id": review["run_id"],
#     "suggestion_key": "email_completeness", "action": "accept", "overrides": {"threshold": 99}})

# --- Deliver: consume events and route data out ---
for event in client.build.data_products.stream("data-product-id"):
    print(event)

# Targets — how a data product delivers data to external systems
client.build.targets.list("data-product-id")
client.build.targets.create(
    "data-product-id",
    target_type="webhook",
    endpoint_url="https://example.com/hook",
    method="POST",
)

client.close()
```

### Async client

```python
import asyncio
from loxtep import AsyncLoxtepClient

async def main():
    async with AsyncLoxtepClient(
        api_url="https://api.loxtep.com",
        auth={"type": "jwt", "token": "YOUR_JWT"},
    ) as client:
        asset = await client.build.data_products.get("data-product-id")
        workflows = await client.build.workflows.list(project_id="project-id")
        async for event in client.build.data_products.stream("data-product-id"):
            print(event)

asyncio.run(main())
```

## API surface

Grouped by customer area; kind labels: **Resource** (full CRUD), **Reference**
(read-only), **Runtime** (live stream I/O).

### Connect and Products

| Surface | Kind | Methods |
| --- | --- | --- |
| **build.triggers** | Resource | `get`, `list`, `create`, `update`, `delete`, `test`, `reset_backfill` |
| **connect.connectors** | Resource | `list`, `get`, `create`, `update`, `delete`, `test`, `get_oauth_url` |
| **build.workflows** | Resource | `list`, `get`, `create`, `get_graph`, `deploy` |
| **get_writer** | Runtime | top-level write path for events (resolves name→id) |

### Products and Meaning

| Surface | Kind | Methods |
| --- | --- | --- |
| **build.data_products** | Resource + Runtime | `get`, `get_lexicon`, `list`, `create`, `readiness`, `promote`, `get_usage_map`, `invalidate_cache`, `search`, `query`, `list_tables`, `get_queue_info`, `get_reader_checkpoint`, `stream`, `replay` |
| **build.data_products.consumption_suggestions** | Async review | `request`, `get`, `decide` (suggested access methods; accept publishes the method) |
| **build.data_products.iceberg** | Control + Runtime | `rebuild`, `health`, `status`, `cancel`, `enable`, `put_config`, `files`, `snapshots`, `set_history`, `set_indexes`, `trace` |
| **define.schemas** | Reference | `get`, `list`, `tag_pii_fields` |
| **define.quality** | Resource | `list`, `get`, `create` |
| **define.quality_rules** | Resource | `list`, `get`, `create`, `update`, `delete` |
| **define.quality_rules.suggestions** | Async review | `request`, `get`, `decide` (suggested rules; accept creates the rule, optional `overrides`) |
| **query.catalog** | Reference | `search` |
| **query.discovery** | Reference | `search`, `get_evidence`, `get_lineage_impact`, `get_governance_flags`, `run` |
| **meaning.thesaurus** | Resource | `list_terms`, `get_term`, `create_term`, `update_term`, `delete_term`, `sync_vocabulary`, `create_enterprise_override`, `resolve_canonical_key`, `resolve_canonical_key_matches`, `append_synonym` |
| **define.shapes** | Resource | `create`, `list`, `get`, `apply`, `align`, `discard` (domain canonical schemas) |
| **meaning.proposals** | Resource | `list`, `accept`, `reject`, `accept_batch`, `reject_batch` |
| **meaning.bundles** | Resource | `import_` (Node: `.import`) |
| **define.domains** | Reference | `list`, `get` |
| **define.standards** | Reference | `list`, `get` |
| **define.data_contracts** | Resource | `list`, `get`, `create`, `update`, `delete` |

### Use

| Surface | Kind | Methods |
| --- | --- | --- |
| **build.targets** | Resource | `list`, `get`, `create`, `update`, `delete` |

### Advanced / platform

| Surface | Kind | Methods |
| --- | --- | --- |
| **workspace.projects** | Resource | `list`, `get`, `create`, `update`, `delete`, `apply_template`, `repository` |
| **connect.templates** | Reference | `list`, `get` |
| **workspace.instances** | Reference | `list`, `get`, `get_stream_config` |
| **context.procedures** | Reference | `list` |
| **observe** | — | `status`, `get_queue_metadata`, `get_reader_checkpoint`, `open_reader`, `open_writer` |
| **metrics** | — | `log`, `get_reporter` — no-ops (matches Node.js) |
| **context.process_intelligence** | — (experimental) | `get_entity_context`, `decision_traces_list` |

### `client.build.workflows`

| Method | Description |
| --- | --- |
| `list(project_id, *, page, page_size, status, search)` | List workflows for a project |
| `get(id)` | Get a workflow (with nodes) |
| `create(name, project_id, *, template_id, description, configuration)` | Create a workflow |
| `get_graph(workflow_id, project_id)` | Get the workflow graph definition |
| `deploy(project_id, instance_id, *, version_id, force_redeploy)` | Deploy a project to an instance |

### `client.build.triggers`

Ingest-side source bindings (external systems that feed a workflow).

| Method | Description |
| --- | --- |
| `list(*, page, page_size, search, type, status)` | List triggers |
| `get(id)` | Get a trigger by ID |
| `create(name, type, key, *, data, configuration, metadata)` | Create a trigger |
| `update(id, *, name, data, configuration, metadata)` | Update a trigger |
| `delete(id)` | Delete a trigger |
| `test(id)` | Test trigger connectivity |
| `reset_backfill(connection_id, *, project_id, rebaseline_config_hash, instance_id)` | Clear one paused MongoDB backfill checkpoint |

### `client.build.targets`

Delivery sink bindings — how a data product delivers data to external systems
(webhooks, API endpoints, exports, database syncs, BI connections, event streams).

| Method | Description |
| --- | --- |
| `list(data_product_id, *, page, page_size, status, is_active)` | List targets for a data product |
| `get(data_product_id, target_id)` | Get a single target |
| `create(data_product_id, target_type="webhook", **kwargs)` | Create a target |
| `update(data_product_id, target_id, **kwargs)` | Update a target |
| `delete(data_product_id, target_id)` | Delete a target |

**`Target` model fields:** `consumption_id`, `data_product_id`,
`organization_id`, `target_type`, `delivery_method`, `status`, `is_active`,
`endpoint_url`, `method`, `name`, `description`, `headers`, `filters`,
`configuration`, `metadata`, `created_at`, `updated_at`.

**`target_type` values:** `webhook`, `api_endpoint`, `export`, `database_sync`,
`bi_connect`, `event_stream`.

### `client.connect.connectors`

| Method | Description |
| --- | --- |
| `list(*, organization_id, connector_type, page, page_size, sort_by, sort_order)` | List connectors |
| `get(connector_id)` | Get a single connector |
| `create(connector_type, *, metadata)` | Create a connector |
| `update(connector_id, *, connector_type, metadata)` | Update a connector |
| `delete(connector_id)` | Delete a connector |
| `test(connector_id)` | Test connector connectivity |
| `get_oauth_url(connector_id, *, callback_url, toolkit)` | Get the OAuth authorization URL |

### `client.workspace.projects`

| Method | Description |
| --- | --- |
| `list(*, status, search, page, page_size)` | List projects |
| `get(project_id)` | Get a project by ID |
| `create(name, *, description, status, metadata, configuration, template_slug, domain_id, ...)` | Create a project |
| `update(project_id, *, name, description, status, metadata, configuration, ...)` | Update a project |
| `delete(project_id)` | Delete a project |
| `apply_template(project_id, *, template_type, template_slug, preview, placeholder_overrides)` | Apply a template |

### `client.connect.templates`

| Method | Description |
| --- | --- |
| `list(*, category, search, page, page_size)` | List available templates |
| `get(template_id)` | Get a template by ID |

### `client.build.data_products`

| Method | Description |
| --- | --- |
| `get(id, *, include_schema, include_quality)` | Get a data product by ID |
| `get_lexicon(id)` | Glossary terms + field→glossary map for a data product |
| `list(*, page, page_size, domain_id, status, kind, sort_by, sort_order)` | List data products |
| `create(*, name, kind, description, domain, **kwargs)` | Create a data product (`kind` required: `'source'` or `'consumer'`) |
| `readiness(data_product_id)` | Promotion readiness (prerequisites, progress, promotable) |
| `promote(data_product_id, target_tier)` | Execute medallion tier promotion (`'silver'` / `'gold'`) |
| `get_usage_map()` | Fetch the Data Product Usage Map (source→consumer relationships) |
| `invalidate_cache(id_or_name=None)` | Clear the name→id resolution cache |
| `get_writer(id_or_name)` | Writer bound to the data product (resolves name→id) |
| `get_reader(id_or_name, *, start, batch_size)` | Iterator of events (resolves name→id) |
| `search(query, *, type, limit, offset)` | Search data products |
| `query(id, sql)` | Run SQL against a data product |
| `list_tables(id)` | List tables in a data product |
| `get_queue_info(id)` | Get queue info for a data product |
| `get_reader_checkpoint(id, bot_id)` | Saved read position for a bot on the product's queue. `checkpoint` is `None` when nothing is saved |
| `stream(id, *, start, batch_size)` | Stream events (sync generator) |
| `replay(id, *, start, batch_size)` | Replay events (sync generator) |

`client.build.data_products.iceberg` (same methods on the async client):

| Method | Description |
| --- | --- |
| `health(id)` | Catalog health; `history` holds the event history table status |
| `status(id)` / `files(id)` / `snapshots(id)` | Iceberg config, data files, snapshots |
| `enable(id, body)` / `put_config(id, body)` | Enable Iceberg / update its config |
| `rebuild(id, {"confirm": True, "backfill_from": "z/…"})` / `cancel(id)` | Permanent delete + recreate + backfill / cancel |
| `set_history(id, enabled, *, confirm=False)` | Turn the `<name>.history` table on or off (off needs `confirm=True`; Iceberg must be on) |
| `set_indexes(id, *, analytics_indexes_enabled=None, bloom_filter_columns=None, row_embeddings=...)` | Column stats, bloom columns (max 20, `[]` clears), row embeddings (`None` turns off); pass only what changes |
| `trace(id, eid, *, max_hops=None, max_rows=None)` | Walk one event upstream over history tables (`steps`, `stops`) |

> **Writer/reader transport:** when the client is configured with stream-bus
> config (`streams=` or `LEO_*` env) and `boto3` is installed
> (`pip install loxtep[streams]`), `data_products.get_writer` returns a **native
> Kinesis producer** and `get_reader` a **native DynamoDB/S3 consumer** — the
> performant path, matching the Node.js SDK — on both the sync and async
> clients. Without stream config both fall back to the HTTP data path. Pass
> `auto_checkpoint=True` (or call `reader.checkpoint()`) to persist read
> position to LeoCron. See the `loxtep.rstreams` module.

### `client.meaning.thesaurus`

Canonical correlation keys + aliases (`client.meaning.thesaurus`).

| Method | Description |
| --- | --- |
| `list_terms(org_id=None)` | List thesaurus terms for the organization |
| `get_term(term_id, org_id=None)` | Get a term by id |
| `create_term(input)` | Create a term (`canonical_key`, optional aliases/scheme/…) |
| `update_term(term_id, input)` | Update a term |
| `delete_term(term_id, org_id=None)` | Delete a term; returns `{ term, warnings? }` |
| `sync_vocabulary(input)` | Sync domain vocabulary (`domain`, `terms`, `mode`, `dry_run?`) |
| `create_enterprise_override(input)` | Create an enterprise override term |
| `resolve_canonical_key(key_or_alias, org_id=None)` | One canonical key from `GET .../thesaurus?resolve=`, or `None` when nothing matches. Several matches raise `AmbiguousCanonicalKeyError` (`AMBIGUOUS_CANONICAL_KEY`) with `details.match_count` and `details.candidates`. |
| `resolve_canonical_key_matches(key_or_alias, org_id=None)` | `{ ambiguous, match_count, canonical_key, candidates }`. `canonical_key` is set only when `match_count` is 1. A body that omits `terms`, contradicts `ambiguous`, or omits `canonical_key` or `term_id` raises `LoxtepError` (`THESAURUS_RESOLVE_RESPONSE_INVALID`). |
| `append_synonym(canonical_key, alias_path, *, system, precedence, org_id)` | Append a synonym/alias to a canonical key |

### `client.define.shapes`

Org / domain canonical schemas (distinct from `client.define.schemas` data-product versions).

| Method | Description |
| --- | --- |
| `create(input)` | Create a domain shape (`name`, `format`, …) |
| `list(*, domain_id, format, search)` | List shapes |
| `get(schema_id)` | Get shape + versions |
| `apply(input)` | Apply shape to a data product |
| `align(input)` | Set `aligned_to_concept_uri` via patch |
| `discard(input)` | Drop one draft from review (`schema_id`, `schema_version_id`, `expected_updated_at` from that version's `updated_at`). Other drafts and the published version stay. |

### `client.meaning.proposals` / `client.meaning.bundles`

| Method | Description |
| --- | --- |
| `proposals.list(...)` | List semantic proposals |
| `proposals.infer_definitions(ids)` | Draft missing vocabulary_term definitions |
| `proposals.accept` / `reject` | Resolve one proposal (`accept(..., definition=...)` for glossary text) |
| `proposals.accept_batch` / `reject_batch` | Fan-out resolve |
| `bundles.import_(input)` | Stage/import a semantic bundle (`activation=stage` default); surfaces plan / package / `skipped_count` |
| `bundles.export_(query?)` | Export a semantic bundle |
| `packages.save` / `.plan` / `.approve` / `.deploy` / `.verify` / `.status` / `.import_external` | Semantic package lifecycle |

### `client.workspace.instances`

| Method | Description |
| --- | --- |
| `list()` | List runtime instances for the organization |
| `get(instance_id)` | Get a single instance by ID |
| `get_stream_config(instance_id)` | Bus resource names (`LeoCron`, `LeoS3`, …) for an instance. MCP equivalent: `loxtep_observe` → `get_stream_config`. |

Python has no `loxtep instances stream-config` verb — use this method, or the Node CLI (`npx loxtep instances stream-config`).

### `client.context.procedures`

| Method | Description |
| --- | --- |
| `list(organization_id, *, page, page_size)` | List procedures for an organization |

### `client.observe`

| Method | Description |
| --- | --- |
| `status()` | Bot/queue observability summary (MCP: `loxtep_observe` → `list_observe_bots`) |

### `client.metrics`

`metrics.log` / `metrics.get_reporter` are no-ops — matching the Node.js SDK,
where the metrics surface is also a no-op stub (it POSTs nowhere).

### `client.context.process_intelligence` (experimental)

Returns unified context from connected systems for a given entity. Experimental
and excluded from the core surface (parity with the Node.js SDK).

```python
context = client.context.process_intelligence.get_entity_context("org-id", "order", "4821")
```

## Type hints

Types are hand-written; all public methods and responses use type hints. Run
`mypy src/loxtep` for static checking.

## CLI

After `pip install loxtep` you get a `loxtep` command:

- **Native (Python):** `query`, `stream`, `replay`, `generate`, `workflows list|deploy`,
  `observe status`, `projects`, `templates`, `config export`
- **Delegated to Node** (`npx loxtep …`): `login`, `init`, `attach`, `ingest`,
  `deploy`, and any other lifecycle command — requires Node.js/npx

Config: `.loxtep/project.json` (after attach) + project-local or `~/.loxtep/credentials.json`,
or env `LOXTEP_*`. Prefer **`LoxtepClient.from_workspace()`** in app code.

See [docs/CLI.md](docs/CLI.md) and [docs/sdk-first-ingest.md](docs/sdk-first-ingest.md).

## Parity with the Node.js SDK

The **client surface matches**: same namespace names, same `snake_case` method
names, same ingest → define → deliver grouping. `flows` merged into `workflows`,
`connections`→`triggers`, `delivery`→`targets`, `data_products` writer/reader +
`get_lexicon`/`readiness`/`promote`/`invalidate_cache`, `schemas.list`/
`tag_pii_fields`, `quality.create`, `projects.repository`,
`instances.get_stream_config`, and meaning/define Phase 2 (`thesaurus` CRUD,
`define.shapes`, `meaning.proposals`, `meaning.bundles.import_`) are present.
Python uses `bundles.import_` because `import` is a keyword (Node:
`bundles.import`). `improvements`/`activity`/`process_intelligence` exist and
are internal/experimental (excluded from the documented surface), matching Node.

`LoxtepClient.from_workspace()` / `AsyncLoxtepClient.from_workspace()` match Node's
`fromWorkspace()`: env > explicit kwargs > `.loxtep/project.json` + credentials,
including `region` and `streams` from attach.

Remaining, intentional differences:

| Area | Node.js | Python |
| --- | --- | --- |
| `get_writer` / `get_reader` transport (sync + async) | rstreams stream bus | **native Kinesis producer + DynamoDB/S3 consumer** (`loxtep.rstreams`) when configured; HTTP fallback |
| LeoCron checkpoint persistence | yes | yes (`auto_checkpoint=` / `reader.checkpoint()`) |
| large-payload S3 write-offload (>600 KB) | auto | auto (uploads gzipped NDJSON + emits S3-pointer record) |
| S3 byte-range fast-read; snapshot/archive queues | yes | follow-ups (whole-object read is correct; live/modern queues supported) |
| `metrics` | no-op stub | no-op stub (identical) |
| Workspace lifecycle CLI | full in `@loxtep/sdk` | Python CLI delegates to Node; library owns I/O |
| Author-side modules (`skills`, `authoring`) | present | not ported (codegen/`generate` is native Python) |

`domains`, `standards`, and `data_contracts` are real HTTP-backed namespaces.
The `loxtep.rstreams` module is a native Leo data-plane client — sync **and**
async write + read, LeoCron checkpointing, and >600 KB S3 write-offload — with no
dependency on any external Leo SDK. Remaining follow-ups are perf/edge only:
S3 byte-range fast-read, and snapshot/archive queue transitions.

The low-level writer escape hatch (`workflows.get_writer`, formerly
`flows.get_writer`) exists in both and is intentionally undocumented for
customers.
