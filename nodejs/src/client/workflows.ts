/**
 * Workflows API: list, get (with nodes), create, get_graph, deploy, get_writer.
 * Backend: workflows microservice (/workflows/workflows, graph, projects/:id/deploy).
 *
 * A workflow is a DAG of nodes (ingestion → transformation → export). This
 * namespace is the single surface for the workflow entity and its lifecycle;
 * the former `flows` namespace has been folded in here.
 *
 * `get_writer` is a low-level stream-writer escape hatch — see `@internal` note.
 * Live event writes use the Loxtep stream data plane, not HTTP POST.
 */

import type { RStreamsSdk } from "../rstreams/leo-runtime.js";
import type { LoxtepHttpClient } from "../http/client.js";
import type {
  WorkflowsListFilters,
  WorkflowsListResponse,
  GetWorkflowGraphResponse,
  DeployInput,
  DeployResponse,
  CreateWorkflowInput,
  SaveWorkflowBundleInput,
  SaveWorkflowBundleResult,
  SaveWorkflowBundleResponse,
  ResolvePublicationTargetInput,
  ResolvePublicationTargetResult,
  PlanPublicationInput,
  PublicationPlan,
  PublishDeclarationsInput,
  PublishDeclarationsResult,
} from "./workflows-types.js";
import { normalizeDeployResponse } from "./workflows-types.js";
import type {
  Flow,
  FlowWithNodes,
  FlowNode,
  FlowWriter,
  GetWriterOptions,
} from "./flow-types.js";
import type { DefinitionValidationErrorEntry } from "../errors/types.js";
import { DefinitionValidationError } from "../errors/validation.js";
import { StreamingError } from "../errors/streaming.js";
import { createQueueWriter } from "../rstreams/event-bridge.js";
import type { WriteOptions } from "./queue-types.js";
import { resolveIngestionQueueName } from "./flow-queue-resolve.js";

const WORKFLOWS_BASE = "/workflows/workflows";
const PROJECTS_BASE = "/workflows/projects";
const MCP_TOOLS_PATH = "/ai/mcp/tools/call";

/**
 * What a query trigger's SELECT returns, and so what a run does with it.
 * `snapshot` (default): the full result; keys it stops returning are withdrawn from the sink.
 * `incremental`: only rows changed between `{{from}}` and `{{to}}`; nothing is withdrawn.
 * `stream`: every row is written as its own event.
 */
export type QueryTriggerMode = "snapshot" | "incremental" | "stream";

/** Window settings for mode `incremental`. */
export type QueryTriggerIncrementalSettings = {
  /** ISO timestamp where the first run starts reading. */
  start_at: string;
  /** Most time one run covers, e.g. `30 days`. */
  max_window?: string;
  /** How far back each run reads again, e.g. `1 hour` (the default). */
  overlap?: string;
};

export type PreviewQueryTriggerInput = {
  workflow_id: string;
  /** Project that owns the workflow. Defaults to the client's project; refused when neither is set. */
  project_id?: string;
  query?: string;
  primary_key?: string[];
  /** Preview this mode instead of the saved one. The saved window settings are then ignored. */
  mode?: QueryTriggerMode;
  /** Required with mode `incremental`. */
  incremental?: QueryTriggerIncrementalSettings;
  limit?: number;
};

export type PatchWorkflowGraphInput = {
  operations: Array<Record<string, unknown>>;
  dry_run?: boolean;
};

export type RunQueryTriggerInput = {
  workflow_id: string;
  /** Project that owns the workflow. Defaults to the client's project; refused when neither is set. */
  project_id?: string;
  query?: string;
  primary_key?: string[];
  sink_data_product_id?: string;
};

