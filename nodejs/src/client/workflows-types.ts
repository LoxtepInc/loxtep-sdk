/**
 * Workflows API types for listWorkflows, getWorkflowGraph, createWorkflow, deploy.
 * snake_case per backend conventions. Backend: workflows microservice.
 */

import type { Flow, FlowsListFilters, FlowCreateInput } from './flow-types.js';

export type WorkflowsListFilters = FlowsListFilters;

export interface WorkflowsListResponse {
  success: true;
  data: {
    items: Flow[];
    pagination: { page: number; page_size: number; total: number; total_pages: number };
  };
}

/**
 * One node on the graph returned by get_graph and get_workflow_graph.
 * `WorkflowGraph.nodes` is an object keyed by `entity_id`.
 */
export interface WorkflowGraphNode {
  entity_type: string;
  entity_id: string;
  upstream_entity_id: string | null;
  deployment_status: 'undeployed' | 'deployed' | 'stale';
  container_id: string | null;
  data: Record<string, unknown>;
}

/**
 * One edge on the graph returned by get_graph and get_workflow_graph.
 * Endpoints are `from` and `to`.
 */
export interface WorkflowGraphEdge {
  from: string;
  to: string;
  type: 'upstream';
  label?: 'approved' | 'rejected' | 'error';
}

/**
 * Materialized workflow graph.
 * get_graph and get_workflow_graph return this object: `nodes` is a record
 * keyed by `entity_id`, and each edge uses `from`, `to`, and `type`.
 * Matches platform-backend workflow-graph.json (LoxtepInc/loxtep#5981).
 */
export interface WorkflowGraph {
  /** Content digest of the workflow root and flow-scoped graph entities. */
  workspace_revision?: string;
  workflow_id: string;
  organization_id: string;
  project_id: string;
  version: number;
  built_at: string;
  applied_template_digest: string | null;
  /** Root workflow entity snapshot embedded in the graph. */
  workflow: Record<string, unknown>;
  nodes: Record<string, WorkflowGraphNode>;
  edges: WorkflowGraphEdge[];
  connectors: Record<string, Record<string, unknown>>;
  deployment: {
    workspace_revision?: string | null;
    deployment_id: string | null;
    deployed_at: string | null;
    version_id: string | null;
    microservice_id: string | null;
    runtime_mapping: {
      containers: Array<{
        container_id: string;
        entity_id?: string;
        entity_type?: string;
        bot_ids: string[];
        queue_ids: string[];
      }>;
      all_bot_ids: string[];
      all_queue_ids: string[];
    };
    latest_status?: string | null;
    latest_at?: string | null;
    latest_error?: string | null;
  };
  metadata: {
    node_count: number;
    entity_type_counts: Record<string, number>;
    requires_redeployment: boolean;
  };
}

export interface GetWorkflowGraphResponse {
  success: true;
  data: WorkflowGraph;
}

export interface DeployInput {
  project_id: string;
  /** Required — runtime instance for this deploy (no soft prefer). */
  instance_id: string;
  /**
   * When set, the platform fails closed if the instance metadata.environment_key
   * disagrees (HTTP 409 environment_key_mismatch).
   */
  expected_environment_key?: string;
  version_id?: string;
  force_redeploy?: boolean;
}

export interface DeployResponse {
  success: true;
  data: {
    /** async_runs.run_id for deploy fan-out tracking (preferred). */
    run_id?: string;
    /** Alias of run_id; older mock/clients used this name. */
    deployment_id?: string;
    version_id?: string;
    status: string;
    message?: string;
    project_id?: string;
    /** True when the project was already deploying: this request joined that run and its changes deploy right after. */
    joined?: boolean;
  };
}

/**
 * Normalize a deploy API body to the flat DeployResponse.data shape.
 *
 * Handles:
 * - `{ success, data: { run_id, status, ... } }` (current contract)
 * - historical double-nested `{ data: { success, data: { status, ... } } }` mishaps
 * - already-unwrapped `{ run_id|deployment_id|status, ... }`
 */
export function normalizeDeployResponse(raw: unknown): DeployResponse['data'] {
  let cur: unknown = raw;
  for (let depth = 0; depth < 5; depth++) {
    if (!cur || typeof cur !== 'object') break;
    const obj = cur as Record<string, unknown>;
    const hasTrackingField =
      typeof obj.run_id === 'string' ||
      typeof obj.deployment_id === 'string' ||
      typeof obj.status === 'string' ||
      typeof obj.message === 'string';
    if (hasTrackingField && !('data' in obj && obj.data && typeof obj.data === 'object' && !('status' in obj))) {
      break;
    }
    if ('data' in obj && obj.data != null && typeof obj.data === 'object') {
      cur = obj.data;
      continue;
    }
    break;
  }

  const obj =
    cur && typeof cur === 'object' ? (cur as Record<string, unknown>) : ({} as Record<string, unknown>);
  const run_id =
    typeof obj.run_id === 'string'
      ? obj.run_id
      : typeof obj.deployment_id === 'string'
        ? obj.deployment_id
        : undefined;
  const deployment_id =
    typeof obj.deployment_id === 'string'
      ? obj.deployment_id
      : typeof obj.run_id === 'string'
        ? obj.run_id
        : undefined;

  return {
    run_id,
    deployment_id,
    version_id: typeof obj.version_id === 'string' ? obj.version_id : undefined,
    status: typeof obj.status === 'string' ? obj.status : 'unknown',
    message: typeof obj.message === 'string' ? obj.message : undefined,
    project_id: typeof obj.project_id === 'string' ? obj.project_id : undefined,
    ...(obj.joined === true ? { joined: true } : {}),
  };
}

