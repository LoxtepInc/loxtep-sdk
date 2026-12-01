import { createTriggersApi } from "./triggers.js";
import type { LoxtepHttpClient } from "../http/client.js";
import type { NodeExecutionConfig } from "./execution-types.js";

it.each<NodeExecutionConfig>([
  { mode: "fanout", instances: 2, key: "mongodb_document_id" },
  { mode: "partitioning", partition_count: 2, key: "mongodb_document_id" },
  {
    mode: "partitioning",
    partition_count: 2,
    instances: 3,
    key: { fields: ["id"], on_missing: "error" },
  },
  {
    mode: "partitioning",
    partition_count: 2,
    key: "mongodb_document_id",
    dynamic_fanout: { enabled: true },
  },
  {
    mode: "fanout",
    key: "event_id",
    dynamic_fanout: { enabled: true, min: 2, max: 8, queue_position: 1.5 },
  },
])(
  "forwards execution configuration through source creation and partial update: %j",
  async (execution) => {
    const writes: Record<string, unknown>[] = [];
    const existing = {
      connection_id: "connection",
      project_id: "project",
      workflow_id: "workflow",
      configuration: { database: "citygro" },
    };
    const http = {
      get: async () => ({ success: true, data: existing }),
      put: async (_path: string, body: Record<string, unknown>) => {
        writes.push(body);
        return { success: true, data: body };
      },
    } as unknown as LoxtepHttpClient;
    const api = createTriggersApi(http);
    await api.create({
      project_id: "project",
      workflow_id: "workflow",
      key: "lookup",
      name: "Lookup",
      type: "mongodb-source",
      execution,
    });
    await api.update("connection", {
      project_id: "project",
      workflow_id: "workflow",
      execution,
    });
    expect(writes.map((write) => write.execution)).toEqual([
      execution,
      execution,
    ]);
    expect(writes[1].configuration).toEqual(existing.configuration);
    expect(writes.every((write) => !Object.hasOwn(write, "checkpoints"))).toBe(
      true,
    );
  },
);

it("rejects ambiguous configuration at compile time", () => {
  // @ts-expect-error Dynamic and fixed instance counts are mutually exclusive.
  const ambiguous: NodeExecutionConfig = {
    mode: "fanout",
    key: "event_id",
    instances: 2,
    dynamic_fanout: { enabled: true },
  };
  // @ts-expect-error Single-worker mode cannot carry dynamic fanout.
  const single: NodeExecutionConfig = {
    mode: "single",
    dynamic_fanout: { enabled: true },
  };
  // @ts-expect-error Static fanout requires an explicit count.
  const missing: NodeExecutionConfig = { mode: "fanout", key: "event_id" };
  expect([ambiguous, single, missing]).toHaveLength(3);
});

// The CLI uses this same offline validator. No remote calls or cursor changes.
it("validates dynamic settings with the shipped CLI schemas", async () => {
  const { validateEntity, EntityType } =
    await import("../lib/entity-json-schemas/index.js");
  const base = {
    connection_id: "11111111-1111-4111-8111-111111111111",
    organization_id: "22222222-2222-4222-8222-222222222222",
    project_id: "33333333-3333-4333-8333-333333333333",
    key: "lookup",
    name: "Lookup",
    type: "mongodb-source",
    status: "active",
  };
  const execution = {
    mode: "partitioning",
    partition_count: 2,
    key: "mongodb_document_id",
    dynamic_fanout: { enabled: true },
  };
  expect(
    validateEntity(EntityType.CONNECTION, { ...base, execution }).valid,
  ).toBe(true);
  for (const policy of [
    { enabled: true, max: 21 },
    { enabled: true, min: 5, max: 3 },
    { enabled: true, queue_position: 0 },
  ]) {
    expect(
      validateEntity(EntityType.CONNECTION, {
        ...base,
        execution: { ...execution, dynamic_fanout: policy },
      }).valid,
    ).toBe(false);
  }
  expect(
    validateEntity(EntityType.CONNECTION, {
      ...base,
      execution: { ...execution, instances: 2 },
    }).valid,
  ).toBe(false);
});
