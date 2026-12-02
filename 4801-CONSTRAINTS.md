# #4801 hard constraints (read before apply path)

Steering from MCP/Plugin consult + Chet (2026-11-19):

1. **`--apply` / auto-create only for first-party connector maps** (known Loxtep types by name/url). Ignore MCP URL for those runtimes.
2. **Do not create connectors for generic HTTP/SSE MCPs** until platform `mcp-http` (P2). Propose is fine; apply must skip.
3. **Never map generic MCP → `rest-api`.** That leaves dead `pending_auth` rows that cannot `test` / OAuth correctly.
4. **Never copy IDE/mcporter vault tokens** into Loxtep create payloads.
5. Fingerprint = type + endpoint only (no secrets). Local “authed” ≠ Loxtep-ready.
6. Ship `client.context.issues.create` with dedupe `connector-auth:{org}:{connector_id}`.

Full brief: `/home/burleyb/Documents/loxtep/issues/4801-worker-brief-sdk.md`


See STEER-NOW.md — generic→rest-api apply is currently wrong.
