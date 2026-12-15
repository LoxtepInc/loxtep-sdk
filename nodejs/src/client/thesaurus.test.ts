import { createThesaurusApi } from './thesaurus.js';
import type { LoxtepHttpClient } from '../http/client.js';
import type { ThesaurusTerm } from './thesaurus-types.js';

const TERM: ThesaurusTerm = {
  term_id: 't1',
  organization_id: 'org1',
  canonical_key: 'order_id',
  scheme: 'field',
  precedence: 100,
  aliases: [{ system: 'shopify', path: 'order.id' }, { path: 'OrderId' }],
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
};

describe('createThesaurusApi', () => {
  it('list_terms GETs org thesaurus and returns terms', async () => {
    let capturedPath: string | null = null;
    const http = {
      get: async (path: string) => {
        capturedPath = path;
        return { success: true as const, data: { terms: [TERM] } };
      },
    } as unknown as LoxtepHttpClient;

    const api = createThesaurusApi(http, 'org1');
    const terms = await api.list_terms();

    expect(capturedPath).toBe('/graph/organizations/org1/thesaurus');
    expect(terms).toEqual([TERM]);
  });

  it('list_terms prefers explicit orgId over client default', async () => {
    let capturedPath: string | null = null;
    const http = {
      get: async (path: string) => {
        capturedPath = path;
        return { success: true as const, data: { terms: [] } };
      },
    } as unknown as LoxtepHttpClient;

    const api = createThesaurusApi(http, 'default-org');
    await api.list_terms('override-org');
    expect(capturedPath).toBe('/graph/organizations/override-org/thesaurus');
  });

  it('list_terms returns [] when response has no terms', async () => {
    const http = {
      get: async () => ({ success: true as const, data: {} }),
    } as unknown as LoxtepHttpClient;

    const api = createThesaurusApi(http, 'org1');
    await expect(api.list_terms()).resolves.toEqual([]);
  });

  it('list_terms throws when organization_id is missing', async () => {
    const http = { get: async () => ({}) } as unknown as LoxtepHttpClient;
    const api = createThesaurusApi(http);
    await expect(api.list_terms()).rejects.toThrow(/organization_id required/);
  });

  it('get_term GETs term by id', async () => {
    let capturedPath: string | null = null;
    const http = {
      get: async (path: string) => {
        capturedPath = path;
        return { success: true as const, data: TERM };
      },
    } as unknown as LoxtepHttpClient;

    const api = createThesaurusApi(http, 'org1');
    const term = await api.get_term('t1');
    expect(capturedPath).toBe('/graph/organizations/org1/thesaurus/t1');
    expect(term).toEqual(TERM);
  });

  it('create_term POSTs body with defaults', async () => {
    let capturedPath: string | null = null;
    let capturedBody: unknown = null;
    const http = {
      post: async (path: string, body: unknown) => {
        capturedPath = path;
        capturedBody = body;
        return { success: true as const, data: TERM };
      },
    } as unknown as LoxtepHttpClient;

    const api = createThesaurusApi(http, 'org1');
    await api.create_term({
      canonical_key: 'order_id',
      aliases: [{ path: 'order.id' }],
    });

    expect(capturedPath).toBe('/graph/organizations/org1/thesaurus');
    expect(capturedBody).toMatchObject({
      canonical_key: 'order_id',
      scheme: 'field',
      precedence: 100,
      aliases: [{ path: 'order.id' }],
    });
  });

  it('update_term PUTs partial fields', async () => {
    let capturedPath: string | null = null;
    let capturedBody: unknown = null;
    const http = {
      put: async (path: string, body: unknown) => {
        capturedPath = path;
        capturedBody = body;
        return { success: true as const, data: TERM };
      },
    } as unknown as LoxtepHttpClient;

    const api = createThesaurusApi(http, 'org1');
    await api.update_term('t1', { definition: 'Order identifier' });
    expect(capturedPath).toBe('/graph/organizations/org1/thesaurus/t1');
    expect(capturedBody).toEqual({ definition: 'Order identifier' });
  });

  it('delete_term DELETEs and returns warnings', async () => {
    let capturedPath: string | null = null;
    const http = {
      delete: async (path: string) => {
        capturedPath = path;
        return { success: true as const, data: TERM, warnings: ['referenced'] };
      },
    } as unknown as LoxtepHttpClient;

    const api = createThesaurusApi(http, 'org1');
    const result = await api.delete_term('t1');
    expect(capturedPath).toBe('/graph/organizations/org1/thesaurus/t1');
    expect(result.term).toEqual(TERM);
    expect(result.warnings).toEqual(['referenced']);
  });

  it('sync_vocabulary POSTs to /sync', async () => {
    let capturedPath: string | null = null;
    let capturedBody: unknown = null;
    const syncResult = {
      created: { count: 1, term_ids: ['t1'] },
      updated: { count: 0, term_ids: [] },
      tombstoned: { count: 0, term_ids: [] },
      unchanged: { count: 0 },
      conflicts: [],
      dry_run: true,
    };
    const http = {
      post: async (path: string, body: unknown) => {
        capturedPath = path;
        capturedBody = body;
        return { success: true as const, data: syncResult };
      },
    } as unknown as LoxtepHttpClient;

    const api = createThesaurusApi(http, 'org1');
    const result = await api.sync_vocabulary({
      domain: 'orders',
      mode: 'additive_only',
      dry_run: true,
      terms: [{ canonical_key: 'order_id', scheme: 'field' }],
    });

    expect(capturedPath).toBe('/graph/organizations/org1/thesaurus/sync');
    expect(capturedBody).toMatchObject({
      domain: 'orders',
      mode: 'additive_only',
      dry_run: true,
    });
    expect(result).toEqual(syncResult);
  });

  it('create_enterprise_override POSTs is_override true', async () => {
    let capturedBody: unknown = null;
    const http = {
      post: async (_path: string, body: unknown) => {
        capturedBody = body;
        return { success: true as const, data: { ...TERM, is_override: true } };
      },
    } as unknown as LoxtepHttpClient;

    const api = createThesaurusApi(http, 'org1');
    await api.create_enterprise_override({
      canonical_key: 'order_id',
      enterprise_definition: 'Org-specific order id',
      divergence_reason: 'Different from pack',
    });

    expect(capturedBody).toMatchObject({
      canonical_key: 'order_id',
      is_override: true,
      enterprise_definition: 'Org-specific order id',
      divergence_reason: 'Different from pack',
      override_source: 'manual',
    });
  });

  it('resolve_canonical_key returns the single server match', async () => {
    let capturedPath = '';
    const http = {
      get: async (path: string) => {
        capturedPath = path;
        return {
          success: true as const,
          data: { ambiguous: false, terms: [TERM] },
        };
      },
    } as unknown as LoxtepHttpClient;

    const api = createThesaurusApi(http, 'org1');
    await expect(api.resolve_canonical_key('ORDER_ID')).resolves.toBe('order_id');
    expect(capturedPath).toBe('/graph/organizations/org1/thesaurus?resolve=ORDER_ID');
  });

  it('resolve_canonical_key matches alias path', async () => {
    const paths: string[] = [];
    const http = {
      get: async (path: string) => {
        paths.push(path);
        return {
          success: true as const,
          data: { ambiguous: false, terms: [TERM] },
        };
      },
    } as unknown as LoxtepHttpClient;

    const api = createThesaurusApi(http, 'org1');
    await expect(api.resolve_canonical_key('order.id')).resolves.toBe('order_id');
    await expect(api.resolve_canonical_key('orderid')).resolves.toBe('order_id');
    expect(paths).toEqual([
      '/graph/organizations/org1/thesaurus?resolve=order.id',
      '/graph/organizations/org1/thesaurus?resolve=orderid',
    ]);
  });

  it('resolve_canonical_key returns null when unknown', async () => {
    let capturedPath = '';
    const http = {
      get: async (path: string) => {
        capturedPath = path;
        return {
          success: true as const,
          data: { ambiguous: false, terms: [] },
        };
      },
    } as unknown as LoxtepHttpClient;

    const api = createThesaurusApi(http, 'org1');
    await expect(api.resolve_canonical_key('unknown')).resolves.toBeNull();
    expect(capturedPath).toBe('/graph/organizations/org1/thesaurus?resolve=unknown');
  });

  it('resolve_canonical_key throws without org', async () => {
    const http = { get: async () => ({}) } as unknown as LoxtepHttpClient;
    const api = createThesaurusApi(http);
    await expect(api.resolve_canonical_key('x')).rejects.toThrow(/organization_id required/);
  });

  it('resolve_canonical_key asks the server which terms match', async () => {
    let capturedPath = '';
    const http = {
      get: async (path: string) => {
        capturedPath = path;
        return {
          success: true as const,
          data: { ambiguous: false, terms: [TERM] },
        };
      },
    } as unknown as LoxtepHttpClient;

    const api = createThesaurusApi(http, 'org1');
    await expect(api.resolve_canonical_key('order.id')).resolves.toBe('order_id');
    expect(capturedPath).toBe(
      '/graph/organizations/org1/thesaurus?resolve=order.id'
    );
  });

  it('resolve_canonical_key throws when several equal-precedence terms match', async () => {
    const terms = [
      {
        ...TERM,
        term_id: 't1',
        canonical_key: 'crm.status',
        term_uri: 'urn:crm:status',
        precedence: 100,
        aliases: [{ system: 'crm', path: 'status' }],
      },
      {
        ...TERM,
        term_id: 't2',
        canonical_key: 'billing.status',
        term_uri: 'urn:billing:status',
        precedence: 100,
        aliases: [{ system: 'billing', path: 'status' }],
      },
    ];
    const http = {
      get: async () => ({
        success: true as const,
        data: { ambiguous: true, terms },
      }),
    } as unknown as LoxtepHttpClient;

    const api = createThesaurusApi(http, 'org1');
    await expect(api.resolve_canonical_key('status')).rejects.toMatchObject({
      name: 'AmbiguousCanonicalKeyError',
      code: 'AMBIGUOUS_CANONICAL_KEY',
      details: {
        key_or_alias: 'status',
        match_count: 2,
        candidates: [
          {
            canonical_key: 'crm.status',
            term_id: 't1',
            term_uri: 'urn:crm:status',
            precedence: 100,
          },
          {
            canonical_key: 'billing.status',
            term_id: 't2',
            term_uri: 'urn:billing:status',
            precedence: 100,
          },
        ],
      },
    });
  });

  it('resolve_canonical_key rejects a blank key before calling the server', async () => {
    let called = false;
    const http = {
      get: async () => {
        called = true;
        return { success: true as const, data: { terms: [] } };
      },
    } as unknown as LoxtepHttpClient;

    const api = createThesaurusApi(http, 'org1');
    await expect(api.resolve_canonical_key('')).rejects.toThrow(/key_or_alias is required/);
    expect(called).toBe(false);
  });

  it('resolve_canonical_key rejects a body that omits terms', async () => {
    const http = {
      get: async () => ({ success: true as const, data: { ambiguous: false } }),
    } as unknown as LoxtepHttpClient;

    const api = createThesaurusApi(http, 'org1');
    await expect(api.resolve_canonical_key('status')).rejects.toMatchObject({
      name: 'LoxtepError',
      code: 'THESAURUS_RESOLVE_RESPONSE_INVALID',
    });
  });

  it('resolve_canonical_key rejects an unambiguous flag with several terms', async () => {
    const http = {
      get: async () => ({
        success: true as const,
        data: {
          ambiguous: false,
          terms: [TERM, { ...TERM, term_id: 't2', canonical_key: 'other_id' }],
        },
      }),
    } as unknown as LoxtepHttpClient;

    const api = createThesaurusApi(http, 'org1');
    await expect(api.resolve_canonical_key('status')).rejects.toMatchObject({
      code: 'THESAURUS_RESOLVE_RESPONSE_INVALID',
    });
  });

  it('resolve_canonical_key rejects a candidate that omits canonical_key', async () => {
    const http = {
      get: async () => ({
        success: true as const,
        data: {
          ambiguous: false,
          terms: [{ term_id: 't1', term_uri: null, precedence: 100 }],
        },
      }),
    } as unknown as LoxtepHttpClient;

    const api = createThesaurusApi(http, 'org1');
    await expect(api.resolve_canonical_key_matches('status')).rejects.toMatchObject({
      code: 'THESAURUS_RESOLVE_RESPONSE_INVALID',
    });
  });

  it('resolve_canonical_key_matches reports cardinality and every candidate', async () => {
    const terms = [
      {
        ...TERM,
        term_id: 't1',
        canonical_key: 'crm.status',
        term_uri: 'urn:crm:status',
        precedence: 100,
        aliases: [{ path: 'status' }],
      },
      {
        ...TERM,
        term_id: 't2',
        canonical_key: 'billing.status',
        term_uri: 'urn:billing:status',
        precedence: 100,
        aliases: [{ path: 'status' }],
      },
    ];
    const http = {
      get: async () => ({
        success: true as const,
        data: { ambiguous: true, terms },
      }),
    } as unknown as LoxtepHttpClient;

    const api = createThesaurusApi(http, 'org1');
    await expect(api.resolve_canonical_key_matches('status')).resolves.toEqual({
      ambiguous: true,
      match_count: 2,
      canonical_key: null,
      candidates: [
        {
          canonical_key: 'crm.status',
          term_id: 't1',
          term_uri: 'urn:crm:status',
          precedence: 100,
        },
        {
          canonical_key: 'billing.status',
          term_id: 't2',
          term_uri: 'urn:billing:status',
          precedence: 100,
        },
      ],
    });
  });

  it('append_synonym POSTs synonym body with default precedence', async () => {
    let capturedPath: string | null = null;
    let capturedBody: unknown = null;
    const http = {
      post: async (path: string, body: unknown) => {
        capturedPath = path;
        capturedBody = body;
        return { success: true as const, data: TERM };
      },
    } as unknown as LoxtepHttpClient;

    const api = createThesaurusApi(http, 'org1');
    const result = await api.append_synonym('order_id', 'order.number', {
      system: 'netsuite',
    });

    expect(capturedPath).toBe('/graph/organizations/org1/thesaurus/synonyms');
    expect(capturedBody).toEqual({
      canonical_key: 'order_id',
      alias_path: 'order.number',
      system: 'netsuite',
      precedence: 100,
    });
    expect(result).toEqual(TERM);
  });

  it('append_synonym honors precedence and options.orgId', async () => {
    let capturedPath: string | null = null;
    let capturedBody: unknown = null;
    const http = {
      post: async (path: string, body: unknown) => {
        capturedPath = path;
        capturedBody = body;
        return { success: true as const, data: TERM };
      },
    } as unknown as LoxtepHttpClient;

    const api = createThesaurusApi(http);
    await api.append_synonym('order_id', 'oid', {
      precedence: 10,
      orgId: 'org-x',
    });

    expect(capturedPath).toBe('/graph/organizations/org-x/thesaurus/synonyms');
    expect(capturedBody).toMatchObject({ precedence: 10 });
  });

  it('append_synonym throws without org', async () => {
    const http = { post: async () => ({}) } as unknown as LoxtepHttpClient;
    const api = createThesaurusApi(http);
    await expect(api.append_synonym('k', 'a')).rejects.toThrow(/organization_id required/);
  });
});