export type CreateWorkflowInput = FlowCreateInput;

/** Publication preview, strict save, and declaration publish. */
export type PublicationMode = 'draft' | 'strict';

export type PublicationDecision =
  | 'create'
  | 'no_op'
  | 'revise_same_version'
  | 'new_version'
  | 'conflict'
  | 'invalid'
  | 'forbidden';

export interface PinChange {
  from_schema_version_id: string | null;
  from_version: string | null;
  to_schema_version_id: string | null;
  to_version: string | null;
}

export interface ContractReferenceChange {
  from: Record<string, unknown> | null;
  to: Record<string, unknown> | null;
}

export interface PublicationPlanIdentity {
  schema_id?: string;
  registry_schema_id?: string;
  name?: string;
  domain_id?: string;
  contract_id?: string;
  data_product_id?: string;
}

export interface PublicationPlanDeclaration {
  target: string;
  kind: 'schema' | 'contract';
  identity: PublicationPlanIdentity;
  current_version: string | null;
  proposed_version: string | null;
  pin_change: PinChange | null;
  contract_reference_change: ContractReferenceChange | null;
  decision: PublicationDecision;
  conflicts: string[];
  error_code: string | null;
  content_hash: string;
  current_content_hash: string | null;
}

/** Read-only publication plan from POST .../publication-plan. */
export interface PublicationPlan {
  declarations: PublicationPlanDeclaration[];
  skipped_files: string[];
  plan_digest: string;
}

export interface ResolvePublicationTargetInput {
  schema_id?: string;
  name?: string;
  domain_id?: string;
  data_product_id?: string;
}

export interface ResolvePublicationTargetResult {
  matched: true;
  registry_schema_id: string;
  latest_version: string | null;
  latest_schema_version_id: string | null;
  applied_pin: { schema_version_id: string; version: string } | null;
  creation_authorized: false;
}

export interface PlanPublicationInput {
  files?: Record<string, Record<string, unknown>>;
  project_files?: Record<string, Record<string, unknown>>;
  publication_mode?: PublicationMode;
}

/** Explicit rename. The service refuses this before any write. */
export interface DeclarationRename {
  from: string;
  to: string;
}

/**
 * POST /workflows/projects/{project_id}/declarations.
 * `targets` names project-root Shape and contract files. Workflow files are rejected.
 */
export interface PublishDeclarationsInput {
  targets: string[];
  project_files?: Record<string, Record<string, unknown>>;
  publication_mode?: PublicationMode;
  /** Digest from a dry run of this operation. Draft ignores it. */
  expected_plan_digest?: string;
  /** target path → content_hash from that same dry run. */
  expected_content_hashes?: Record<string, string>;
  dry_run?: boolean;
  /** Refused with publication_removal_unsupported before any write. */
  remove_targets?: string[];
  /** Refused with publication_rename_unsupported before any write. */
  renames?: DeclarationRename[];
}

export interface AffectedDeclaration {
  target: string;
  kind: 'schema' | 'contract';
  decision: PublicationDecision;
  schema_id: string | null;
  schema_version_id: string | null;
  contract_id: string | null;
  data_product_id: string | null;
  version: string | null;
}

export interface PublishDeclarationsResult {
  dry_run: boolean;
  wrote: boolean;
  workflow_writes: number;
  publication_plan: PublicationPlan | null;
  affected: AffectedDeclaration[];
}

export interface SaveWorkflowBundleInput {
  /** Select the Instance whose workspace receives this bundle. */
  instance_id?: string;
  files: Record<string, Record<string, unknown>>;
  dry_run?: boolean;
  /** Project-root schemas/{id}.json and contracts/{id}.json. */
  project_files?: Record<string, Record<string, unknown>>;
  /** `strict` checks the plan digest before any write. Omit for draft save. */
  publication_mode?: PublicationMode;
  /** Digest from plan_publication. The server rejects a stale preview. */
  expected_plan_digest?: string;
  /** target path → content_hash from the same plan. */
  expected_content_hashes?: Record<string, string>;
}

export interface WorkflowBundleCreatedEntity {
  entity_type: string;
  entity_id: string;
  path: string;
}

export interface WorkflowBundleValidationError {
  field: string;
  message: string;
  code?: string;
}

export interface SaveWorkflowBundleResult {
  success: true;
  dry_run?: boolean;
  workflow_id: string;
  created_entities: WorkflowBundleCreatedEntity[];
  validation_errors?: WorkflowBundleValidationError[];
  relationship_errors?: WorkflowBundleValidationError[];
  topology_errors?: WorkflowBundleValidationError[];
  validation_error?: string;
  /** Present when the save ran a publication plan (strict, or a dry run that previews one). */
  publication_plan?: PublicationPlan;
}

export interface SaveWorkflowBundleResponse {
  success: true;
  data: SaveWorkflowBundleResult;
}
