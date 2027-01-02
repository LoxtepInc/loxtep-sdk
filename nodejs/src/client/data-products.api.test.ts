/**
 * Unit tests for data_products HTTP surface (get/list/search/query/etc.).
 * Writer/reader/stream paths are covered in dedicated suites.
 */

import { createDataProductsApi } from './data-products.js';
import type { LoxtepHttpClient } from '../http/client.js';
import type { DataProduct } from './data-products-types.js';
import { buildPlatformRequestUrl } from '../config/platform-request-url.js';

const DP: DataProduct = {
  data_product_id: 'dp-1',
  name: 'orders',
  organization_id: 'org-1',
  status: 'active',
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
  storage: {},
  deployment_bindings: {
    instance_id: 'inst-1',
    deployment_id: 'dep-1',
    bot_id: 'bot-1',
    queue_name: 'q-orders',
    microservice_id: 'dataproducts',
  },
  metadata: {
    business_glossary: { order: { definition: 'A purchase' } },
    field_glossary_map: { order_id: 'order' },
  },
} as DataProduct;

function mockHttp(handlers: {
  get?: (path: string) => unknown;
  post?: (path: string, body: unknown) => unknown;
  put?: (path: string, body: unknown) => unknown;
}): LoxtepHttpClient {
  return {
    get: jest.fn(async (path: string) => {
      if (!handlers.get) throw new Error(`unexpected GET ${path}`);
      return handlers.get(path);
    }),
    post: jest.fn(async (path: string, body: unknown) => {
      if (!handlers.post) throw new Error(`unexpected POST ${path}`);
      return handlers.post(path, body);
    }),
    put: jest.fn(async (path: string, body: unknown) => {
      if (!handlers.put) throw new Error(`unexpected PUT ${path}`);
      return handlers.put(path, body);
    }),
    patch: jest.fn(),
    delete: jest.fn(),
  } as unknown as LoxtepHttpClient;
}