type McpToolCallResponse = {
  data?: {
    content?: Array<{ type?: string; text?: string }>;
  };
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return value != null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function parseToolResponse(res: McpToolCallResponse): unknown {
  const first = res?.data?.content?.[0];
  if (first?.type === "text" && typeof first.text === "string") {
    try {
      return JSON.parse(first.text) as unknown;
    } catch {
      return { raw: first.text };
    }
  }
  return res;
}

function unwrapToolPayload<T>(parsed: unknown): T {
  const rec = asRecord(parsed);
  if (rec && rec.success === false) {
    const err =
      typeof rec.error === "string" ? rec.error : "Build operation failed";
    throw new Error(err);
  }
  if (rec && "data" in rec) {
    return rec.data as T;
  }
  return parsed as T;
}

async function callBuildOp<T>(
  http: LoxtepHttpClient,
  operation: string,
  args: Record<string, unknown> = {},
): Promise<T> {
  const res = await http.post<McpToolCallResponse>(MCP_TOOLS_PATH, {
    name: "loxtep_build",
    arguments: { operation, ...args },
  });
  return unwrapToolPayload<T>(parseToolResponse(res));
}

export interface WorkflowsApiDeps {
  /** Stream runtime; required for get_writer().close() */
  rsdk?: RStreamsSdk;
  /** Lazy stream runtime resolver (attempts observe.stream_config() when rsdk is not set). */
  get_rsdk?: () => Promise<RStreamsSdk | undefined>;
  /** Default project_id for list() when filters omit it (from client / workspace). */
  project_id?: string;
}

function buildQueryString(
  params: Record<string, string | number | boolean | undefined>,
): string {
  const search = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null) continue;
    search.set(k, String(v));
  }
  const qs = search.toString();
  return qs ? `?${qs}` : "";
}

function validateEventAgainstDefinition(
  event: unknown,
  definition: Record<string, unknown>,
): DefinitionValidationErrorEntry[] {
  const errors: DefinitionValidationErrorEntry[] = [];
  const required = definition.required as string[] | undefined;
  if (
    Array.isArray(required) &&
    required.length > 0 &&
    event !== null &&
    typeof event === "object"
  ) {
    const obj = event as Record<string, unknown>;
    for (const key of required) {
      if (!(key in obj) || obj[key] === undefined) {
        errors.push({ path: key, message: `Missing required field: ${key}` });
      }
    }
  }
  return errors;
}

/**
 * Determine whether an error is transient and should be retried.
 * Transient: network errors, timeouts, throttling (429), 5xx responses.
 * Non-transient: 4xx (except 429), auth failures — fail immediately.
 */
export function isTransientError(err: unknown): boolean {
  if (err === null || err === undefined) return false;

  // Check for status code on the error object (HTTP response errors)
  const statusCode =
    typeof (err as { status_code?: unknown }).status_code === "number"
      ? (err as { status_code: number }).status_code
      : typeof (err as { statusCode?: unknown }).statusCode === "number"
        ? (err as { statusCode: number }).statusCode
        : typeof (err as { status?: unknown }).status === "number"
          ? (err as { status: number }).status
          : undefined;

  if (statusCode !== undefined) {
    // 429 (throttling) is transient
    if (statusCode === 429) return true;
    // 5xx responses are transient
    if (statusCode >= 500 && statusCode < 600) return true;
    // Other 4xx are non-transient (auth failures, validation errors, etc.)
    if (statusCode >= 400 && statusCode < 500) return false;
  }

  // Check error code strings
  const code =
    typeof (err as { code?: unknown }).code === "string"
      ? (err as { code: string }).code
      : undefined;

  if (code) {
    const transientCodes = new Set([
      "ECONNRESET",
      "ECONNREFUSED",
      "ENOTFOUND",
      "ETIMEDOUT",
      "EPIPE",
      "EAI_AGAIN",
      "RATE_LIMIT_EXCEEDED",
      "RATE_LIMIT_ERROR",
      "SERVICE_UNAVAILABLE",
      "GATEWAY_TIMEOUT",
      "INTERNAL_SERVER_ERROR",
    ]);
    if (transientCodes.has(code)) return true;

    // Auth-related codes are non-transient
    const nonTransientCodes = new Set([
      "AUTHENTICATION_ERROR",
      "AUTHORIZATION_ERROR",
      "VALIDATION_ERROR",
      "NOT_FOUND",
    ]);
    if (nonTransientCodes.has(code)) return false;
  }

  // Check error message for network-related keywords
  const message =
    typeof (err as { message?: unknown }).message === "string"
      ? (err as { message: string }).message.toLowerCase()
      : "";

  if (
    message.includes("timeout") ||
    message.includes("econnreset") ||
    message.includes("econnrefused") ||
    message.includes("network") ||
    message.includes("socket hang up")
  ) {
    return true;
  }

  // Default: treat unknown errors as transient to allow retry
  return true;
}

