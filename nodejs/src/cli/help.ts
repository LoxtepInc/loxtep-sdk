/**
 * Top-level CLI help — customer-facing command groups (no internal MCP facade names).
 */

export const CLI_HELP = `
Loxtep — the Enterprise Context Layer.
Turns organizational knowledge, expertise, and norms into machine-usable context for AI.

Usage: loxtep <command> [subcommand] [options]
       loxtep --version | loxtep -V

Get started
  start [--client claude|codex|opencode|cursor] [--no-launch]
                     Install Loxtep integration and launch your agent (Node 22.20+)

Authentication
  login              Log in (browser by default; --console for email/password/TOTP)
                     Saves to ./.loxtep/credentials.json by default (--global for ~/.loxtep)
  logout             Remove stored credentials (--local / --global to force scope)
  whoami             Print user, organization, and workspace scope (project + Instance pin)
  api-tokens create --name <name> --role <name|id> [--expires-at <iso>]
                     Issue an org API token (lxat_). The secret prints once and
                     is not saved. --role is a role at or below yours.
                     integration reads the product and stream config.
  api-tokens list | revoke <api_token_id>
  deploy-tokens create --name <name> [--project-id <uuid> ...] [--expires-at <iso>]
                     Issue a CI deploy token (lxdt_). Omit --project-id for any
                     project in the organization.
  deploy-tokens list | revoke <deploy_token_id>

Workspace
  init [--template <slug>] [--project-id <uuid>] [--create-repo | --from-repo <url>]
                     Scaffold workspace; requires login to register (or bind) a platform project
  link <project_id|name> [--path <dir>]
                     Bind a cloud project to a local directory (writes .loxtep/project.json;
                     upserts ~/.loxtep/workspaces.json). Alias: projects link. Not attach.
  attach [--instance <id>]
                     Bind workspace to the Instance you push, pull and deploy to (writes instance_id + api_url)
  status [--json]    Cwd-first project workspace status (local / cloud / deployed)
                     Distinct from observe status (runtime bots/queues)
  generate           Emit typed workspace artifact (.loxtep/generated/index.ts)
  setup [--template shopify-orders]
                     Provision sample resources for a bundled template (idempotent)
  projects list [--source local|remote|all] | get <id> | get --project-id <id> | link <id|name> [--path <dir>]
                     | changes [--json] | clone <id|name> [dir]
                     | pull --instance-id <uuid> [--commit-sha] [--branch] | push
                     List/get/link/clone org projects. changes = unpublished inventory
                     (alias of status --unpublished). clone = Cloud→Local (git when
                     GitHub-bound; workspace export when unbound). projects pull requires
                     --instance-id (or attached .loxtep/project.json); optional --branch
                     overrides instance metadata.repository_branch. push wraps GitHub sync
                     (bound only). Unbound Local→Cloud stays "loxtep push".
  instances list | get <id> | stream-config [<id>] | create … | update <id> … | redeploy-runtimes <id> | deployment-urls | register … | registration
                     Provision instances (list includes environment_key when set; never
                     invents prod). update --environment-key <slug> sets/clears the open
                     segregation key (empty clears; not a stage/prod/dev enum).
                     stream-config prints bus resource names for SDK attach
  bots register|list|get|update|deregister|reconcile --instance <id> …
                     BYOL: register a customer Lambda with LeoCron (dedicated instances)

Build & deploy
  connect discover [--json]
                     Discover local IDE tool servers and propose Loxtep connectors (dry-run)
  connect discover --apply [--include-stdio] [--json]
                     Create pending_auth connectors + human auth issues (deduped)
  team directory discover --csv <path> | --connector-id <uuid> [--json]
                     Propose invitees from CSV or a directory connector (dry-run;
                     never auto-invites — use SDK inviteFromDirectory with selection)
  connectors list [--type sdk]
                     List org connectors (reuse SDK connector before create)
  connectors test <connector_id>
  connectors list-entities <connector_id>
                     Connectivity probe (POST /connectors/{id}/test). Not samples.
  connectors capture-samples <connector_id> --entity-type <name> [--limit N]
                     Fetch bounded entity samples. Limit 1–25.
  ingest create [--name app-events] [--domain-id <id>] [--connector-id <id>]
                     [--transport-mode default|fast|volume] [--iceberg] [--dry-run] [--deploy]
                     Trigger + source DP local package (alias: ingest provision)
  transform create --from <dp> [--name cleaned-…] [--transport-mode default|fast|volume] [--dry-run]
                     Enrichment workflow stub (upstream DP → consumer DP)
  delivery suggest <dp-id> | suggestions <dp-id>
                     Ask for / read suggested consumption methods (sql, api_endpoint, webhook, export, bi_connect)
  delivery accept|dismiss <dp-id> --run-id <id> --method <method>
                     Accept (publishes the method; no grants) or dismiss one suggestion
  delivery create --from <dp> --connector-id <id> [--table schema.table] [--name …]
                     [--transport-mode default|fast|volume] [--dry-run]
                     Delivery workflow (DP → target connection); workflow_type: delivery
                     Modes: default is durable/recommended; fast may cost more; volume has delivery lag
  lint [--workflow <id>]
                     Validate local entity JSON (schemas, relationships, unique names)
  plan [--project-id <id>] [--workflow-id <id>] [--json]
                     Read-only Shape and contract publication plan. Stdout is JSON.
                     Exit 0 when every decision can publish, 2 on conflict, 3 on
                     invalid, 4 on forbidden. Does not save or reindex.
  push [--instance-id <id>] [--workflow-id <id>] [--dry-run] [--plan] [--strict]
       [--plan-digest <digest>] [--declarations-only] [--target <path>]
       [--remove-target <path>] [--rename <from:to>] [--skip-reindex] [--json]
                     Lint selected packages, then upload and reindex.
                     --dry-run lists files locally and does not call the service.
                     --plan prints the publication plan and does not save.
                     --strict sends the plan digest so a stale preview fails.
                     --plan-digest requires --strict. With several workflows, also
                     pass --workflow-id.
                     --declarations-only publishes each --target root Shape or
                     contract (schemas/<file>.json or contracts/<file>.json) and
                     does not upload a workflow, reindex, or deploy. Repeat
                     --target. With --declarations-only, --dry-run calls the
                     service and writes nothing. --remove-target and --rename are
                     refused before any request.
  bundle save [--file .loxtep/sdk-ingest-bundle.json] [--dry-run]
                     Persist a workflow entity bundle JSON to the project workspace
  test <module> --event <file>
                     Run a workflow module locally with live instance I/O (action trace;
                     requireApproval ops prompt; nonzero exit on failure/skip)
  deploy [--dry-run] Compile workflow modules and deploy to the attached Instance (lint preflight first)
  workflows list | get <id> | create …
                     List, inspect, or create workflows
  workflows deploy --project-id <id> [--instance-id <id>] [--expected-environment-key <key>] [--version-id <id>] [--force] [--json]
                     Deploy the whole project, not a single workflow. No workflow ID is accepted.
                     --expected-environment-key rejects an Instance environment_key mismatch.
  workflows preview-query-trigger --workflow-id <uuid> [--project-id] [--query] [--limit] [--primary-key]
                     [--mode snapshot|incremental|stream] [--start-at] [--max-window] [--overlap]
                     Dry-run SELECT sample for enrichment query_trigger
  workflows run-query-trigger --workflow-id <uuid> [--project-id] [--sink-data-product-id]
                     On-demand invoke of deployed query_trigger producer
  triggers list | get <id> | create … | test <id> | reset-backfill <connection_id>
                     Ingest trigger bindings (project entities; --project-id required).
                     reset-backfill clears one paused MongoDB backfill checkpoint
                     [--rebaseline-config-hash] [--instance-id]. CDC and lookup stay.
  data-products list | get <id> | create … | readiness <id> | promote <id> --target … | archive <id> [--force]
                     Data product CRUD, medallion promotion, and archive (soft delete)
  data-products iceberg rebuild <id> --backfill-from <z/|z/…eid>
                     [--end-checkpoint <z/eid>]
                     [--dry-run] [--confirm] [--wait 30s] [--interval 5s] [--json]
                     Dry run is read-only. A queued job is not completion.
                     Timeout keeps the job id and does not resubmit or cancel.
  data-products iceberg status <id> [--wait 30s] [--interval 5s] [--json]
  data-products iceberg cancel <id> [--json]
                     Cancel reports endpoint_missing when the instance route is absent.
  data-products iceberg enable <id> --config <json> | --file <path>
                     [--backfill-from now|1h|6h|1d|7d|30d|all]
                     Omitted history loads nothing. The file supplies iceberg_config.
  data-products iceberg config <id> [--put --file <json>]
  data-products iceberg health|files|snapshots|schema <id> [--json]
                     schema prints catalog, physical, materialization, and inspection.
  data-products iceberg history <id> [on|off] [--confirm] [--json]
                     No mode prints health.history. on/off sets the <name>.history
                     table; off needs --confirm (events while off are never recorded).
  data-products iceberg indexes <id> [--analytics on|off] [--bloom col1,col2|none]
                     [--embeddings-fields f1,f2 [--embeddings-dimensions 256|512|1024]
                     [--embeddings-mode live|batch|hybrid] | --embeddings-off] [--json]
                     No flags prints the current index settings. Sends only what changes.
  data-products iceberg trace <id> --eid <z/eid> [--max-hops 1-10] [--max-rows 1-200] [--json]
                     Walks one event upstream over history tables (steps + stops).
  data-products export <id> --start <eid> | --from-beginning [--end <eid>]
                     [--limit N] [--max-pages N] [--instance <uuid>] [--json]
                     Read-only trace export. It does not commit a checkpoint.
  data-products primary-entity <id> [--json]
                     Read schema.entities. It does not write a key.

Governance
  domains list | get <id>
  standards list | get <id>              Standards (policies)
  data-contracts list | get <id> | create … | update <id> --schema-version-id <uuid>
                     Create and update accept schema_ref or schema_version_id.
  quality-rules list|get <id>|create --file <json>|update <id> --file <json>|delete <id>
  quality-rules suggest <dp-id> | suggestions <dp-id>
                     Ask for / read suggested quality rules (async; nothing is created yet)
  quality-rules accept|dismiss <dp-id> --run-id <id> --key <suggestion_key> [--file overrides.json]
                     Accept (creates the rule, optional edits) or dismiss one suggestion
                     get scans the list. There is no GET-by-id route.
  define status <data_product_id>
                     Definition readiness / blockers (approve ≠ apply)
  define evidence <data_product_id>
  define list | get <semantic_proposal_id>
  define submit-shape <data_product_id> --definition <json>
  define submit-semantic <data_product_id> [--definition <json>]
  define approve|apply|withdraw <semantic_proposal_id>
  define skill | start-procedure <data_product_id>
  define batch --data-product-ids <id,id> [--action status|evidence]
  define glossary <data_product_id>
  define apply-glossary <data_product_id> [--mapping-revision N]

Review
  approval add --workflow <id> --after <entity-id> --name <name> --channel <channel> --timeout-hours <n>
                     Insert an approval node after a graph node and splice its children onto approved
  approvals list [--status …] [--page N] [--page-size N] [--organization-id <id>]
                     List HITL approval requests (default status: pending)
  approvals approve <id> | reject <id> [--response …] [--form-response <json>] [--organization-id <id>]
                     Resolve a pending approval (same decision as inbox / Slack)
  improvements list [--status …] [--workflow <name>]
  improvements apply <id> | reject <id>  Adopt or reject AI-eval workflow improvements
  cdlc transition <artifact_ref> --from <state> --to <state>
                     Lifecycle transition (draft|in_review|approved|deployed|retired)
  cdlc review-queue [--domain-id <id>] [--organization-id <id>]
                     Steward review queue (pending queue_review tasks)
  candidates list [--type …] [--status candidate|approved|rejected] [--mining-run-id <id>]
  candidates act <id> --action approve|reject
                     Context-mining candidates (approve → CDLC in_review; reject discards)

Meaning
  ontology link-class --source-uri <uri> --predicate-uri <uri> --target-uri <uri>
                     [--description <text>] [--organization-id <id>]
                     Assert rdfs:subClassOf from a tenant class URI to a visible
                     system-pack class. Does not copy the system class.
  packs list                             Available vocabulary packs (+ recommendation)
  packs activate <pack_id> [--organization-id <id>]
  packs status                           Current pack activation state
  proposals list [--disposition pending] [--proposal-type vocabulary_term]
  proposals accept <id> [--definition "…"] [--resolution-note "…"]
  proposals reject <id> [--resolution-note "…"]
  proposals infer-definitions <id> [<id>…]
                     Agent vocabulary proposal review (infer drafts, then accept/reject)

Analytics
  data-products query <id> "SQL" | --file <path> [--receipt | --json]
                     --receipt and --json keep query_id, status, errors, and timing.
                     Failed or unfinished queries exit nonzero.
  data-products tables <id>              List tables for analytics SQL

Observe
  observe status [--range minute_15|hour|hour_6|day|week]
                                         Platform / instance health snapshot.
                                         Omitted range is the last 15 minutes.
                                         Lagging bots include drain rates.
  observe save-bot <bot-id> --paused true|false --instance <uuid>
                                         Pause/unpause a bot by saving it (same call as
                                         Studio; instances:update). Not bots update.
  deployments list [--project-id …] [--instance-id …] [--workflow-id …] [--status …]
  deployments get <deployment_id> [--project-id …] [--include-versions]
                     Poll async deploy status (after loxtep deploy). Names the client project.
  queue info <data-product-id> | --queue <name>
  queue checkpoint <id> --bot <bot-id>   Reader checkpoint for a bot
  metrics rate-limits | log --id <id> --value <n>

Activity
  activity list [--source …] [--actor …] [--resource-type …] [--from …] [--to …]

Report
  report --file <path> | --file -       Submit a bug, improvement, or other product
                                         feedback as JSON. Prints the submission id.
                                         Does not print an issue URL.

Configuration
  config list | paths | set <key> <value>
  config export --from-connector <id> | --from-data-product <id> [--format sh|json|env]
  bus login                              Stream bus vs JWT explainer (placeholder)

Examples:
  pnpm exec loxtep login
  pnpm exec loxtep projects link <project_id>   # or: loxtep link <name>
  pnpm exec loxtep attach --instance <id>
  pnpm exec loxtep init && pnpm exec loxtep attach --instance <id>
  pnpm exec loxtep connectors list --type sdk
  pnpm exec loxtep connectors test <connector_id>
  pnpm exec loxtep connectors list-entities <connector_id>
  pnpm exec loxtep connectors capture-samples <connector_id> --entity-type products --limit 10
  pnpm exec loxtep ingest create --name app-events
  pnpm exec loxtep transform create --from app-events --name cleaned-events
  pnpm exec loxtep delivery create --from cleaned-events --connector-id <id>
  pnpm exec loxtep lint
  pnpm exec loxtep push
  pnpm exec loxtep deploy --dry-run
  pnpm exec loxtep init --template shopify-orders
  pnpm exec loxtep attach --instance <non-prod-id>
  pnpm exec loxtep setup && pnpm exec loxtep generate
  pnpm exec loxtep status
  pnpm exec loxtep projects list
  pnpm exec loxtep projects list --source local
  pnpm exec loxtep workflows list
  pnpm exec loxtep test orders-enricher --event ./events/order-created.json
  pnpm exec loxtep deploy
  pnpm exec loxtep data-products list
  pnpm exec loxtep data-products query <id> "SELECT * FROM t LIMIT 10" --receipt
  pnpm exec loxtep data-products iceberg rebuild <id> --backfill-from z/2026/10/10/00/00/1 --dry-run --json
  pnpm exec loxtep data-products export <id> --start z/2026/10/10/00/00/1 --limit 100 --json
  pnpm exec loxtep queue info <data-product-id>
  pnpm exec loxtep observe status
  pnpm exec loxtep config export --from-connector <connector-id> --format json

Docs: nodejs/docs/sdk-first-ingest.md · nodejs/docs/code-first-cli.md · nodejs/docs/getting-started.md · nodejs/docs/quick-reference.md · nodejs/docs/data-plane-cli.md · nodejs/docs/project-workspace-status.md

Update checks: newer npm versions are announced on stderr (cached daily under ./.loxtep).
Disable with LOXTEP_NO_UPDATE_NOTIFIER=1 (or NO_UPDATE_NOTIFIER / CI).
`.trimEnd();

export function printCliHelp(): void {
  console.log(CLI_HELP);
}
