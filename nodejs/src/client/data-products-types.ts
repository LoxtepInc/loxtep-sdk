/**
 * Data product (backend: data product) API types. All snake_case per backend conventions.
 */

/** Discriminator chosen at creation time. Drives section routing and chrome. */
export type DataProductKind = 'source' | 'consumer';

/** Pagination metadata from list APIs. */
export interface PaginationMeta {
  page: number;
  page_size: number;
  total: number;
  total_pages: number;
  has_next: boolean;
  has_prev: boolean;
}

/** Filters for data_products.list(). Maps to GET /dataproducts query params. */
export interface DataProductsListFilters {
  page?: number;
  page_size?: number;
  domain_id?: string;
  status?: 'draft' | 'active' | 'deprecated' | 'archived';
  kind?: DataProductKind;
  classification?: string;
  owner_user_id?: string;
  search?: string;
  tags?: string[];
  sort_by?: 'name' | 'created_at' | 'updated_at';
  sort_order?: 'asc' | 'desc';
}

/** Single data product (backend: data product). Simplified for SDK; full shape matches API. */
export interface DataProduct {
  data_product_id: string;
  organization_id: string;
  domain_id: string;
  project_id?: string;
  name: string;
  description: string;
  kind: DataProductKind;
  status: string;
  owner: { user_id: string; team?: string };
  schema?: Record<string, unknown>;
  ingestion?: Record<string, unknown>;
  storage?: Record<string, unknown>;
  consumption?: Record<string, unknown>;
  governance?: Record<string, unknown>;
  quality?: Record<string, unknown>;
  lineage?: Record<string, unknown>;
  metadata?: Record<string, unknown>;
  deployment_bindings?: {
    instance_id: string;
    deployment_id: string;
    bot_id: string;
    queue_name: string;
    microservice_id: string;
  };
  created_at: string;
  updated_at: string;
  deleted_at?: string | null;
  created_by?: string;
  updated_by?: string;
  [key: string]: unknown;
}

/** Response from data_products.get() — API returns { success: true, data: DataProduct }. */
export interface DataProductGetResponse {
  success: true;
  data: DataProduct;
}

/** Response from data_products.list() — API returns { success: true, data: { items, pagination } }. */
export interface DataProductsListResponse {
  success: true;
  data: {
    items: DataProduct[];
    pagination: PaginationMeta;
  };
}

/** Options for data_products.get() — optional query params. */
export interface DataProductGetOptions {
  include_schema?: boolean;
  include_quality?: boolean;
  include_lineage?: boolean;
  include_contracts?: boolean;
}

/** Glossary term value (definition and optional SKOS-style relations). */
export interface GlossaryTermValue {
  definition: string;
  alt_labels?: string[];
  broader?: string[];
  narrower?: string[];
  related?: string[];
}

/** Lexicon response from data_products.get_lexicon(id). */
export interface DataProductLexicon {
  glossary_terms: Record<string, GlossaryTermValue>;
  field_glossary_map?: Record<string, string[]>;
}

/** Search result item (catalog/search API). */
export interface SearchResultItem {
  id: string;
  type: 'data_product' | 'project' | 'domain';
  name?: string;
  description?: string;
  [key: string]: unknown;
}

/** Response from data_products.search() — catalog search API. */
export interface DataProductsSearchResponse {
  success?: boolean;
  results: SearchResultItem[];
  totalCount: number;
  facets?: Record<string, unknown>;
}

/** Options for data_products.stream() — live read from queue. */
export interface DataProductStreamOptions {
  from?: string;
  batch_size?: number;
  checkpoint?: string;
  /**
   * **Required** when a stream bus is configured: consumer identity for `offloadEvents` on that queue.
   * If the bus is not configured, `stream()` uses HTTP observe and `bot_id` is ignored.
   */
  bot_id?: string;
}

/** Options for data_products.replay() — time-travel read. */
export interface DataProductReplayOptions {
  from_eid?: string;
  to_eid?: string;
  from_timestamp?: string;
  to_timestamp?: string;
  from_beginning?: boolean;
  from_latest?: boolean;
  checkpoint_id?: string;
  auto_checkpoint?: boolean;
  limit?: number;
}

/** Single event from stream/replay. */
export interface StreamEvent {
  event_id?: string;
  payload?: unknown;
  timestamp?: string;
  [key: string]: unknown;
}

