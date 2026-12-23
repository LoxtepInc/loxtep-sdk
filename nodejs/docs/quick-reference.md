# SDK Quick Reference Card

Concise cheat sheet for common Loxtep SDK operations (Node.js).
For full walkthroughs, see [SDK-first ingest](./sdk-first-ingest.md),
[Getting Started Guide](./getting-started.md), or [Code-first CLI guide](./code-first-cli.md).

---

## Client Initialization

### Node.js

```typescript
import { LoxtepClient } from '@loxtep/sdk';

// Recommended after `login` + `init` + `attach`:
const client = await LoxtepClient.fromWorkspace();

// Explicit config (CI, multi-tenant scripts):
const explicit = new LoxtepClient({
  api_url: process.env.LOXTEP_API_URL,
  auth: { type: 'jwt', token: process.env.LOXTEP_AUTH_TOKEN! },
  organization_id: process.env.LOXTEP_ORGANIZATION_ID,
  project_id: process.env.LOXTEP_PROJECT_ID,
  instance_id: process.env.LOXTEP_INSTANCE_ID,
  region: process.env.LOXTEP_REGION,
});
```

### Python

```python
import os
from loxtep import LoxtepClient

client = LoxtepClient(
    api_url=os.environ["LOXTEP_API_URL"],
    organization_id=os.environ["LOXTEP_ORGANIZATION_ID"],
    project_id=os.environ["LOXTEP_PROJECT_ID"],
    instance_id=os.environ["LOXTEP_INSTANCE_ID"],
    region=os.environ["LOXTEP_REGION"],
)
```

---

## Writing Events

**Recommended: `client.get_writer('name')`** — resolves queue, bot_id, and stream
bus config from deployment metadata.

### Node.js

```typescript
const writer = await client.get_writer('orders'); // deployed data product name

writer.write({ order_id: 'ord-1', status: 'placed' });
writer.write({ order_id: 'ord-2', status: 'shipped' });

await writer.close(); // flushes all buffered events
```

### Python

```python
writer = await client.get_writer("my-data-product")

writer.write({"order_id": "ord-1", "status": "placed"})
writer.write({"order_id": "ord-2", "status": "shipped"})

await writer.close()  # flushes all buffered events
```

---

## Reading Events

**Recommended: `client.get_reader('name')`**

### Node.js

```typescript
const reader = await client.get_reader('my-data-product');

for await (const event of reader) {
  console.log(event);
}
```

### Python

```python
reader = await client.get_reader("my-data-product")

for event in reader:
    print(event)
```

### Advanced: manual queue reader (`client.observe`)

```typescript
const reader = await client.observe.open_reader({
  bot_id: 'my-reader',
  queue_name: 'raw-events',
});
for await (const event of reader.read()) {
  console.log(event);
}
reader.close();
```

---

## Data Products (CRUD / stream / replay)

Under **`client.build.data_products`** for control-plane APIs; top-level
`get_writer` / `get_reader` for live I/O.

### Stream Live Events

#### Node.js

```typescript
const stream = await client.build.data_products.stream('<data_product_id>', {
  bot_id: 'my-stream-bot',
});

for await (const event of stream) {
  console.log(event);
}
```

### Replay Historical Events

```typescript
for await (const event of client.build.data_products.replay('<data_product_id>', {
  start: '2024-01-01T00:00:00Z',
  end: '2024-01-02T00:00:00Z',
})) {
  console.log(event);
}
```

### List and Get

```typescript
const products = await client.build.data_products.list();
const product = await client.build.data_products.get('<data_product_id>');
```

---

## Workflows and Connectors

```typescript
const workflows = await client.build.workflows.list({ project_id: '<project_id>' });
const connector = await client.connect.connectors.get('<connector_id>');
const hits = await client.query.catalog.search({ query: 'orders' });
```

---

## Quick Reference Table

| Task | Node.js (v0.7+) |
|------|-----------------|
| **Init client** | `new LoxtepClient(options)` or `LoxtepClient.fromWorkspace()` |
| **Write events** | `await client.get_writer('name')` → `writer.write(evt)` → `writer.close()` |
| **Read events** | `await client.get_reader('name')` → `for await (const e of reader)` |
| **Read (low-level)** | `client.observe.open_reader({ bot_id, queue_name })` |
| **Stream live** | `client.build.data_products.stream(id, opts)` |
| **Replay history** | `client.build.data_products.replay(id, opts)` |
| **List instances** | `client.workspace.instances.list()` / `loxtep instances list` |
| **Bus resource names** | `client.workspace.instances.get_stream_config(id)` / `loxtep instances stream-config` |
| **List workflows** | `client.build.workflows.list({ project_id })` |
| **Get connector** | `client.connect.connectors.get(id)` |
| **Catalog search** | `client.query.catalog.search({ query })` |
| **Invalidate cache** | `client.build.data_products.invalidate_cache('name')` |