/**
 * Sleep for the given number of milliseconds. Extracted for testability.
 */
export function sleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export type WorkflowsApi = {
  list: (
    filters?: WorkflowsListFilters,
  ) => Promise<WorkflowsListResponse["data"]>;
  get: (id: string, options?: { project_id?: string }) => Promise<FlowWithNodes>;
  create: (input: CreateWorkflowInput) => Promise<Flow>;
  get_graph: (
    workflow_id: string,
    project_id: string,
  ) => Promise<GetWorkflowGraphResponse["data"]>;
  patch_graph: (
    workflow_id: string,
    project_id: string,
    input: PatchWorkflowGraphInput,
  ) => Promise<unknown>;
  deploy: (input: DeployInput) => Promise<DeployResponse["data"]>;
  save_workflow_bundle: (
    project_id: string,
    input: SaveWorkflowBundleInput,
  ) => Promise<SaveWorkflowBundleResult>;
  /** POST /workflows/projects/{project_id}/publication-resolution. Requires workflows:read. */
  resolve_publication_target: (
    project_id: string,
    input: ResolvePublicationTargetInput,
  ) => Promise<ResolvePublicationTargetResult>;
  /** POST /workflows/projects/{project_id}/publication-plan. Requires workflows:read. Read-only. */
  plan_publication: (
    project_id: string,
    input: PlanPublicationInput,
  ) => Promise<PublicationPlan>;
  /**
   * POST /workflows/projects/{project_id}/declarations.
   * Publishes named project-root Shapes and contracts. Requires workflows:read and workflows:update.
   * Does not upload a workflow, reindex, or deploy.
   */
  publish_declarations: (
    project_id: string,
    input: PublishDeclarationsInput,
  ) => Promise<PublishDeclarationsResult>;
  /** Dry-run SELECT sample for enrichment `trigger.query_trigger` (MCP `preview_query_trigger`). */
  preview_query_trigger: (input: PreviewQueryTriggerInput) => Promise<unknown>;
  /** On-demand invoke of query_trigger producer (MCP `run_query_trigger`). */
  run_query_trigger: (input: RunQueryTriggerInput) => Promise<unknown>;
  /**
   * @internal
   * Low-level stream-writer escape hatch. Requires explicit `bot_id` and an
   * output queue (or `environment_prefix` + `project_id` to resolve it).
   * Undocumented for customers — use `data_products.get_writer(name)` instead.
   */
  get_writer: (
    workflow_id: string,
    options?: GetWriterOptions,
  ) => Promise<FlowWriter>;
};

