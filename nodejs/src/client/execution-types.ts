/** Source queue ownership key; payload paths are rooted at the event payload. */
export type NodeExecutionKey =
  | "event_id"
  | "mongodb_document_id"
  | { fields: string[]; on_missing?: "error" | "event_id" };

/** Lag-based scaling per parent cycle. Counts include the parent invocation. */
export interface DynamicFanoutConfig {
  enabled: boolean;
  /** Integer 1–20, default 1. Must not exceed max. */
  min?: number;
  /** Integer 1–20, default 10. */
  max?: number;
  /** Invocations per hour of queue-position lag, positive; default 2. */
  queue_position?: number;
}

type DynamicInstances = {
  instances?: never;
  dynamic_fanout: DynamicFanoutConfig & { enabled: true };
};
type FixedPolicy = {
  dynamic_fanout?: DynamicFanoutConfig & { enabled: false };
};

/** Canonical node execution configuration; execution remains owned by the native runtime. */
export type NodeExecutionConfig =
  | { mode: "single" }
  | ({ mode: "fanout"; key: NodeExecutionKey } & (
      | DynamicInstances
      | ({ instances: number } & FixedPolicy)
    ))
  | ({
      mode: "partitioning";
      /** Fixed stream workers, each with its own checkpoint. Integer 1–256. */
      partition_count: number;
      key: NodeExecutionKey;
    } & (
      | DynamicInstances
      | ({
          /** Fanout invocations per partition INCLUDING its parent. Integer 1–20; default 1. */
          instances?: number;
        } & FixedPolicy)
    ));