---

## CLI Shortcuts

Workspace lifecycle (requires `loxtep init` first — see [Code-first CLI guide](./code-first-cli.md)):

```bash
pnpm exec loxtep login
pnpm exec loxtep init
pnpm exec loxtep attach --instance <instance-id>
pnpm exec loxtep instances stream-config   # bus resource names (JWT)
pnpm exec loxtep generate
```

**Create a data product and write from your app** (after attach):

```bash
pnpm exec loxtep ingest provision --name app-events
pnpm exec loxtep lint && pnpm exec loxtep deploy
```

Publication plan, then a strict save that fails if the preview is stale:

```bash
pnpm exec loxtep plan --workflow-id <workflow-id> --json
pnpm exec loxtep push --strict --workflow-id <workflow-id> --plan-digest <plan_digest>
pnpm exec loxtep push --declarations-only --target schemas/<file>.json --dry-run
```

See [Write to a data product](./sdk-first-ingest.md).

Code-first workflow modules:

```bash
pnpm exec loxtep test my-module --event ./events/sample.json
pnpm exec loxtep deploy
pnpm exec loxtep approval add --workflow <id> --after <entity-id> --name "Order review" --channel inbox --timeout-hours 24
pnpm exec loxtep approvals list
```

`requireApproval` prompts only during `loxtep test`. `approval add` inserts the
deployed step. `approvals list|approve|reject` decides the Inbox request.

Other commands:

```bash
pnpm exec loxtep login
pnpm exec loxtep api-tokens create --name patch-login --role integration
pnpm exec loxtep deploy-tokens create --name ci
pnpm exec loxtep config export --from-connector "<connector_id>" --format json
```

`api-tokens` and `deploy-tokens` also `list` and `revoke <id>`. Create prints the secret once and does not write `credentials.json`.

---

## Auth Precedence

The CLI resolves tokens in this order:

1. `LOXTEP_DEPLOY_TOKEN` (`lxdt_`, CI)
2. `LOXTEP_API_TOKEN` (`lxat_`, long-lived process)
3. `LOXTEP_AUTH_TOKEN`
4. Project-local `.loxtep/credentials.json`
5. `~/.loxtep/credentials.json` (from `loxtep login`)

`LoxtepClient.fromWorkspace()` resolves a JWT from `LOXTEP_TOKEN`, an explicit
`token` option, or saved login credentials. It does not exchange deploy or API
tokens. For an API token, construct a client with `auth: { type: 'api_token', token }`.

### Deploy tokens in Node.js

Use the same API base URL and project ID for the exchange and the client.
The client uses the returned JWT and temporary AWS credentials to sign requests
and sends the project ID on Shape and data contract reads.

```ts
import { exchangeDeployToken, LoxtepClient } from '@loxtep/sdk';

const api_url = process.env.LOXTEP_API_URL ?? 'https://api.loxtep.io';
const project_id = process.env.LOXTEP_PROJECT_ID!;
const session = await exchangeDeployToken(api_url, process.env.LOXTEP_DEPLOY_TOKEN!, project_id, {
  actor: process.env.LOXTEP_ACTOR,
});
const client = LoxtepClient.fromDeployTokenExchange(session, {
  api_url,
  project_id,
  instance_id: process.env.LOXTEP_INSTANCE_ID,
});

const shape = await client.define.shapes.get(process.env.SHAPE_ID!);
const contract = await client.define.data_contracts.get(process.env.CONTRACT_ID!);
```

Keep the token and session out of logs. The CLI renews its session automatically.
For long-running Node.js jobs, repeat the exchange and rebuild the client before
the earlier of the JWT lifetime (`session.expires_in` seconds from exchange) and
the AWS expiration (`session.aws_credentials.expiration`). The client factory
throws if the exchange lacks AWS credentials.

---

## Data plane

Iceberg rebuild, inspection, SQL receipts, and read-only export are in
[Data plane CLI](./data-plane-cli.md). A queued rebuild is not a finished table.

```bash
pnpm exec loxtep data-products iceberg rebuild <id> --backfill-from z/2026/10/10/00/00/1 --dry-run --json
pnpm exec loxtep data-products query <id> "SELECT 1" --receipt
pnpm exec loxtep data-products export <id> --start z/2026/10/10/00/00/1 --limit 100 --json
```

---

## Further Reading

| Resource | Description |
|----------|-------------|
| [Getting Started Guide](./getting-started.md) | Zero-to-first-event walkthrough |
| [Event Replay Cookbook](./event-replay-cookbook.md) | Replay patterns (`build.data_products`, `observe`) |
| [Code-first CLI guide](./code-first-cli.md) | `loxtep init` through deploy |
| [Data plane CLI](./data-plane-cli.md) | Iceberg rebuild, SQL receipts, read-only export |
