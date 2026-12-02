# Shared discovery framework (Connect + Team)

**Status:** design lock (2026-11-19)  
**Repos:** one pipeline; multiple adapters  
**Consumers:** MCP Connect discovery [#4801](https://github.com/LoxtepInc/loxtep/issues/4801); directory → invite [#4803](https://github.com/LoxtepInc/loxtep/issues/4803) / P0 [#4804](https://github.com/LoxtepInc/loxtep/issues/4804)  
**Plans:** [sdk-mcp-discovery-connect.md](./sdk-mcp-discovery-connect.md), [directory-invite-discovery.md](./directory-invite-discovery.md)

## Verdict

**Do not build two discovery frameworks.** Build **one** discover → propose → gate → apply pipeline with **adapters**. MCP and directory are source/apply variants of the same product grammar.

## Pipeline (shared)

```text
discover(source) → candidates[]     // fingerprint, origin, no secrets
propose(candidates) → proposals[]   // disposition, reason, display_name
gate(proposals) → selected[]        // policy: auto | human_pick | none
apply(selected) → results           // side effect + optional auth bubble
```

| Stage | Shared contract | MCP adapter (#4801) | Directory adapter (#4803) |
| --- | --- | --- | --- |
| **discover** | `fingerprint`, `origin`, `source_kind`, auth probe if needed | Local IDE MCP configs | Connected directory connector **or** CSV; else propose Connect create |
| **propose** | `disposition`, `reason`, `display_name`, annotations | create_connector / map_existing / action_only / skip | invite_new / invite_membership / skip_* |
| **gate** | Explicit policy per adapter | CLI `--apply` for **first-party maps only** (see 4801 constraints) | **Always human picker**; default selection empty |
| **apply** | Idempotent; dedupe by fingerprint; never silent secrets | Create `pending_auth` connectors | Bulk-invite **selected only** |
| **auth bubble** | Same Connection Expert issue shape | `Authenticate {name}` for connector | Same when directory **source** needs Connect OAuth — **not** a second invite OAuth |

## Shared types (SDK / platform contract)

Namespace home: `client.discovery` (core) + thin adapter namespaces.

```ts
/** Shared — lives once; adapters specialize payloads. */
type DiscoverySourceKind = 'mcp_local' | 'directory_connector' | 'directory_csv' | string;

interface DiscoveryCandidate {
  fingerprint: string;       // stable, no secrets
  origin: string;            // where found
  source_kind: DiscoverySourceKind;
  display_hint?: string;
  auth_state?: 'authed' | 'needs_auth' | 'unknown' | 'unreachable';
  payload: Record<string, unknown>; // adapter-specific, still no secrets
}

interface DiscoveryProposal<D extends string = string> {
  candidate: DiscoveryCandidate;
  disposition: D;
  display_name: string;
  reason: string;
  annotations?: Record<string, unknown>; // e.g. ingest_fit, suggested, already_member
}

type DiscoveryGate =
  | { mode: 'none' }                           // dry-run
  | { mode: 'auto'; when: string }              // MCP: high_confidence first-party only
  | { mode: 'human_pick'; selected: string[] }; // fingerprints / emails — directory

interface DiscoveryApplyResult {
  applied: Array<{ fingerprint: string; id?: string; issue_id?: string; reused?: boolean }>;
  skipped: DiscoveryProposal[];
  proposals: DiscoveryProposal[];
}
```

**Auth issue (one shape for all Connect credential gaps):**

- Title: `Authenticate {display_name}`
- `dedupe_key`: `connector-auth:{organization_id}:{connector_id}`
- Context: `connector_id`, `oauth_url` | credential fields, `discovery_fingerprint`, `source_kind`
- Implemented once (SDK `context.issues.create` + Connection Expert); both adapters call it when creating/needing a connector secret

**Connector metadata stamp (when apply creates/reuses a connector):**

```ts
metadata.discovery = {
  source: string;
  fingerprint: string;
  source_kind: DiscoverySourceKind;
  proposed_at: string; // ISO
  // adapter extras allowed (mcp_name, transport, …) — keep secrets out
}
```

## Module layout (avoid forks)

**loxtep-sdk (Node) — evolve #4801 toward this, don’t parallel it**

```text
nodejs/src/connect/discovery/          # NEW shared core
  types.ts                             # DiscoveryCandidate, Proposal, Gate, ApplyResult
  fingerprint.ts                       # shared hash helper
  auth-issue.ts                        # buildAuthIssue*, authDedupeKey (move from mcp apply)
  metadata.ts                          # buildDiscoveryMetadata stamp

nodejs/src/connect/mcp-discovery/      # EXISTING — keep; import shared core
  discover.ts / propose.ts / apply.ts  # MCP-only classify + first-party apply rules

nodejs/src/team/directory-discovery/   # NEW under #4803 P1 (or connect/directory-discovery/)
  discover.ts / propose.ts / apply.ts  # roster fetch + invite gate + bulk-invite
```

Public surface:

- `client.discovery` — shared types + auth helpers (optional thin re-exports)
- `client.connect.discovery` — MCP (`discoverLocalMcps`, `proposeConnectors`, `discoverAndPropose`) — **already shipping shape; keep stable**
- `client.team.directory` — directory (`discoverDirectoryPeople`, `proposeInvitees`, `inviteFromDirectory`) — P1; **must** reuse `discovery/*` core, not copy MCP types

**loxtep platform (#4804 P0 Studio)**

- Reuse Connect `pending_auth` + Connection Expert for directory **source** auth (same as MCP).
- Team UI picker is the **gate** stage for directory — same proposal list semantics (disposition, reason, annotations).
- Do **not** invent a second “import OAuth” or a second proposal store.
- CSV is a `source_kind: directory_csv` discover path with no connector.

## Hard rules (both adapters)

1. **One pipeline vocabulary** — discover / propose / gate / apply / auth bubble.
2. **Fingerprints never include secrets.**
3. **Local/IDE “authed” ≠ Loxtep-ready** — always org-scoped Connect auth for cloud use.
4. **Connect ≠ consequential side effect** — MCP never auto-ingest; directory never auto-invite-all; roster fetch never starts Products ingest.
5. **Directory source connectors may dual-use** (invite roster + later ingest) — verbs stay separate; same connector id.
6. **#4801 apply constraints stay** — auto-create first-party maps only; no generic MCP → `rest-api`; no vault token copy.
7. **#4803 gate is stricter** — apply invites only with `human_pick` selection set.

## What “complement” means in practice

| If… | Then… |
| --- | --- |
| MCP discovery finds Google/Workspace-like tools | Prefer **first-party connector** create (#4801), which can later feed directory roster (#4803) |
| Admin wants invites before any MCP | Directory adapter creates/reuses Connect directory connector via **same** auth bubble |
| Both run in onboarding | One “Discovery” first-mile: tools (MCP) + people (directory) as two tabs/steps on the **same** pipeline UX |

## Anti-patterns (reject in review)

- Parallel `InviteDiscovery*` types that duplicate `DiscoveryCandidate` / fingerprint / auth dedupe
- Separate “invite OAuth” flow bypassing Connect
- Directory SDK that reimplements MCP `apply` auth-issue builders
- Platform endpoint that returns a one-off shape incompatible with proposal lists

## Migration for in-flight #4801

1. Keep current `client.connect.discovery` API stable for callers.
2. Extract shared `connect/discovery/{types,fingerprint,auth-issue,metadata}` from mcp-discovery apply helpers.
3. Re-export MCP types as specializations (or map into shared `DiscoveryProposal`).
4. Directory work **imports** that core — does not start a second tree.

## Issue linkage

- Framework lock lives here; comment on #4801 + #4803 + #4804.
- #4804 P0 may implement Studio gate + CSV + one cloud directory **against this contract** even before SDK `team.directory` lands.
- #4801 worker should extract shared core as a small follow-up commit on the same branch when convenient (not a blocker for MCP P0 dry-run).
