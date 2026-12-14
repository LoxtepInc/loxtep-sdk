/**
 * Discovery API (MCP tools: search_catalog, get_evidence, get_lineage_impact, get_governance_flags, run_discovery).
 * Calls POST /ai/mcp/tools/call; results are access-filtered when user context is present.
 */

import type { LoxtepHttpClient } from '../http/client.js';
import type {
  DiscoverySearchOptions,
  DiscoverySearchResponse,
  GetEvidenceResponse,
  GetLineageImpactResponse,
  GetGovernanceFlagsResponse,
  RunDiscoveryResponse,
  McpToolCallResponse,
} from './discovery-types.js';

const MCP_TOOLS_PATH = '/ai/mcp/tools/call';

function parseToolResponse<T>(res: McpToolCallResponse): T {
  const first = res?.data?.content?.[0];
  if (first?.type === 'text' && typeof first.text === 'string') {
    try {
      return JSON.parse(first.text) as T;
    } catch {
      return { raw: first.text } as unknown as T;
    }
  }
  return res as unknown as T;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value != null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/**
 * Successful MCP tool JSON is `{ success, data, message }` with the typed
 * fields inside `data`. Return that inner object only when it holds every
 * advertised field. Flat payloads and other shapes stay as parsed.
 */
function unwrapAdvertisedRead<T>(parsed: unknown, fields: readonly string[]): T {
  const envelope = asRecord(parsed);
  const data = envelope ? asRecord(envelope.data) : null;
  const isSuccessEnvelope =
    envelope != null &&
    envelope.success === true &&
    'data' in envelope &&
    'message' in envelope &&
    data != null &&
    fields.every((field) => field in data);
  return (isSuccessEnvelope ? data : parsed) as T;
}

async function callTool<T>(
  http: LoxtepHttpClient,
  name: string,
  args: Record<string, unknown>
): Promise<T> {
  const res = await http.post<McpToolCallResponse>(MCP_TOOLS_PATH, { name, arguments: args });
  return parseToolResponse<T>(res);
}

export function createDiscoveryApi(http: LoxtepHttpClient): {
  search: (options: DiscoverySearchOptions) => Promise<DiscoverySearchResponse>;
  get_evidence: (dataProductIds: string[]) => Promise<GetEvidenceResponse>;
  get_lineage_impact: (dataProductId: string) => Promise<GetLineageImpactResponse>;
  get_governance_flags: (dataProductId: string) => Promise<GetGovernanceFlagsResponse>;
  run: () => Promise<RunDiscoveryResponse>;
} {
  return {
    async search(options: DiscoverySearchOptions): Promise<DiscoverySearchResponse> {
      const args: Record<string, unknown> = {
        query: options.query,
        type: options.type,
        domain_id: options.domain_id,
        tags: options.tags,
        include_evidence: options.include_evidence,
        include_lineage: options.include_lineage,
        limit: options.limit,
        offset: options.offset,
      };
      return callTool<DiscoverySearchResponse>(http, 'search_catalog', args);
    },

    async get_evidence(dataProductIds: string[]): Promise<GetEvidenceResponse> {
      return callTool<GetEvidenceResponse>(http, 'get_evidence', {
        data_product_ids: dataProductIds,
      });
    },

    async get_lineage_impact(dataProductId: string): Promise<GetLineageImpactResponse> {
      const parsed = await callTool<unknown>(http, 'get_lineage_impact', {
        data_product_id: dataProductId,
      });
      return unwrapAdvertisedRead<GetLineageImpactResponse>(parsed, [
        'data_product_id',
        'downstream_count',
      ]);
    },

    async get_governance_flags(dataProductId: string): Promise<GetGovernanceFlagsResponse> {
      const parsed = await callTool<unknown>(http, 'get_governance_flags', {
        data_product_id: dataProductId,
      });
      return unwrapAdvertisedRead<GetGovernanceFlagsResponse>(parsed, [
        'data_product_id',
        'classification',
        'pii_fields',
      ]);
    },

    async run(): Promise<RunDiscoveryResponse> {
      return callTool<RunDiscoveryResponse>(http, 'run_discovery', {});
    },
  };
}
