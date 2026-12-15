# Loxtep SDKs

Loxtep is the **Enterprise Context Layer**: the system that turns organizational
knowledge, expertise, and norms into machine-usable context for AI across
heterogeneous systems.

**Agent-first (MCP):** paste this into your AI coding tool. This README is the
**code-first** path (CLI + SDK).

```text
Set up Loxtep for this AI tool by following instructions:
https://docs.loxtep.io/docs/setup.md
```

Official client libraries for the [Loxtep](https://loxtep.io) platform.

| Language | Package | Status |
|----------|---------|--------|
| Node.js | [`@loxtep/sdk`](https://www.npmjs.com/package/@loxtep/sdk) | ✅ Active — CLI + full client |
| Python | [`loxtep`](https://pypi.org/project/loxtep/) | ✅ Active — client + streams; CLI lifecycle via Node |
| Rust | `loxtep` | 🚧 Placeholder (not published) |

## Quick start (Node.js)

Start in a **fresh project directory**. The Node package installs both the
`loxtep` CLI and the programmatic SDK.

```bash
mkdir my-loxtep-app && cd my-loxtep-app
pnpm add @loxtep/sdk

# 1. Authenticate
pnpm exec loxtep login
pnpm exec loxtep whoami

# 2. Scaffold a local workspace (.loxtep/project.json, workflows/, …)
pnpm exec loxtep init

# 3. Bind the workspace to a runtime instance
pnpm exec loxtep instances list
pnpm exec loxtep attach --instance <instance-id>

# 4. Pull typed constants from the platform
pnpm exec loxtep generate
```

**Provision a data product and write from your app:**

```bash
pnpm exec loxtep ingest provision --name app-events
# then lint / push / deploy as documented in the getting-started guide
```

```bash
pnpm exec loxtep data-products list
# project_id is in .loxtep/project.json after init
pnpm exec loxtep workflows list --project-id <project-id>
```

**Walkthroughs:**

- [Getting started](./nodejs/docs/getting-started.md) — zero to first event
- [SDK-first ingest](./nodejs/docs/sdk-first-ingest.md) — greenfield `get_writer` path
- [Code-first CLI](./nodejs/docs/code-first-cli.md) — TypeScript workflow modules
- [Quick reference](./nodejs/docs/quick-reference.md) — CLI + SDK cheat sheet

### Programmatic SDK (after attach)

```ts
import { LoxtepClient } from '@loxtep/sdk';

const client = await LoxtepClient.fromWorkspace();
const me = await client.session.get_current_user();
console.log(me.user.email, me.organization?.name);
```

To mint tokens from app code (email/password or browser) instead of the CLI, see
**Login from code** in [`nodejs/README.md`](./nodejs/README.md) — that uses the
isolated `sdk_node` session channel.

**Stream I/O** (`get_writer` / `get_reader`) requires a **deployed** data
product on your attached instance:

```ts
const writer = await client.get_writer('orders'); // name from `data-products list`
writer.write({ order_id: '1', total: 42.0 });
await writer.close();
```

Full API surface and CLI reference: [`nodejs/README.md`](./nodejs/README.md).

### Other ways to work with Loxtep

| Path | When to use it |
| --- | --- |
| **Code-first CLI** | TypeScript workflows in git — `init → attach → generate → test → deploy` |
| **Agent-first (MCP)** | Drive Loxtep from Cursor, Claude, Kiro, etc. — [loxtep-plugins-skills](https://github.com/LoxtepInc/loxtep-plugins-skills) |
| **Web UI** | Visual setup at [app.loxtep.io](https://app.loxtep.io) |

Platform overview: [Loxtep Quickstart](https://app.loxtep.io/docs/quickstart/quickstart).

## Python

Use the **Node CLI** for login / init / attach / provision / deploy. Use the
Python package for application code and stream I/O.

```bash
pnpm add @loxtep/sdk
pnpm exec loxtep login && pnpm exec loxtep init && pnpm exec loxtep attach --instance <id>

pip install 'loxtep[streams]'
```

```python
from loxtep import LoxtepClient

client = LoxtepClient.from_workspace()
writer = client.get_writer("app-events")
writer.write({"user_id": "u_1", "action": "signup"})
writer.close()
```

Native Python login (no Node CLI): `login` / `browser_login` in
[`python/README.md`](./python/README.md) — **`sdk_python`** channel, separate
from CLI credentials.

See [`python/docs/sdk-first-ingest.md`](./python/docs/sdk-first-ingest.md) and
[`python/README.md`](./python/README.md). Skills / workflow-authoring helpers are
not yet ported from Node; codegen and `from_workspace()` are native Python.

## Application SQL

With a client authorized for `analytics:execute`, use `client.query.sql` for
one page of a read-only warehouse query. This requires the warehouse API
version that supports `parameters`. Use catalog table names and bind values
with `?`. Replace the example table and columns with your own.

```ts
const sql = 'SELECT id, name FROM customers WHERE region = ? ORDER BY id';
const page = await client.query.sql(sql, { parameters: ['West'], limit: 50 });
console.log(page.rows, page.total_count, page.next_offset);
```

```python
sql = "SELECT id, name FROM customers WHERE region = ? ORDER BY id"
page = client.query.sql(sql, parameters=["West"], limit=50)
print(page["rows"], page["total_count"], page["next_offset"])
```

Use `await client.query.sql(...)` with the asynchronous Python client. Both
SDKs accept `instance_id` and `domain_id` to scope the catalog. By default the warehouse API executes the SQL. Set `execution` to
`instance` to run an application query in that instance.

- Bind up to 256 scalar values (strings, finite numbers, booleans or null).
  Use trusted identifiers in the SQL text. Placeholders bind values only.
- The default page has 100 rows and the maximum is 10,000. Pass `next_offset`
  as `offset` until it is null. Use a unique sort order. Each page reruns
  the query, so concurrent writes may shift rows between pages.
- Partial, sampled, capped or inconsistent pages raise an exception.
  Log the query ID when investigating failures.

### Execute inside the instance

An organization administrator can publish a query for one integration API
token and one instance. Use the token ID for administration. Keep the token
secret in a server-side secret store. Creating a grant replaces the entire
policy for this token and instance.

```ts
await admin.query.grants({
  operation: 'replace',
  api_token_id,
  instance_id,
  policy: {
    data_product_ids: [ordersProductId],
    published: [{
      name: 'customer-orders',
      sql: 'SELECT id, amount FROM orders WHERE customer_id = ? ORDER BY id',
      cache_seconds: 15,
    }],
    max_rows: 250,
    requests_per_minute: 60,
    timeout_ms: 15000,
  },
});

const app = new LoxtepClient({
  api_url,
  instance_id,
  auth: { type: 'api_token', token: process.env.LOXTEP_API_TOKEN! },
});
const page = await app.query.run('customer-orders', {
  instance_id, parameters: [customerId], limit: 50,
});
```

```python
page = app.query.run("customer-orders", instance_id=instance_id,
                     parameters=[customer_id], limit=50)
```

For ad hoc queries, include `allow_sql: true` in the replacement policy.
This allows reading **all rows** of the listed products. Parameters in a
published query are caller-controlled values, so a customer ID parameter
does not provide row-level access control.

```ts
const scope = { instance_id, execution: 'instance' } as const;
const rows = await app.table('orders', scope).select('id', 'amount')
  .where('customer_id', customerId).orderBy('id').limit(50).execute();
const totals = await app.query.sql(
  'SELECT customer_id, SUM(amount) FROM orders GROUP BY customer_id ORDER BY customer_id',
  scope,
);
```

```python
rows = (app.table("orders", execution="instance", instance_id=instance_id)
        .select("id", "amount").where("customer_id", customer_id)
        .order_by("id").limit(50).execute())
```

Use `admin.query.grants({ operation: 'get', api_token_id, instance_id })`
to inspect the policy and `operation: 'revoke'` to remove it. Python accepts
the same fields as keyword arguments. Instance execution requires a deployed
query worker, an active integration token, and current-state managed S3 Tables
without field restrictions. It never retries against the platform warehouse.
Only published queries opt into caching. The receipt reports `cache` as
`hit`, `miss`, or `disabled`. On a hit, the worker checks snapshot pointers
before returning the cached page.

## Repository structure

```
loxtep-sdk/
├── nodejs/          ← @loxtep/sdk (npm) — CLI + TypeScript client
├── python/          ← loxtep (PyPI) — Python client + optional streams
├── rust/            ← placeholder crate (not on crates.io yet)
├── shared/          ← API contract schemas + cross-SDK test fixtures
├── SECURITY.md      ← vulnerability reporting
└── .github/
    └── workflows/   ← CI and publish (npm / PyPI Trusted Publishing)
```

## Contributing

Each language package has its own README with setup and test commands:

- [`nodejs/README.md`](./nodejs/README.md)
- [`python/README.md`](./python/README.md)
- [`rust/leo-sdk/README.md`](./rust/leo-sdk/README.md)

## Security

See [SECURITY.md](./SECURITY.md) for how to report vulnerabilities privately.

## License

[MIT](./LICENSE)

For reviewed business questions, advisory preflight and execution receipts, see
[Grounded context queries](docs/semantic-grounding.md). These methods require the
matching server release and server-controlled organization rollout.
