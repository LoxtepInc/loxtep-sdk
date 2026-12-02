# Steer — shared discovery framework (2026-11-19)

Nate/Chet: MCP discovery and directory→invite must **not** be two frameworks.

Read: `DISCOVERY-FRAMEWORK.md` in this worktree (= `/home/burleyb/Documents/loxtep/plans/discovery-framework.md`).

When convenient on this branch (ok as follow-up commit if P0/P1 PR is nearly ready):

1. Extract shared `nodejs/src/connect/discovery/{types,fingerprint,auth-issue,metadata}.ts` from mcp-discovery helpers.
2. Keep `client.connect.discovery` API stable; mcp-discovery imports the core.
3. Directory adapter (#4803/#4804) will reuse that core — same `connector-auth:{org}:{connector_id}` dedupe, fingerprint/no-secrets rules.

Do not invent a second discovery type tree.