/** Body for data_products.create() — POST /dataproducts (legacy or ODPS path per API). */
export interface DataProductCreateInput {
  name?: string;
  description?: string;
  kind: DataProductKind;
  domain_id?: string;
  owner_user_id?: string;
  owner_team?: string;
  classification?: string;
  tags?: string[];
  s3_location?: string;
  retention_period_days?: number;
  odps_document?: { product: Record<string, unknown> };
  connector_type?: string;
  sync_entity?: string;
  [key: string]: unknown;
}

/** Result of data_products.query(id, sql). Backend: POST /dataproducts/warehouse/execute (JWT). */
export interface DataProductQueryResult {
  items: Record<string, unknown>[];
  metadata: {
    data_product_id: string;
    data_product_name?: string;
    total_rows?: number;
    returned_rows?: number;
    limit?: number;
    offset?: number;
    query_time_ms?: number;
  };
}

/**
 * Native warehouse execute receipt. `completion_evidence` is `native` only when
 * the response includes a status string. A missing status is not rewritten to completed.
 */
export interface DataProductQueryReceipt {
  data_product_id: string;
  query_id?: string;
  status?: string;
  columns?: string[];
  rows: Record<string, unknown>[];
  row_count?: number;
  execution_time_ms?: number;
  error?: string;
  error_code?: string;
  tables_referenced?: unknown;
  recovery?: unknown;
  iceberg_health_status?: string;
  completion_evidence: 'native' | 'missing';
}

export class WarehouseQueryError extends Error {
  readonly query_id?: string;
  readonly status?: string;
  readonly code: string;

  constructor(
    message: string,
    fields: { query_id?: string; status?: string; code: string }
  ) {
    super(message);
    this.name = 'WarehouseQueryError';
    this.query_id = fields.query_id;
    this.status = fields.status;
    this.code = fields.code;
  }
}

/** Body for POST /dataproducts/{id}/iceberg/rebuild. The API requires confirm: true. */
export interface IcebergRebuildRequest {
  confirm: true;
  backfill_from: string;
  start_checkpoint?: string;
  end_checkpoint?: string;
  dry_run?: boolean;
}

/** `history` block of GET /dataproducts/{id}/iceberg/health. */
export interface IcebergHistoryHealth {
  enabled: boolean;
  status: "not_enabled" | "waiting_for_first_write" | "ok" | "unknown";
  /** S3 Tables name of the history table. */
  table: string;
  snapshot_id: string | number | null;
  snapshot_time: string | null;
  /** Highest eid appended to history; compare with data_sync.queue_lag.checkpoint_eid. */
  max_eid: string | null;
  row_count: number | null;
  /** History was turned off and on again: events after this eid, up to the re-enable, are missing. */
  gap_after_eid: string | null;
  /** Accepted events that had no eid and were never appended (cumulative). */
  events_without_eid: number;
  /** Why a value is missing; empty when status is `ok`. */
  reason: string;
}

/** GET /dataproducts/{id}/iceberg/health `data`. Other fields pass through untyped. */
export interface IcebergHealthResult extends Record<string, unknown> {
  assessment?: { status?: string; [key: string]: unknown };
  /** Present for managed Iceberg products; absent on not-applicable responses. */
  history?: IcebergHistoryHealth;
}

export interface IcebergSetHistoryOptions {
  /** Required to turn history off: events while off are never recorded. */
  confirm?: boolean;
}

export interface IcebergSetHistoryResult {
  data_product_id: string;
  history_enabled: boolean;
}

/** Row embeddings for semantic_search (`null` turns them off). */
export interface IcebergRowEmbeddings {
  /** Existing string-typed, non-PII schema fields. */
  fields: string[];
  dimensions?: 256 | 512 | 1024;
  mode?: "live" | "batch" | "hybrid";
}

/** Iceberg index preferences; pass only what changes (at least one). */
export interface IcebergIndexesInput {
  /** Column statistics in Iceberg manifests for DuckDB file pruning. */
  analytics_indexes_enabled?: boolean;
  /** Up to 20 scalar schema fields with bloom-filter sidecars; `[]` clears. */
  bloom_filter_columns?: string[];
  row_embeddings?: IcebergRowEmbeddings | null;
}

export type IcebergSetIndexesResult = { data_product_id: string } & IcebergIndexesInput;

export interface IcebergTraceOptions {
  /** Upstream hops to follow, 1–10 (default 5). */
  max_hops?: number;
  /** Events kept per hop, 1–200 (default 50). */
  max_rows?: number;
}

