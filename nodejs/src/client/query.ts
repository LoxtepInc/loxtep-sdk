/**
 * Query facade (MCP: loxtep_query).
 * Delegates to catalog, discovery, and data-product query/analytics methods.
 */

import type { LoxtepHttpClient } from '../http/client.js';
import { WarehouseQueryError } from './data-products-types.js';
import type { createCatalogApi } from './catalog.js';
import type { createDiscoveryApi } from './discovery.js';
import type { createDataProductsApi } from './data-products.js';

export interface QueryFacadeDeps {
  http: LoxtepHttpClient;
  catalog: ReturnType<typeof createCatalogApi>;
  discovery: ReturnType<typeof createDiscoveryApi>;
  data_products: ReturnType<typeof createDataProductsApi>;
}

export function createQueryFacade(deps: QueryFacadeDeps): {
  run: (name: string, options: InstanceOptions) => Promise<SqlPage>;
  grants: (request: GrantRequest) => Promise<GrantResponse>;
  sql: (sql: string, options?: SqlOptions) => Promise<SqlPage>;
  catalog: QueryFacadeDeps['catalog'];
  discovery: QueryFacadeDeps['discovery'];
  query: ReturnType<typeof createDataProductsApi>['query'];
  list_tables: ReturnType<typeof createDataProductsApi>['list_tables'];
  search: ReturnType<typeof createDataProductsApi>['search'];
} {
  return {
    sql: (sql, options) => executeSql(deps.http, { sql }, options),
    run: (name, options) => executeSql(deps.http, { name }, { ...options, execution: 'instance' }),
    async grants(request) {
      const response = await deps.http.post<GrantResponse & { data?: GrantResponse }>(
        '/dataproducts/warehouse/grants',
        request,
      );
      return response.data ?? response;
    },
    catalog: deps.catalog,
    discovery: deps.discovery,
    query: deps.data_products.query.bind(deps.data_products),
    list_tables: deps.data_products.list_tables.bind(deps.data_products),
    search: deps.data_products.search.bind(deps.data_products),
  };
}

export type QueryFacade = ReturnType<typeof createQueryFacade>;

export type InstanceOptions = Pick<SqlOptions, 'parameters' | 'limit' | 'offset'> & {
  instance_id: string;
};
export interface ApplicationPolicy {
  data_product_ids: string[];
  allow_sql?: boolean;
  max_rows?: number;
  requests_per_minute?: number;
  timeout_ms?: number;
  published?: { name: string; sql: string; cache_seconds?: number }[];
}
export type GrantRequest = { instance_id: string; api_token_id: string } & (
  | { operation: 'get' | 'revoke' }
  | { operation: 'replace'; policy: ApplicationPolicy }
);
export interface GrantResponse {
  revision?: string;
  revoked?: boolean;
  grant?: {
    revision: string;
    policy: ApplicationPolicy;
    updated_at: string;
    updated_by: string;
  } | null;
}
export interface SqlOptions {
  execution?: 'warehouse' | 'instance';
  parameters?: readonly (string | number | boolean | null)[];
  instance_id?: string;
  domain_id?: string;
  limit?: number;
  offset?: number;
}

export interface SqlPage {
  query_id: string;
  status: 'completed';
  rows: Record<string, unknown>[];
  columns: string[];
  row_count: number;
  total_count: number;
  execution_time_ms: number;
  tables_referenced?: string[];
  engine?: string;
  sampled?: false;
  cache?: 'hit' | 'miss' | 'disabled';
  next_offset: number | null;
}

async function executeSql(
  http: LoxtepHttpClient,
  statement: { sql: string } | { name: string },
  options: SqlOptions = {},
): Promise<SqlPage> {
  const { parameters = [], instance_id, domain_id, limit = 100, offset = 0 } = options;
  if (parameters.some((p) => typeof p === 'number' && !Number.isFinite(p))) {
    throw new TypeError('SQL parameters must be finite');
  }
  type Receipt = Partial<Omit<SqlPage, 'status' | 'sampled'>> & {
    status?: string;
    sampled?: boolean;
    error?: string;
    error_code?: string;
    applied_caps?: unknown;
    files_read?: number;
    files_expected?: number;
  };
  const local = options.execution === 'instance';
  if (local && (!instance_id || domain_id !== undefined))
    throw new TypeError('Instance queries require instance_id and use the grant scope');
  const response = await http.post<Receipt & { data?: Receipt }>(
    local ? '/dataproducts/warehouse/application' : '/dataproducts/warehouse/execute',
    {
      ...statement,
      parameters,
      instance_id,
      domain_id,
      limit,
      offset,
    },
  );
  const page = response.data ?? response;
  const total = page.total_count;
  if (
    page.status !== 'completed' ||
    page.sampled ||
    page.applied_caps ||
    page.error ||
    (page.files_expected !== undefined && page.files_read !== page.files_expected) ||
    !page.query_id ||
    !Array.isArray(page.columns) ||
    typeof page.execution_time_ms !== 'number' ||
    !Array.isArray(page.rows) ||
    page.rows.length !== page.row_count ||
    total === undefined ||
    !Number.isSafeInteger(total) ||
    total < 0 ||
    page.row_count !== Math.min(limit, Math.max(0, total - offset))
  ) {
    throw new WarehouseQueryError(page.error || 'Warehouse did not return a complete SQL page', {
      query_id: page.query_id,
      status: page.status,
      code: page.error_code || 'incomplete_page',
    });
  }
  const end = offset + page.row_count;
  return { ...page, next_offset: end < total ? end : null } as SqlPage;
}