export function createWorkflowsApi(
  http: LoxtepHttpClient,
  deps?: WorkflowsApiDeps,
): WorkflowsApi {
  const api: WorkflowsApi = {
    async list(
      filters: WorkflowsListFilters = {},
    ): Promise<WorkflowsListResponse["data"]> {
      const params: Record<string, string | number | undefined> = {
        project_id: filters.project_id ?? deps?.project_id,
        page: filters.page ?? 1,
        page_size: filters.page_size ?? 100,
      };
      if (filters.status) params.status = filters.status;
      if (filters.search) params.search = filters.search;
      const qs = buildQueryString(params);
      const res = await http.get<WorkflowsListResponse>(
        `${WORKFLOWS_BASE}${qs}`,
      );
      return res.data;
    },

    async get(id: string, options?: { project_id?: string }): Promise<FlowWithNodes> {
      // Same rule as deployments.get: name the client project so a deploy token
      // is not rejected. Omit the query when neither side has a project.
      const qs = buildQueryString({
        project_id: options?.project_id?.trim() || deps?.project_id?.trim() || undefined,
      });
      const flowRes = await http.get<{ success: true; data: Flow }>(
        `${WORKFLOWS_BASE}/${encodeURIComponent(id)}${qs}`,
      );
      const flow = flowRes.data;
      let nodes: FlowNode[] = [];
      try {
        const nodesRes = await http.get<{
          success: true;
          data: { items: FlowNode[] };
        }>(`${WORKFLOWS_BASE}/${encodeURIComponent(id)}/nodes${qs}`);
        const payload =
          (nodesRes as { data?: { items?: FlowNode[] } }).data ?? nodesRes;
        nodes = (payload as { items?: FlowNode[] }).items ?? [];
      } catch {
        // Nodes endpoint may not exist or may 404; workflow still has node_count
      }
      return { ...flow, nodes };
    },

    async create(input: CreateWorkflowInput): Promise<Flow> {
      const res = await http.post<{ success: true; data: Flow }>(
        WORKFLOWS_BASE,
        input,
      );
      return res.data;
    },

    async get_graph(
      workflow_id: string,
      project_id: string,
    ): Promise<GetWorkflowGraphResponse["data"]> {
      const instance_id = http.getDefaultHeader('x-loxtep-instance-id');
      const qs = buildQueryString({ project_id, instance_id });
      const res = await http.get<GetWorkflowGraphResponse>(
        `${WORKFLOWS_BASE}/${encodeURIComponent(workflow_id)}/graph${qs}`,
      );
      return res.data;
    },

    async patch_graph(
      workflow_id: string,
      project_id: string,
      input: PatchWorkflowGraphInput,
    ): Promise<unknown> {
      const qs = buildQueryString({ project_id });
      const res = await http.put<{ success?: boolean; data?: unknown }>(
        `${WORKFLOWS_BASE}/${encodeURIComponent(workflow_id)}/graph${qs}`,
        {
          operations: input.operations,
          dry_run: input.dry_run ?? false,
        },
      );
      return res.data ?? res;
    },

    async deploy(input: DeployInput): Promise<DeployResponse["data"]> {
      const {
        project_id,
        instance_id,
        version_id,
        force_redeploy,
        expected_environment_key,
      } = input;
      if (!instance_id || !String(instance_id).trim()) {
        throw new Error(
          'Instance id is required for deploy. Pass the target Instance (no soft prefer). CLI: --instance-id or `loxtep attach`. Optional --expected-environment-key fails closed on metadata.environment_key mismatch.'
        );
      }
      const res = await http.post<unknown>(
        `${PROJECTS_BASE}/${encodeURIComponent(project_id)}/deploy`,
        {
          instance_id,
          version_id,
          force_redeploy: force_redeploy ?? false,
          ...(expected_environment_key
            ? { expected_environment_key }
            : {}),
        },
      );
      return normalizeDeployResponse(res);
    },

    async save_workflow_bundle(
      project_id: string,
      input: SaveWorkflowBundleInput,
    ): Promise<SaveWorkflowBundleResult> {
      const instance_id = input.instance_id?.trim() || http.getDefaultHeader('x-loxtep-instance-id');
      const qs = buildQueryString({ instance_id });
      const body: Record<string, unknown> = {
        files: input.files,
        dry_run: input.dry_run ?? false,
      };
      if (input.project_files) body.project_files = input.project_files;
      if (input.publication_mode !== undefined) body.publication_mode = input.publication_mode;
      if (input.expected_plan_digest !== undefined) {
        body.expected_plan_digest = input.expected_plan_digest;
      }
      if (input.expected_content_hashes !== undefined) {
        body.expected_content_hashes = input.expected_content_hashes;
      }
      const res = await http.post<SaveWorkflowBundleResponse>(
        `${PROJECTS_BASE}/${encodeURIComponent(project_id)}/workflow-bundle${qs}`,
        body,
      );
      return res.data;
    },

    async resolve_publication_target(
      project_id: string,
      input: ResolvePublicationTargetInput,
    ): Promise<ResolvePublicationTargetResult> {
      const body: Record<string, unknown> = {};
      if (input.schema_id !== undefined) body.schema_id = input.schema_id;
      if (input.name !== undefined) body.name = input.name;
      if (input.domain_id !== undefined) body.domain_id = input.domain_id;
      if (input.data_product_id !== undefined) body.data_product_id = input.data_product_id;
      const res = await http.post<{ success: true; data: ResolvePublicationTargetResult }>(
        `${PROJECTS_BASE}/${encodeURIComponent(project_id)}/publication-resolution`,
        body,
      );
      return res.data;
    },

    async plan_publication(
      project_id: string,
      input: PlanPublicationInput,
    ): Promise<PublicationPlan> {
      const body: Record<string, unknown> = {};
      if (input.files !== undefined) body.files = input.files;
      if (input.project_files !== undefined) body.project_files = input.project_files;
      if (input.publication_mode !== undefined) body.publication_mode = input.publication_mode;
      const res = await http.post<{ success: true; data: PublicationPlan }>(
        `${PROJECTS_BASE}/${encodeURIComponent(project_id)}/publication-plan`,
        body,
      );
      return res.data;
    },

    async publish_declarations(
      project_id: string,
      input: PublishDeclarationsInput,
    ): Promise<PublishDeclarationsResult> {
      const body: Record<string, unknown> = { targets: input.targets };
      if (input.project_files !== undefined) body.project_files = input.project_files;
      if (input.publication_mode !== undefined) body.publication_mode = input.publication_mode;
      if (input.expected_plan_digest !== undefined) {
        body.expected_plan_digest = input.expected_plan_digest;
      }
      if (input.expected_content_hashes !== undefined) {
        body.expected_content_hashes = input.expected_content_hashes;
      }
      if (input.dry_run !== undefined) body.dry_run = input.dry_run;
      if (input.remove_targets !== undefined) body.remove_targets = input.remove_targets;
      if (input.renames !== undefined) body.renames = input.renames;
      const res = await http.post<{ success: true; data: PublishDeclarationsResult }>(
        `${PROJECTS_BASE}/${encodeURIComponent(project_id)}/declarations`,
        body,
      );
      return res.data;
    },

    async preview_query_trigger(
      input: PreviewQueryTriggerInput,
    ): Promise<unknown> {
      if (!input?.workflow_id) throw new Error("workflow_id is required");
      const project_id = input.project_id ?? deps?.project_id;
      if (!project_id) {
        throw new Error(
          "preview_query_trigger requires project_id (pass it, or create the client with a project)",
        );
      }
      const args: Record<string, unknown> = {
        workflow_id: input.workflow_id,
        project_id,
      };
      if (input.query !== undefined) args.query = input.query;
      if (input.primary_key !== undefined) args.primary_key = input.primary_key;
      if (input.mode !== undefined) args.mode = input.mode;
      if (input.incremental !== undefined) args.incremental = input.incremental;
      if (input.limit !== undefined) args.limit = input.limit;
      return callBuildOp(http, "preview_query_trigger", args);
    },

    async run_query_trigger(input: RunQueryTriggerInput): Promise<unknown> {
      if (!input?.workflow_id) throw new Error("workflow_id is required");
      const project_id = input.project_id ?? deps?.project_id;
      if (!project_id) {
        throw new Error(
          "run_query_trigger requires project_id (pass it, or create the client with a project)",
        );
      }
      const args: Record<string, unknown> = {
        workflow_id: input.workflow_id,
        project_id,
      };
      if (input.query !== undefined) args.query = input.query;
      if (input.primary_key !== undefined) args.primary_key = input.primary_key;
      if (input.sink_data_product_id !== undefined) {
        args.sink_data_product_id = input.sink_data_product_id;
      }
      return callBuildOp(http, "run_query_trigger", args);
    },

    async get_writer(
      workflow_id: string,
      options?: GetWriterOptions,
    ): Promise<FlowWriter> {
      // Resolve the stream runtime, source bot, and destination queue up front; the rstreams `load`
      // stream (created inside createQueueWriter) owns buffering, batching, backoff, and checkpointing.
      const rsdk = deps?.rsdk ?? (await deps?.get_rsdk?.());
      if (!rsdk) {
        throw new StreamingError(
          "Stream bus configuration missing. Set LEO_* environment variables or add `streams` to ~/.loxtep/config.json. " +
            "Pass `streams` in LoxtepClientOptions, or ensure your instance stream environment is configured.",
          {
            details: {
              workflow_id,
              hint: "Run `loxtep init` to configure stream bus, or set LEO_* env vars from your instance.",
            },
            },
        );
      }

      const botId = options?.bot_id;
      if (!botId) {
        throw new StreamingError(
          "workflows.get_writer requires bot_id in options (stream writer identity on the bus).",
          { details: { workflow_id } },
        );
      }

      let queueName = options?.output_queue_name;
      if (!queueName && options?.environment_prefix && options?.project_id) {
        const projectQs = buildQueryString({
          project_id: options.project_id.trim() || deps?.project_id?.trim() || undefined,
        });
        const flowRes = await http.get<{ success: true; data: Flow } | Flow>(
          `${WORKFLOWS_BASE}/${encodeURIComponent(workflow_id)}${projectQs}`,
        );
        const flowData =
          flowRes && typeof flowRes === "object" && "data" in flowRes
            ? (flowRes as { data: Flow }).data
            : (flowRes as Flow);
        let nodes: FlowNode[] = [];
        try {
          const nodesRes = await http.get<{
            success: true;
            data: { items: FlowNode[] };
          }>(`${WORKFLOWS_BASE}/${encodeURIComponent(workflow_id)}/nodes${projectQs}`);
          const payload =
            (nodesRes as { data?: { items?: FlowNode[] } }).data ?? nodesRes;
          nodes = (payload as { items?: FlowNode[] }).items ?? [];
        } catch {
          /* ignore */
        }
        const flowWithNodes: FlowWithNodes = { ...flowData, nodes };
        queueName = resolveIngestionQueueName(
          flowWithNodes,
          options.environment_prefix,
        );
      }
      if (!queueName) {
        throw new StreamingError(
          "workflows.get_writer requires output_queue_name, or environment_prefix + project_id so the SDK can resolve the ingestion queue from the workflow.",
          { details: { workflow_id } },
        );
      }

      const writer = createQueueWriter(
        rsdk,
        botId,
        queueName,
        () =>
          new StreamingError(
            "Cannot write to a closed writer. Create a new writer via workflows.get_writer().",
            { details: { workflow_id } },
          ),
        options?.transport_mode,
      );

      // Optional per-event definition validation wraps the passthrough writer.
      const validate =
        options?.validate_definition === true && !!options?.definition;
      if (!validate) return writer;
      const onError = options?.on_validation_error ?? "reject";
      return {
        write(event: unknown, writeOptions?: WriteOptions): void {
          if (options?.definition) {
            const errors = validateEventAgainstDefinition(
              event,
              options.definition,
            );
            if (errors.length > 0) {
              if (onError === "reject") {
                throw new DefinitionValidationError(
                  "Event failed definition validation",
                  options.definition_version ?? "",
                  errors,
                );
              }
              if (onError === "warn") {
                console.warn(
                  "[workflows writer] Definition validation failed:",
                  errors,
                );
              }
              if (onError === "skip") return;
            }
          }
          writer.write(event, writeOptions);
        },
        close: () => writer.close(),
      };
    },
  };
  return api;
}