export type IcebergTraceStopReason =
  | "no_upstream"
  | "source_not_a_data_product"
  | "source_history_not_enabled"
  | "source_events_not_found"
  | "already_traced"
  | "source_ambiguous"
  | "source_unreadable"
  | "source_access_denied"
  | "invalid_correlation"
  | "max_hops"
  | "query_budget"
  | "event_budget"
  | "time_budget";

export interface IcebergTraceStep {
  depth: number;
  data_product_id: string;
  data_product_name: string;
  queue_name: string | null;
  events: Array<{ eid: string; row: Record<string, unknown> }>;
  /** More events matched than max_rows, or more ranges than one query takes. */
  truncated: boolean;
}

export interface IcebergTraceStop {
  depth: number;
  reason: IcebergTraceStopReason;
  queue_name?: string;
  data_product_id?: string;
}

/** GET /dataproducts/{id}/iceberg/trace `data`. */
export interface IcebergTraceResult {
  data_product_id: string;
  eid: string;
  steps: IcebergTraceStep[];
  stops: IcebergTraceStop[];
}

/** Read-only retained-event export. Does not commit a reader checkpoint. */
export interface DataProductExportOptions {
  start?: string;
  end?: string;
  from_beginning?: boolean;
  limit?: number;
  max_pages?: number;
}

export interface DataProductExportResult {
  data_product_id: string;
  instance_id: string;
  queue_name: string;
  start_sent: string;
  end?: string;
  from_beginning: boolean;
  events: StreamEvent[];
  truncated: boolean;
  truncation: 'client_limit' | 'max_pages' | null;
  server_cursor: string | null;
  next_start: string | null;
  next_start_semantics: string;
  checkpoint_committed: false;
  read_only: true;
}

/** Single table info from data_products.list_tables(id). */
export interface DataProductTableInfo {
  name: string;
  schema?: string;
  [key: string]: unknown;
}

/** Result of data_products.list_tables(id). Backend: GET /dataproducts/warehouse/tables. */
export interface DataProductListTablesResult {
  items: DataProductTableInfo[];
}

/**
 * Usage-map graph node.
 *
 * Fanout counts distinct consuming data products reached through projection
 * edges. It does not count delivery grants. A grant is a terminal node: its
 * fanout is 0, and it is not another data product.
 *
 * `kind` discriminates nodes.
 */
export interface UsageMapSourceNode {
  id: string;
  kind: 'source';
  name: string;
  fanout: number;
}

export interface UsageMapConsumerNode {
  id: string;
  kind: 'consumer';
  name: string;
  fanout: number;
}

/** Delivery grant. `id` is data_product_subscriber_id. */
export interface UsageMapGrantNode {
  id: string;
  kind: 'grant';
  /** "{access_method} · {party label}" */
  name: string;
  fanout: 0;
  access_method: string;
}

export type UsageMapNode = UsageMapSourceNode | UsageMapConsumerNode | UsageMapGrantNode;

/**
 * Usage-map graph edge.
 *
 * `edge_type` discriminates edges. `projection_spec_id` is required on
 * projection edges and is omitted on grant edges.
 */
export interface UsageMapProjectionEdge {
  source: string;
  target: string;
  edge_type: 'projection';
  projection_spec_id: string;
}

/** Active delivery grant. `projection_spec_id` is not part of this edge. */
export interface UsageMapGrantEdge {
  source: string;
  target: string;
  edge_type: 'grant';
}

export type UsageMapEdge = UsageMapProjectionEdge | UsageMapGrantEdge;

/** Response from data_products.get_usage_map(). */
export interface UsageMapResponse {
  nodes: UsageMapNode[];
  edges: UsageMapEdge[];
}

/** Prerequisite item in a medallion promotion readiness check. */
export interface DataProductPromotionPrerequisite {
  id: string;
  name: string;
  satisfied: boolean;
  remediation?: string;
}

/** Result of data_products.readiness(id). */
export interface DataProductPromotionReadiness {
  current_tier: string;
  target_tier: string;
  prerequisites: DataProductPromotionPrerequisite[];
  progress_pct: number;
  promotable: boolean;
}

/** Result of data_products.promote(id, target_tier). */
export interface DataProductPromotionResult {
  success: boolean;
  new_tier?: string;
  entity_iris?: string[];
  diagnostics?: DataProductPromotionPrerequisite[];
  error?: string;
}

export type SemanticInferencePromoteAction = 'accept' | 'dismiss';

/** POST …/semantic-inference/promote. `issue_id` is omitted when absent. */
export interface SemanticInferencePromoteInput {
  run_id: string;
  action: SemanticInferencePromoteAction;
  issue_id?: string;
}
