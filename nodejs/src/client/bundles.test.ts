import { createBundlesApi } from './bundles.js';
import { semanticBundleFromExport, type SemanticBundle } from './bundles-types.js';
import { LoxtepError } from '../errors/base.js';
import type { LoxtepHttpClient } from '../http/client.js';

const ORG = '11111111-1111-4111-8111-111111111111';

function thesaurusArtifact(artifactId: string, term: string): SemanticBundle['artifacts'][number] {
  return {
    envelope: {
      artifact_id: artifactId,
      organization_id: ORG,
      version: '1.0.0',
    },
    artifactType: 'thesaurus_entry',
    payload: {
      term,
      canonical_key: term.toLowerCase(),
      status: 'approved',
      scope: 'global',
    },
  };
}

function bundle(artifacts: SemanticBundle['artifacts']): SemanticBundle {
  return {
    bundle_version: '1.0.0',
    organization_id: ORG,
    artifacts,
  };
}

describe('createBundlesApi', () => {
  it('import POSTs /semantic-layer/bundles/import and unwraps result', async () => {
    let capturedPath: string | null = null;
    let capturedBody: unknown = null;
    const http = {
      post: async (path: string, body: unknown) => {
        capturedPath = path;
        capturedBody = body;
        return {
          success: true as const,
          data: {
            dry_run: false,
            applied_count: 2,
            skipped_count: 0,
            errors: [],
            applied: [
              { artifact_id: 'a1', artifact_type: 'thesaurus_entry', action: 'created' },
              { artifact_id: 'a2', artifact_type: 'canonical_schema', action: 'created' },
            ],
          },
        };
      },
    } as unknown as LoxtepHttpClient;

    const api = createBundlesApi(http);
    const result = await api.import({
      bundle: bundle([
        thesaurusArtifact('a1', 'Customer'),
        {
          envelope: { artifact_id: 'a2', organization_id: ORG, version: '1.0.0' },
          artifactType: 'canonical_schema',
          payload: { name: 'Order', field_definitions: [] },
        },
      ]),
    });

    expect(capturedPath).toBe('/semantic-layer/bundles/import');
    expect(capturedBody).toMatchObject({ dry_run: false });
    expect(result.applied_count).toBe(2);
    expect(result.skipped_count).toBe(0);
    expect(result.partial).toBeUndefined();
  });

  it('import surfaces skipped/errors as partial', async () => {
    const http = {
      post: async () => ({
        success: true as const,
        data: {
          dry_run: false,
          applied_count: 1,
          skipped_count: 1,
          errors: [
            {
              artifact_id: 'type1',
              artifact_type: 'ontology_concept',
              message: 'unsupported',
            },
          ],
          applied: [{ artifact_id: 'a1', artifact_type: 'thesaurus_entry', action: 'created' }],
        },
      }),
    } as unknown as LoxtepHttpClient;

    const api = createBundlesApi(http);
    const result = await api.import({
      bundle: bundle([thesaurusArtifact('a1', 'Customer')]),
    });

    expect(result.skipped_count).toBe(1);
    expect(result.errors).toHaveLength(1);
    expect(result.partial).toBe(true);
  });

  it('import returns result from 422 LoxtepError details when present', async () => {
    const http = {
      post: async () => {
        throw new LoxtepError('Partial import', {
          code: 'VALIDATION_ERROR',
          status_code: 422,
          details: {
            dry_run: false,
            applied_count: 0,
            skipped_count: 1,
            errors: [
              {
                artifact_id: 'x',
                artifact_type: 'ontology_concept',
                message: 'skipped',
              },
            ],
            applied: [],
          },
        });
      },
    } as unknown as LoxtepHttpClient;

    const api = createBundlesApi(http);
    const result = await api.import({
      bundle: bundle([thesaurusArtifact('x', 'Order')]),
    });

    expect(result.partial).toBe(true);
    expect(result.status_code).toBe(422);
    expect(result.skipped_count).toBe(1);
    expect(result.errors[0]?.message).toBe('skipped');
  });

  it('import requires bundle', async () => {
    const http = { post: async () => ({}) } as unknown as LoxtepHttpClient;
    const api = createBundlesApi(http);
    await expect(api.import({} as never)).rejects.toThrow(/bundle is required/);
  });

  it('dry-run round trip posts the export envelope and refuses flat artifact ids', async () => {
    const refusing = createBundlesApi({
      post: async () => {
        throw new Error('flat bundle must not be posted');
      },
    } as unknown as LoxtepHttpClient);

    await expect(
      refusing.import({
        bundle: {
          bundle_version: '1.0.0',
          artifacts: [
            {
              artifact_id: 'term-customer',
              artifact_type: 'thesaurus_entry',
              payload: { term: 'Customer', canonical_key: 'customer' },
            },
          ],
        } as unknown as SemanticBundle,
        dry_run: true,
        activation: 'stage',
      })
    ).rejects.toThrow('bundle.organization_id expected string');

    await expect(
      refusing.import({
        bundle: {
          bundle_version: '1.0.0',
          organization_id: ORG,
          artifacts: [
            {
              artifact_id: 'term-customer',
              artifact_type: 'thesaurus_entry',
              payload: { term: 'Customer', canonical_key: 'customer' },
            },
          ],
        } as unknown as SemanticBundle,
        dry_run: true,
        activation: 'stage',
      })
    ).rejects.toThrow('bundle.artifacts[0].envelope expected object');

    const exportedBundle = bundle([thesaurusArtifact('term-customer', 'Customer')]);
    let posted: unknown = null;
    const http = {
      get: async () => ({
        success: true as const,
        data: {
          ...exportedBundle,
          completeness: {
            page_size: 2000,
            truncated: false,
            artifact_counts: { thesaurus_entry: 1 },
            limits_hit: [],
          },
        },
      }),
      post: async (_path: string, body: unknown) => {
        posted = body;
        return {
          success: true as const,
          data: {
            dry_run: true,
            activation: 'stage',
            applied_count: 0,
            skipped_count: 0,
            errors: [],
            applied: [],
            loss_report: [],
            plan: { entries: [] },
          },
        };
      },
    } as unknown as LoxtepHttpClient;

    const api = createBundlesApi(http);
    const exported = await api.export({ include_thesaurus: true });
    const roundTrip: SemanticBundle = semanticBundleFromExport(exported);
    expect(roundTrip.organization_id).toBe(ORG);
    expect(roundTrip.artifacts[0]?.artifactType).toBe('thesaurus_entry');
    expect(roundTrip.artifacts[0]?.envelope.artifact_id).toBe('term-customer');
    expect('artifact_id' in roundTrip.artifacts[0]!).toBe(false);

    const result = await api.import({
      bundle: roundTrip,
      dry_run: true,
      activation: 'stage',
    });

    expect(posted).toEqual({
      bundle: roundTrip,
      dry_run: true,
      activation: 'stage',
    });
    expect(result.dry_run).toBe(true);
    expect(result.activation).toBe('stage');
  });
});