describe('createDataProductsApi HTTP methods', () => {
  it('get builds include_* query string', async () => {
    const http = mockHttp({
      get: path => {
        expect(path).toContain('/dataproducts/dp-1?');
        expect(path).toContain('include_schema=true');
        expect(path).toContain('include_quality=true');
        return { success: true, data: DP };
      },
    });
    const api = createDataProductsApi(http);
    await expect(
      api.get('dp-1', { include_schema: true, include_quality: true })
    ).resolves.toEqual(DP);
  });

  it('get_lexicon prefers glossary_terms then metadata', async () => {
    const http = mockHttp({
      get: () => ({
        success: true,
        data: {
          ...DP,
          glossary_terms: { sku: { definition: 'Stock keeping unit' } },
        },
      }),
    });
    const api = createDataProductsApi(http);
    const lexicon = await api.get_lexicon('dp-1');
    expect(lexicon.glossary_terms).toEqual({ sku: { definition: 'Stock keeping unit' } });
    expect(lexicon.field_glossary_map).toEqual({ order_id: 'order' });
  });

  it('get_lexicon falls back to metadata.business_glossary', async () => {
    const http = mockHttp({ get: () => ({ success: true, data: DP }) });
    const api = createDataProductsApi(http);
    const lexicon = await api.get_lexicon('dp-1');
    expect(lexicon.glossary_terms).toEqual({ order: { definition: 'A purchase' } });
  });

  it('list applies filters including tags join', async () => {
    const http = mockHttp({
      get: path => {
        expect(path.startsWith('/dataproducts?')).toBe(true);
        expect(path).toContain('domain_id=dom-1');
        expect(path).toContain('status=active');
        expect(path).toContain('tags=a%2Cb');
        return {
          success: true,
          data: { items: [DP], pagination: { page: 1, page_size: 10, total: 1 } },
        };
      },
    });
    const api = createDataProductsApi(http);
    const result = await api.list({
      domain_id: 'dom-1',
      status: 'active',
      tags: ['a', 'b'],
      search: 'orders',
    });
    expect(result.items).toHaveLength(1);
  });

  it('search GETs /search with defaults', async () => {
    const http = mockHttp({
      get: path => {
        expect(path).toContain('/search?');
        expect(path).toContain('q=orders');
        expect(path).toContain('type=data_product');
        return { success: true, data: { results: [] } };
      },
    });
    const api = createDataProductsApi(http);
    await api.search('orders');
  });

  it('query maps warehouse execute success body', async () => {
    const http = mockHttp({
      post: (path, body) => {
        expect(path).toBe('/dataproducts/warehouse/execute');
        expect(body).toEqual({ sql: 'SELECT 1', data_product_ids_hint: ['dp-1'] });
        return {
          success: true,
          data: {
            status: 'completed',
            query_id: 'q-ok',
            rows: [{ n: 1 }],
            row_count: 1,
            total_count: 1,
            execution_time_ms: 12,
          },
        };
      },
    });
    const api = createDataProductsApi(http);
    const result = await api.query('dp-1', 'SELECT 1');
    expect(result.items).toEqual([{ n: 1 }]);
    expect(result.metadata.query_time_ms).toBe(12);
  });

  it('query throws when warehouse status is failed and keeps query_id', async () => {
    const http = mockHttp({
      post: () => ({
        data: { status: 'failed', error: 'syntax error', query_id: 'q-9', error_code: 'query_error' },
      }),
    });
    const api = createDataProductsApi(http);
    await expect(api.query('dp-1', 'BAD')).rejects.toMatchObject({
      message: expect.stringMatching(/syntax error/),
      query_id: 'q-9',
      code: 'query_error',
    });
  });

  it('query_receipt keeps native failure evidence and does not invent completion', async () => {
    const http = mockHttp({
      post: () => ({
        data: { status: 'failed', error: 'schema_mismatch: event_type', query_id: 'q-9', rows: [] },
      }),
    });
    const api = createDataProductsApi(http);
    const receipt = await api.query_receipt('dp-1', 'SELECT event_type FROM t');
    expect(receipt.query_id).toBe('q-9');
    expect(receipt.status).toBe('failed');
    expect(receipt.completion_evidence).toBe('native');
    expect(receipt.rows).toEqual([]);
  });

  it('query rejects a body with rows and no status', async () => {
    const http = mockHttp({
      post: () => ({ data: { rows: [{ n: 1 }] } }),
    });
    const api = createDataProductsApi(http);
    await expect(api.query('dp-1', 'SELECT 1')).rejects.toMatchObject({ code: 'missing_completion' });
  });

  it('export reads trace events without a checkpoint write', async () => {
    const calls: string[] = [];
    const http = {
      getDefaultHeader: () => 'instance-a',
      get: jest.fn(async (path: string) => {
        calls.push(path);
        if (path.startsWith('/dataproducts/')) return { data: DP };
        return { events: [{ eid: 'z/1', payload: { n: 1 } }] };
      }),
      post: jest.fn(),
      put: jest.fn(),
      delete: jest.fn(),
    } as unknown as LoxtepHttpClient;
    const api = createDataProductsApi(http);
    const result = await api.export_events('dp-1', { start: 'z/1', limit: 10 });
    expect(result.events).toEqual([{ eid: 'z/1', payload: { n: 1 } }]);
    expect(result.checkpoint_committed).toBe(false);
    expect(result.instance_id).toBe('instance-a');
    expect(calls.some(path => path.includes('/observe/trace/q-orders/events'))).toBe(true);
    expect(http.post).not.toHaveBeenCalled();
    await expect(api.export_events('dp-1', {})).rejects.toMatchObject({ code: 'start_required' });
  });

  it('export refuses to fetch when no instance header is set', async () => {
    const http = mockHttp({
      get: () => {
        throw new Error('should not fetch');
      },
    });
    const api = createDataProductsApi(http);
    await expect(api.export_events('dp-1', { start: 'z/1' })).rejects.toMatchObject({
      code: 'instance_required',
    });
    expect(http.get).not.toHaveBeenCalled();
  });

  it('export slices a full page and discloses inclusive overlap when the server has no cursor', async () => {
    const http = {
      getDefaultHeader: () => 'instance-a',
      get: jest.fn(async (path: string) => {
        if (path.startsWith('/dataproducts/')) return { data: DP };
        return { events: [{ eid: 'z/1' }, { eid: 'z/2' }, { eid: 'z/3' }] };
      }),
      post: jest.fn(),
    } as unknown as LoxtepHttpClient;
    const api = createDataProductsApi(http);
    const result = await api.export_events('dp-1', { from_beginning: true, limit: 2 });
    expect(result.start_sent).toBe('0');
    expect(result.events.map(event => (event as { eid?: string }).eid)).toEqual(['z/1', 'z/2']);
    expect(result.truncated).toBe(true);
    expect(result.truncation).toBe('client_limit');
    expect(result.server_cursor).toBeNull();
    expect(result.next_start).toBe('z/2');
    expect(result.next_start_semantics).toMatch(/inclusive/);
    expect(result.checkpoint_committed).toBe(false);
    expect(result.read_only).toBe(true);
    expect(http.post).not.toHaveBeenCalled();
  });

  it('iceberg rebuild posts the caller body and does not rewrite scope', async () => {
    const http = mockHttp({
      post: (path, body) => {
        expect(path).toBe('/dataproducts/dp-1/iceberg/rebuild');
        expect(body).toEqual({
          confirm: true,
          backfill_from: 'start',
          dry_run: true,
        });
        return { data: { job_id: 'job-1', status: 'dry_run', queue_name: 'q-orders' } };
      },
    });
    const api = createDataProductsApi(http);
    const result = await api.iceberg.rebuild('dp-1', {
      confirm: true,
      backfill_from: 'start',
      dry_run: true,
    });
    expect(result.job_id).toBe('job-1');
  });

  it('iceberg.set_history PUTs only history_enabled (the server merges the rest)', async () => {
    const http = mockHttp({
      put: (path, body) => {
        expect(path).toBe('/dataproducts/dp-1');
        expect(body).toEqual({
          metadata: { storage_indexing_preferences: { history_enabled: true } },
        });
        return { data: {} };
      },
    });
    const api = createDataProductsApi(http);
    await expect(api.iceberg.set_history('dp-1', true)).resolves.toEqual({
      data_product_id: 'dp-1',
      history_enabled: true,
    });
    expect(http.get).not.toHaveBeenCalled();
  });

  it('iceberg.set_history refuses off without confirm before any request', async () => {
    const http = mockHttp({});
    const api = createDataProductsApi(http);
    await expect(api.iceberg.set_history('dp-1', false)).rejects.toThrow(/confirm/);
    expect(http.put).not.toHaveBeenCalled();
  });

  it('iceberg.set_history off with confirm sends history_enabled: false', async () => {
    const http = mockHttp({
      put: (_path, body) => {
        expect(body).toEqual({
          metadata: { storage_indexing_preferences: { history_enabled: false } },
        });
        return {};
      },
    });
    const api = createDataProductsApi(http);
    await api.iceberg.set_history('dp-1', false, { confirm: true });
    expect(http.put).toHaveBeenCalledTimes(1);
  });

  it('iceberg.set_indexes PUTs only the settings passed', async () => {
    const http = mockHttp({
      put: (path, body) => {
        expect(path).toBe('/dataproducts/dp-1');
        expect(body).toEqual({
          metadata: {
            storage_indexing_preferences: { analytics_indexes_enabled: true, row_embeddings: null },
          },
        });
        return { data: {} };
      },
    });
    const api = createDataProductsApi(http);
    await expect(
      api.iceberg.set_indexes('dp-1', { analytics_indexes_enabled: true, row_embeddings: null }),
    ).resolves.toEqual({ data_product_id: 'dp-1', analytics_indexes_enabled: true, row_embeddings: null });
  });

  it('iceberg.set_indexes rejects an empty change and too many bloom columns', async () => {
    const http = mockHttp({});
    const api = createDataProductsApi(http);
    await expect(api.iceberg.set_indexes('dp-1', {})).rejects.toThrow(/at least one/);
    await expect(
      api.iceberg.set_indexes('dp-1', {
        bloom_filter_columns: Array.from({ length: 21 }, (_, i) => `c${i}`),
      }),
    ).rejects.toThrow(/at most 20/);
    expect(http.put).not.toHaveBeenCalled();
  });

  it('iceberg.trace builds the query and unwraps data', async () => {
    const trace = { data_product_id: 'dp-1', eid: 'z/2026/11/13/1-1', steps: [], stops: [{ depth: 0, reason: 'no_upstream' }] };
    const http = mockHttp({
      get: path => {
        expect(path).toBe('/dataproducts/dp-1/iceberg/trace?eid=z%2F2026%2F11%2F13%2F1-1&max_rows=10');
        return { success: true, data: trace };
      },
    });
    const api = createDataProductsApi(http);
    await expect(api.iceberg.trace('dp-1', 'z/2026/11/13/1-1', { max_rows: 10 })).resolves.toEqual(trace);
  });

  it('iceberg.trace rejects a non z/ eid before any request', async () => {
    const http = mockHttp({});
    const api = createDataProductsApi(http);
    await expect(api.iceberg.trace('dp-1', "z/1' OR 1=1")).rejects.toThrow(/z\//);
    await expect(api.iceberg.trace('dp-1', 'z/1', { max_hops: 11 })).rejects.toThrow(/max_hops/);
    await expect(api.iceberg.trace('dp-1', 'z/1', { max_rows: 1.5 })).rejects.toThrow(/max_rows/);
    expect(http.get).not.toHaveBeenCalled();
  });

  it('list_tables filters to data product id', async () => {
    const http = mockHttp({
      get: path => {
        expect(path).toBe('/dataproducts/warehouse/tables');
        return {
          data: {
            tables: [
              { name: 'orders', sql_name: 'bronze.orders', data_product_id: 'dp-1', medallion: 'bronze' },
              { name: 'other', data_product_id: 'dp-2' },
              { name: 'shared' },
            ],
          },
        };
      },
    });
    const api = createDataProductsApi(http);
    const result = await api.list_tables('dp-1');
    expect(result.items.map(i => i.name)).toEqual(['orders', 'shared']);
    expect(result.items[0]?.schema).toBe('bronze');
  });

  it('get_queue_info requires deps and returns empty when no queue', async () => {
    const apiNoDeps = createDataProductsApi(mockHttp({ get: () => ({ success: true, data: DP }) }));
    await expect(apiNoDeps.get_queue_info('dp-1')).rejects.toThrow(/requires queues API/);

    const get_queue_metadata = jest.fn(async () => ({
      queue_name: 'q-orders',
      checkpoints: [],
      readers: [],
      writers: [],
      stats: {},
    }));
    const http = mockHttp({
      get: () => ({
        success: true,
        data: { ...DP, deployment_bindings: undefined },
      }),
    });
    const api = createDataProductsApi(http, { get_queue_metadata, get_reader_checkpoint: jest.fn() });
    const empty = await api.get_queue_info('dp-1');
    expect(empty.queue_name).toBe('');
    expect(get_queue_metadata).not.toHaveBeenCalled();
  });

  it('get_queue_info delegates to queues when deployment_bindings.queue_name set', async () => {
    const get_queue_metadata = jest.fn(async () => ({
      queue_name: 'q-orders',
      checkpoints: [],
      readers: [],
      writers: [],
      stats: { depth: 3 },
    }));
    const http = mockHttp({ get: () => ({ success: true, data: DP }) });
    const api = createDataProductsApi(http, {
      get_queue_metadata,
      get_reader_checkpoint: jest.fn(),
    });
    const meta = await api.get_queue_info('dp-1');
    expect(get_queue_metadata).toHaveBeenCalledWith('q-orders');
    expect(meta.stats).toEqual({ depth: 3 });
  });

  it('get_reader_checkpoint throws without queue and delegates with queue', async () => {
    const get_reader_checkpoint = jest.fn(async () => ({
      queue_name: 'q-orders',
      bot_id: 'bot-1',
      checkpoint: 'eid-1',
    }));
    const apiNoDeps = createDataProductsApi(mockHttp({ get: () => ({ success: true, data: DP }) }));
    await expect(apiNoDeps.get_reader_checkpoint('dp-1', 'bot')).rejects.toThrow(/requires queues API/);

    const httpNoQ = mockHttp({
      get: () => ({ success: true, data: { ...DP, deployment_bindings: undefined } }),
    });
    const apiNoQ = createDataProductsApi(httpNoQ, {
      get_queue_metadata: jest.fn(),
      get_reader_checkpoint,
    });
    await expect(apiNoQ.get_reader_checkpoint('dp-1', 'bot')).rejects.toThrow(
      /deployment_bindings\.queue_name/
    );

    const http = mockHttp({ get: () => ({ success: true, data: DP }) });
    const api = createDataProductsApi(http, {
      get_queue_metadata: jest.fn(),
      get_reader_checkpoint,
    });
    await api.get_reader_checkpoint('dp-1', 'bot-1');
    expect(get_reader_checkpoint).toHaveBeenCalledWith('q-orders', 'bot-1');
  });

  it('create posts body and requires data', async () => {
    const http = mockHttp({
      post: (path, body) => {
        expect(path).toBe('/dataproducts');
        expect(body).toMatchObject({ name: 'orders' });
        return { success: true, data: DP };
      },
    });
    const api = createDataProductsApi(http);
    await expect(api.create({ name: 'orders' } as never)).resolves.toEqual(DP);

    const bad = mockHttp({ post: () => ({ success: true }) });
    await expect(
      createDataProductsApi(bad).create({ name: 'x' } as never)
    ).rejects.toThrow(/Invalid create/);
  });

  it('get_usage_map unwraps envelope or top-level nodes', async () => {
    const http = mockHttp({
      get: () => ({
        data: {
          nodes: [{ id: 'a', kind: 'source', name: 'A', fanout: 1 }],
          edges: [{ source: 'a', target: 'b', projection_spec_id: 'p1' }],
        },
      }),
    });
    const api = createDataProductsApi(http);
    const map = await api.get_usage_map();
    expect(map.nodes).toHaveLength(1);
    expect(map.edges).toHaveLength(1);

    const flat = mockHttp({
      get: () => ({ nodes: [], edges: [] }),
    });
    await expect(createDataProductsApi(flat).get_usage_map()).resolves.toEqual({
      nodes: [],
      edges: [],
    });
  });

  it('readiness and promote hit graph promotion routes', async () => {
    const http = mockHttp({
      get: path => {
        expect(path).toBe('/graph/promotions/dp-1/readiness');
        return {
          success: true,
          data: { promotable: true, progress_pct: 100, prerequisites: [] },
        };
      },
      post: (path, body) => {
        expect(path).toBe('/graph/promotions/dp-1/promote');
        expect(body).toEqual({ target_tier: 'silver' });
        return {
          success: true,
          data: { data_product_id: 'dp-1', target_tier: 'silver', status: 'promoted' },
        };
      },
    });
    const api = createDataProductsApi(http);
    await expect(api.readiness('dp-1')).resolves.toMatchObject({ promotable: true });
    await expect(api.promote('dp-1', 'silver')).resolves.toMatchObject({ status: 'promoted' });
  });

  it('invalidate_cache is a no-op without resolver and forwards with resolver', () => {
    const api = createDataProductsApi(mockHttp({}));
    expect(() => api.invalidate_cache()).not.toThrow();

    const invalidate = jest.fn();
    const withResolver = createDataProductsApi(mockHttp({}), {
      resolver: { invalidate } as never,
    });
    withResolver.invalidate_cache('dp-1');
    expect(invalidate).toHaveBeenCalledWith('dp-1');
  });

  it('stream() yields events via HTTP observe when stream bus is unset', async () => {
    const events = [
      { event_id: 'e1', payload: { a: 1 } },
      { event_id: 'e2', payload: { a: 2 } },
    ];
    let calls = 0;
    const http = mockHttp({
      get: path => {
        if (path.startsWith('/dataproducts/')) {
          return { success: true, data: DP };
        }
        calls += 1;
        expect(path).toContain('/observe/trace/q-orders/events');
        if (calls === 1) {
          return { events };
        }
        return { events: [] };
      },
    });
    const api = createDataProductsApi(http);
    const collected: unknown[] = [];
    for await (const ev of api.stream('dp-1', { batch_size: 10 })) {
      collected.push(ev);
    }
    expect(collected).toEqual(events);
  });

  it('stream() wraps 404 as NotFoundError', async () => {
    const http = mockHttp({
      get: () => {
        throw Object.assign(new Error('missing'), { status_code: 404 });
      },
    });
    const api = createDataProductsApi(http);
    await expect(async () => {
      for await (const _ of api.stream('missing')) {
        /* drain */
      }
    }).rejects.toThrow(/not found/i);
  });

  it('stream() requires bot_id when rsdk is configured', async () => {
    const http = mockHttp({ get: () => ({ success: true, data: DP }) });
    const api = createDataProductsApi(http, {
      get_queue_metadata: jest.fn(),
      get_reader_checkpoint: jest.fn(),
      rsdk: {} as never,
    });
    await expect(async () => {
      for await (const _ of api.stream('dp-1')) {
        /* drain */
      }
    }).rejects.toThrow(/bot_id is required/);
  });
});

describe('data_products.consumption_suggestions', () => {
  const base = '/dataproducts/dp-1/delivery/suggestions';
  const publicPath = '/dataproducts/dataproducts/dp-1/delivery/suggestions';

  it('requests, reads, and decides on the delivery suggestions routes', async () => {
    const posts: Array<[string, unknown]> = [];
    const http = mockHttp({
      get: path => {
        expect(path).toBe(base);
        return { data: { run_id: 'run-1', published_access_methods: ['event_stream'] } };
      },
      post: (path, body) => {
        posts.push([path, body]);
        return { data: { requested: true } };
      },
    });
    const api = createDataProductsApi(http).consumption_suggestions;
    expect(await api.request('dp-1')).toEqual({ requested: true });
    expect(await api.get('dp-1')).toMatchObject({ run_id: 'run-1' });
    await api.decide('dp-1', { run_id: 'run-1', suggestion_key: 'sql', action: 'accept' });
    expect(posts).toEqual([
      [base, {}],
      [`${base}/decide`, { run_id: 'run-1', suggestion_key: 'sql', action: 'accept' }],
    ]);
  });

  it('reaches the public delivery suggestions route exactly once', async () => {
    const http = mockHttp({
      get: () => ({ data: { run_id: 'run-1', published_access_methods: ['event_stream'] } }),
    });
    const api = createDataProductsApi(http).consumption_suggestions;
    await api.get('dp-1');
    const clientPath = (http.get as jest.Mock).mock.calls[0][0] as string;
    const url = buildPlatformRequestUrl('https://apidev.loxtep.io', clientPath);
    expect(url).toBe(`https://apidev.loxtep.io${publicPath}`);
    expect(url.split(publicPath).length - 1).toBe(1);
    expect(url).not.toContain('/dataproducts/dataproducts/dataproducts/');
  });

  it('requires a data product id', async () => {
    const api = createDataProductsApi(mockHttp({})).consumption_suggestions;
    await expect(api.request('')).rejects.toThrow(/id is required/);
  });
});
