# STOP — fix before opening the PR

`shouldAutoCreate` / propose currently allow **generic HTTP MCP → `rest-api` + create_connector**. That violates #4801 constraints (MCP/Plugin + Chet).

## Required fix
1. For non–first-party HTTP/SSE: disposition must be **propose-only** (e.g. `skip` or a non-create disposition), connector_type label may be `mcp-http` (P2) — **never** `rest-api` for apply.
2. `shouldAutoCreate` must return **true only when** `matchKnownConnector(...).first_party === true` (or equivalent). Medium/high ingest_fit alone is **not** enough.
3. Remove or rename `GENERIC_HTTP_CONNECTOR_TYPE = 'rest-api'` so apply cannot create rest-api rows for MCP.
4. Add a unit test: generic HTTP MCP is proposed but **not** auto-created; Shopify/GitHub-like names **are**.

Then finish client wiring, CLI, tests, open PR against `main`, comment on https://github.com/LoxtepInc/loxtep/issues/4801 with the PR link. Do not merge.
