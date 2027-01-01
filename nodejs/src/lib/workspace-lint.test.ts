/**
 * Regression tests for offline workspace lint (trigger types, entity ID indexing,
 * upstream references, wrong-type / missing refs).
 */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import {
  isDataProductTriggerConnection,
  isSdkInputConnection,
  lintLocalPackage,
  primaryEntityId,
} from './workspace-lint.js';
import { EntityType } from './entity-json-schemas/index.js';

const ORG = '11111111-1111-4111-8111-111111111111';
const PROJECT = '22222222-2222-4222-8222-222222222222';
const DOMAIN = '33333333-3333-4333-8333-333333333333';
const WF = '44444444-4444-4444-8444-444444444444';
const CONN = '55555555-5555-4555-8555-555555555555';
const XF = '66666666-6666-4666-8666-666666666666';
const DP = '77777777-7777-4777-8777-777777777777';
const VAL = '88888888-8888-4888-8888-888888888888';
const CONNECTOR = '99999999-9999-4999-8999-999999999999';
const NOW = '2026-08-04T12:00:00.000Z';
const TEMPLATE = '00000000-0000-4000-8000-0000000000a1';

function writeJson(root: string, rel: string, data: Record<string, unknown>): void {
  const full = join(root, rel);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, JSON.stringify(data, null, 2));
}

function baseWorkflow(): Record<string, unknown> {
  return {
    workflow_id: WF,
    organization_id: ORG,
    project_id: PROJECT,
    name: 'Enrichment flow',
    template_id: TEMPLATE,
    workflow_type: 'enrichment',
    domain_id: DOMAIN,
    status: 'active',
    configuration: {},
    metadata: {},
    created_at: NOW,
    updated_at: NOW,
  };
}

function triggerConnection(type: string): Record<string, unknown> {
  return {
    connection_id: CONN,
    organization_id: ORG,
    project_id: PROJECT,
    workflow_id: WF,
    key: 'data-product-trigger',
    name: 'From upstream DP',
    type,
    status: 'active',
    configuration: {
      source_data_product_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    },
    created_at: NOW,
    updated_at: NOW,
  };
}

function transformation(): Record<string, unknown> {
  return {
    transformation_id: XF,
    organization_id: ORG,
    project_id: PROJECT,
    workflow_id: WF,
    name: 'select-fields',
    upstream_entity_id: CONN,
    upstream_entity_type: 'connections',
    transform_type: 'select_fields',
    operation_config: { fields: ['id', 'name'] },
    created_at: NOW,
    updated_at: NOW,
  };
}

function dataProduct(upstreamId: string, upstreamType: string): Record<string, unknown> {
  return {
    data_product_id: DP,
    organization_id: ORG,
    workflow_id: WF,
    domain_id: DOMAIN,
    name: 'enriched-events',
    status: 'draft',
    upstream_entity_id: upstreamId,
    upstream_entity_type: upstreamType,
    governance: {
      classification: 'internal',
      pii_fields: [],
      compliance_requirements: [],
      tags: [],
    },
    metadata: { kind: 'consumer', project_id: PROJECT },
    created_at: NOW,
    updated_at: NOW,
  };
}

describe('isDataProductTriggerConnection', () => {
  it('accepts canonical hyphen spelling', () => {
    expect(isDataProductTriggerConnection({ type: 'data-product-trigger' })).toBe(true);
  });

  it('rejects legacy underscore spelling', () => {
    expect(isDataProductTriggerConnection({ type: 'data_product_trigger' })).toBe(false);
  });

  it('accepts connector_type when type is absent', () => {
    expect(isDataProductTriggerConnection({ connector_type: 'data-product-trigger' })).toBe(true);
  });

  it('rejects other connector types', () => {
    expect(isDataProductTriggerConnection({ type: 'webhook' })).toBe(false);
  });
});

describe('isSdkInputConnection', () => {
  it('accepts type sdk', () => {
    expect(isSdkInputConnection({ type: 'sdk' })).toBe(true);
  });

  it('accepts connector_type sdk when type is absent', () => {
    expect(isSdkInputConnection({ connector_type: 'sdk' })).toBe(true);
  });

  it('uses type when both type and connector_type are set', () => {
    expect(isSdkInputConnection({ type: 'webhook', connector_type: 'sdk' })).toBe(false);
  });
});

describe('primaryEntityId', () => {
  it('uses transformation_id even when workflow_id is present', () => {
    expect(
      primaryEntityId({
        entityType: EntityType.TRANSFORMATION,
        data: { transformation_id: XF, workflow_id: WF },
      })
    ).toBe(XF);
  });

  it('uses validation_id even when workflow_id is present', () => {
    expect(
      primaryEntityId({
        entityType: EntityType.VALIDATION,
        data: { validation_id: VAL, workflow_id: WF },
      })
    ).toBe(VAL);
  });

  it('uses connection_id even when connector_id is present', () => {
    expect(
      primaryEntityId({
        entityType: EntityType.CONNECTION,
        data: { connection_id: CONN, connector_id: CONNECTOR, workflow_id: WF },
      })
    ).toBe(CONN);
  });
});

describe('lintLocalPackage trigger + upstream regressions', () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'loxtep-ws-lint-'));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  function writeEnrichmentPackage(triggerType: string): void {
    writeJson(dir, `workflows/${WF}/workflow.json`, baseWorkflow());
    writeJson(dir, `workflows/${WF}/connections/${CONN}.json`, triggerConnection(triggerType));
    writeJson(dir, `workflows/${WF}/transformations/${XF}.json`, transformation());
    writeJson(dir, `workflows/${WF}/data-products/${DP}.json`, dataProduct(XF, 'transformations'));
  }

  it('passes for data-product-trigger without connector_id when upstream transform exists', () => {
    writeEnrichmentPackage('data-product-trigger');
    const result = lintLocalPackage({ projectDir: dir, workflow_id: WF });
    expect(result.ok).toBe(true);
    expect(result.issues).toEqual([]);
  });

  it('accepts transformation runtime_settings.timeout_threshold 0.65', () => {
    writeEnrichmentPackage('data-product-trigger');
    writeJson(dir, `workflows/${WF}/transformations/${XF}.json`, {
      ...transformation(),
      runtime_settings: { timeout_threshold: 0.65 },
    });
    const result = lintLocalPackage({ projectDir: dir, workflow_id: WF });
    expect(result.issues).toEqual([]);
    expect(result.ok).toBe(true);
  });

  it.each([
    { mode: 'fanout', instances: 2, key: 'mongodb_document_id' },
    { mode: 'partitioning', partition_count: 2, key: 'mongodb_document_id' },
  ])('CLI lint accepts canonical execution configuration and rejects internal indexes: %j', execution => {
    writeEnrichmentPackage('data-product-trigger');
    const connection = { ...triggerConnection('mongodb-source'), connector_id: CONNECTOR, configuration: { cdc_stage: 'lookup', lookup_batch_size: 1600 }, ingestion_config: { runtime_memory_mb: 2048 }, execution };
    writeJson(dir, `workflows/${WF}/connections/${CONN}.json`, connection);
    expect(lintLocalPackage({ projectDir: dir, workflow_id: WF }).issues).toEqual([]);
    writeJson(dir, `workflows/${WF}/connections/${CONN}.json`, { ...connection, execution: { ...execution, worker_index: 0 } });
    expect(lintLocalPackage({ projectDir: dir, workflow_id: WF }).ok).toBe(false);
  });

  it('fails for legacy data_product_trigger spelling', () => {
    writeEnrichmentPackage('data_product_trigger');
    const result = lintLocalPackage({ projectDir: dir, workflow_id: WF });
    expect(result.ok).toBe(false);
    expect(
      result.issues.some(
        i =>
          i.message.includes('data-product-trigger') &&
          i.message.includes('data_product_trigger')
      )
    ).toBe(true);
  });

  it('indexes entities that also carry parent workflow_id / connector_id', () => {
    writeJson(dir, `workflows/${WF}/workflow.json`, baseWorkflow());
    writeJson(dir, `workflows/${WF}/connections/${CONN}.json`, {
      ...triggerConnection('data-product-trigger'),
      // parent/reference IDs must not steal the entity's own index key
      connector_id: CONNECTOR,
    });
    writeJson(dir, `workflows/${WF}/transformations/${XF}.json`, transformation());
    writeJson(dir, `workflows/${WF}/validations/${VAL}.json`, {
      validation_id: VAL,
      organization_id: ORG,
      project_id: PROJECT,
      workflow_id: WF,
      name: 'require-id',
      upstream_entity_id: XF,
      upstream_entity_type: 'transformations',
      validation_type: 'schema',
      rules: { schema: { type: 'object' } },
      severity: 'error',
      created_at: NOW,
      updated_at: NOW,
    });
    writeJson(dir, `workflows/${WF}/data-products/${DP}.json`, dataProduct(VAL, 'validations'));

    const result = lintLocalPackage({ projectDir: dir, workflow_id: WF });
    // connector_id present on trigger is fine; trigger still exempt from local connectors/ check
    // but when connectors/ is empty and connector_id is set, no local lookup error.
    expect(result.issues.filter(i => i.message.includes('upstream_entity_id'))).toEqual([]);
    expect(result.ok).toBe(true);
  });

  it('fails when upstream transformation is genuinely missing', () => {
    writeJson(dir, `workflows/${WF}/workflow.json`, baseWorkflow());
    writeJson(dir, `workflows/${WF}/connections/${CONN}.json`, triggerConnection('data-product-trigger'));
    writeJson(
      dir,
      `workflows/${WF}/data-products/${DP}.json`,
      dataProduct('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'transformations')
    );

    const result = lintLocalPackage({ projectDir: dir, workflow_id: WF });
    expect(result.ok).toBe(false);
    expect(
      result.issues.some(
        i =>
          i.message.includes('upstream_entity_id') &&
          i.message.includes('not found as transformations')
      )
    ).toBe(true);
  });

  it('fails when upstream_entity_type does not match the referenced entity', () => {
    writeEnrichmentPackage('data-product-trigger');
    writeJson(
      dir,
      `workflows/${WF}/data-products/${DP}.json`,
      dataProduct(CONN, 'transformations')
    );

    const result = lintLocalPackage({ projectDir: dir, workflow_id: WF });
    expect(result.ok).toBe(false);
    expect(
      result.issues.some(
        i =>
          i.message.includes('is a connections entity') &&
          i.message.includes('upstream_entity_type is "transformations"')
      )
    ).toBe(true);
  });

  it('still requires connector_id for non-trigger connections', () => {
    writeJson(dir, `workflows/${WF}/workflow.json`, baseWorkflow());
    writeJson(dir, `workflows/${WF}/connections/${CONN}.json`, {
      connection_id: CONN,
      organization_id: ORG,
      project_id: PROJECT,
      workflow_id: WF,
      key: 'webhook-source',
      name: 'Webhook',
      type: 'webhook',
      status: 'active',
      created_at: NOW,
      updated_at: NOW,
    });
    writeJson(dir, `workflows/${WF}/data-products/${DP}.json`, dataProduct(CONN, 'connections'));

    const result = lintLocalPackage({ projectDir: dir, workflow_id: WF });
    expect(result.ok).toBe(false);
    expect(result.issues.some(i => i.message.includes('missing connector_id'))).toBe(true);
  });

  it('accepts declared bindings[] without scalar connector_id', () => {
    writeJson(dir, `workflows/${WF}/workflow.json`, {
      ...baseWorkflow(),
      workflow_type: 'ingestion',
      name: 'Bound ingest',
    });
    writeJson(dir, `workflows/${WF}/connections/${CONN}.json`, {
      connection_id: CONN,
      organization_id: ORG,
      project_id: PROJECT,
      workflow_id: WF,
      key: 'orders-mongo',
      name: 'Orders Mongo',
      type: 'mongodb',
      status: 'active',
      bindings: [
        { environment_key: 'stage', connector_id: CONNECTOR },
        { environment_key: 'prod', connector_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01' },
      ],
      created_at: NOW,
      updated_at: NOW,
    });
    writeJson(dir, `workflows/${WF}/data-products/${DP}.json`, dataProduct(CONN, 'connections'));
    const result = lintLocalPackage({ projectDir: dir, workflow_id: WF });
    expect(result.issues.filter(i => i.message.includes('missing connector_id'))).toEqual([]);
    expect(result.ok).toBe(true);
  });

  it('fails multi-env bindings missing prod', () => {
    writeJson(dir, `workflows/${WF}/workflow.json`, {
      ...baseWorkflow(),
      workflow_type: 'ingestion',
      name: 'Stage only',
    });
    writeJson(dir, `workflows/${WF}/connections/${CONN}.json`, {
      connection_id: CONN,
      organization_id: ORG,
      project_id: PROJECT,
      workflow_id: WF,
      key: 'orders-mongo',
      name: 'Orders Mongo',
      type: 'mongodb',
      status: 'active',
      bindings: [
        { environment_key: 'stage', connector_id: CONNECTOR },
        { environment_key: 'dev', connector_id: CONNECTOR },
      ],
      created_at: NOW,
      updated_at: NOW,
    });
    writeJson(dir, `workflows/${WF}/data-products/${DP}.json`, dataProduct(CONN, 'connections'));
    const result = lintLocalPackage({ projectDir: dir, workflow_id: WF });
    expect(result.ok).toBe(false);
    expect(result.issues.some(i => i.message.includes('missing environment_key "prod"'))).toBe(
      true
    );
  });

  it('passes for type sdk without connector_id', () => {
    writeJson(dir, `workflows/${WF}/workflow.json`, {
      ...baseWorkflow(),
      workflow_type: 'ingestion',
      name: 'SDK input flow',
    });
    writeJson(dir, `workflows/${WF}/connections/${CONN}.json`, {
      connection_id: CONN,
      organization_id: ORG,
      project_id: PROJECT,
      workflow_id: WF,
      key: 'synthetic-input',
      name: 'Synthetic Agent Execution fixtures',
      type: 'sdk',
      status: 'inactive',
      configuration: {
        sdk_type: 'nodejs',
        event_type: 'test.agent-execution.validation.v1',
      },
      created_at: NOW,
      updated_at: NOW,
    });
    writeJson(dir, `workflows/${WF}/data-products/${DP}.json`, {
      ...dataProduct(CONN, 'connections'),
      governance: {
        classification: 'internal',
        tags: ['synthetic-test'],
      },
    });

    const result = lintLocalPackage({ projectDir: dir, workflow_id: WF });
    expect(result.issues).toEqual([]);
    expect(result.ok).toBe(true);
  });

  it('passes for type sdk when connector_id is null', () => {
    writeJson(dir, `workflows/${WF}/workflow.json`, baseWorkflow());
    writeJson(dir, `workflows/${WF}/connections/${CONN}.json`, {
      connection_id: CONN,
      organization_id: ORG,
      project_id: PROJECT,
      workflow_id: WF,
      connector_id: null,
      key: 'sdk-input',
      name: 'SDK Input',
      type: 'sdk',
      status: 'active',
      created_at: NOW,
      updated_at: NOW,
    });
    writeJson(dir, `workflows/${WF}/data-products/${DP}.json`, dataProduct(CONN, 'connections'));

    const result = lintLocalPackage({ projectDir: dir, workflow_id: WF });
    expect(result.issues.filter(i => i.message.includes('connector_id'))).toEqual([]);
    expect(result.ok).toBe(true);
  });

  it('checks a connector_id on a type sdk connection against local connectors/', () => {
    writeJson(dir, `workflows/${WF}/workflow.json`, baseWorkflow());
    writeJson(dir, `connectors/${CONNECTOR}.json`, {
      connector_id: CONNECTOR,
      organization_id: ORG,
      connector_type: 'sdk',
      name: 'SDK connector',
      description: 'Local SDK connector',
      category: 'custom',
      auth_type: 'custom',
      version: '1.0.0',
      created_at: NOW,
      updated_at: NOW,
    });
    writeJson(dir, `workflows/${WF}/connections/${CONN}.json`, {
      connection_id: CONN,
      organization_id: ORG,
      project_id: PROJECT,
      workflow_id: WF,
      connector_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      key: 'sdk-input',
      name: 'SDK Input',
      type: 'sdk',
      status: 'active',
      created_at: NOW,
      updated_at: NOW,
    });
    writeJson(dir, `workflows/${WF}/data-products/${DP}.json`, dataProduct(CONN, 'connections'));

    const result = lintLocalPackage({ projectDir: dir, workflow_id: WF });
    expect(result.ok).toBe(false);
    expect(result.issues.some(i => i.message.includes('not found under connectors/'))).toBe(true);
  });
});

describe('schema and contract bindings', () => {
  const SHAPE = '12121212-1212-4121-8121-121212121212';
  const BROKEN = '13131313-1313-4131-8131-131313131313';
  const CONTRACT = '14141414-1414-4141-8141-141414141414';
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'loxtep-lint-shape-'));
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  function shape(schemaId: string = SHAPE): Record<string, unknown> {
    return {
      schema_id: schemaId,
      organization_id: ORG,
      data_product_id: DP,
      name: 'Orders',
      version: '1.0.0',
      format: 'json-schema',
      fields: [{ name: 'order_id', type: 'string', required: true }],
      status: 'draft',
      created_at: NOW,
      updated_at: NOW,
    };
  }

  function contract(versionId: string): Record<string, unknown> {
    return {
      contract_id: CONTRACT,
      organization_id: ORG,
      data_product_id: DP,
      name: 'Orders contract',
      version: '1.0.0',
      status: 'draft',
      created_at: NOW,
      updated_at: NOW,
      schema_ref: {
        schema_version_id: versionId,
        version: '1.0.0',
        format: 'json-schema',
      },
    };
  }

  it('fails a binding that is not in the package', () => {
    writeJson(root, `schemas/${SHAPE}.json`, shape());
    writeJson(root, `workflows/${WF}/schemas/${SHAPE}.json`, shape());
    writeJson(root, `contracts/${CONTRACT}.json`, contract(BROKEN));
    const result = lintLocalPackage({ projectDir: root });
    expect(result.ok).toBe(false);
    expect(result.issues.some(issue => issue.message.includes(BROKEN))).toBe(true);
  });

  it('accepts a binding to a schema id in the package', () => {
    writeJson(root, `schemas/${SHAPE}.json`, shape());
    writeJson(root, `contracts/${CONTRACT}.json`, contract(SHAPE));
    const result = lintLocalPackage({ projectDir: root });
    expect(result.issues).toEqual([]);
    expect(result.ok).toBe(true);
  });

  it('accepts a binding that is already published', () => {
    writeJson(root, `contracts/${CONTRACT}.json`, contract(BROKEN));
    const result = lintLocalPackage({
      projectDir: root,
      publishedSchemaVersionIds: [BROKEN],
    });
    expect(result.issues).toEqual([]);
    expect(result.ok).toBe(true);
  });
});

describe('routing every shipped schema + unrecognised files (LoxtepInc/loxtep#3002)', () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'loxtep-lint-routing-'));
    writeJson(dir, `workflows/${WF}/workflow.json`, baseWorkflow());
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('reports an unrecognised JSON file instead of skipping it', () => {
    writeJson(dir, `workflows/${WF}/notes/scratch.json`, { hello: 'world' });
    const result = lintLocalPackage({ projectDir: dir });
    expect(result.ok).toBe(false);
    expect(result.issues).toContainEqual(
      expect.objectContaining({
        path: `workflows/${WF}/notes/scratch.json`,
        severity: 'error',
        message: expect.stringContaining('Unrecognised file'),
      })
    );
    expect(result.files_checked).toBe(2);
  });

  it.each([
    ['exports', EntityType.EXPORT],
    ['quality-rules', EntityType.QUALITY_RULE],
    ['containers', EntityType.CONTAINER],
    ['projections', EntityType.PROJECTION],
    ['approvals', EntityType.APPROVAL],
    ['agents', EntityType.AGENT],
  ])('validates workflows/<id>/%s/*.json against its shipped schema', segment => {
    writeJson(dir, `workflows/${WF}/${segment}/x.json`, { not_a_field: true });
    const result = lintLocalPackage({ projectDir: dir });
    const forFile = result.issues.filter(i => i.path.startsWith(`workflows/${WF}/${segment}/x.json`));
    expect(forFile.length).toBeGreaterThan(0);
    expect(forFile.some(i => i.message.includes('Unrecognised file'))).toBe(false);
  });

  it('validates workflows/<id>/_graph.json against workflow-graph.json', () => {
    writeJson(dir, `workflows/${WF}/_graph.json`, { not_a_graph: true });
    const result = lintLocalPackage({ projectDir: dir });
    const forFile = result.issues.filter(i => i.path.startsWith(`workflows/${WF}/_graph.json`));
    expect(forFile.length).toBeGreaterThan(0);
    expect(forFile.some(i => i.message.includes('Unrecognised file'))).toBe(false);
  });

  it('accepts a valid approval node', () => {
    writeJson(dir, `workflows/${WF}/approvals/a.json`, {
      approval_node_id: 'apv-1',
      workflow_id: WF,
      name: 'Sign-off',
      approval_channel: '#approvals',
      timeout_hours: 24,
      updated_at: NOW,
    });
    const result = lintLocalPackage({ projectDir: dir });
    expect(result.issues.filter(i => i.path.startsWith(`workflows/${WF}/approvals/`))).toEqual([]);
  });

  it('accepts a workflow round-tripped with status archived (stale schema rejected it)', () => {
    writeJson(dir, `workflows/${WF}/workflow.json`, {
      ...baseWorkflow(),
      status: 'archived',
      archived_at: NOW,
    });
    const result = lintLocalPackage({ projectDir: dir });
    expect(result.issues.filter(i => i.path.startsWith(`workflows/${WF}/workflow.json`))).toEqual(
      []
    );
  });
});

describe('multi-input query trigger and workflow evaluator (LoxtepInc/loxtep#6376)', () => {
  const SOURCE = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01';
  const EXTRA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa02';
  const SINK = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa03';
  const RULE = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa04';
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'loxtep-lint-query-trigger-'));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('accepts input_data_product_ids and an evaluator without catalog condition or threshold', () => {
    writeJson(dir, `workflows/${WF}/workflow.json`, {
      ...baseWorkflow(),
      trigger: {
        query_trigger: {
          data_product_id: SOURCE,
          input_data_product_ids: [EXTRA],
          query: 'SELECT a.id FROM primary_dp a LEFT JOIN other_dp b ON a.id = b.id',
          primary_key: ['id'],
        },
      },
    });
    writeJson(dir, `workflows/${WF}/data-products/${SINK}.json`, {
      data_product_id: SINK,
      organization_id: ORG,
      workflow_id: WF,
      name: 'materialized-orders',
      status: 'draft',
      created_at: NOW,
      updated_at: NOW,
    });
    writeJson(dir, `workflows/${WF}/quality-rules/${RULE}.json`, {
      quality_rule_id: RULE,
      organization_id: ORG,
      project_id: PROJECT,
      workflow_id: WF,
      data_product_id: SINK,
      name: 'Evaluate materialized orders',
      rule_type: 'completeness',
      rules: {},
      severity: 'warning',
      upstream_entity_id: SINK,
      upstream_entity_type: 'data-products',
      created_at: NOW,
      updated_at: NOW,
    });

    const result = lintLocalPackage({ projectDir: dir, workflow_id: WF });
    expect(result.issues).toEqual([]);
    expect(result.ok).toBe(true);
  });

  it.each([
    ['snapshot', { mode: 'snapshot' }, true],
    ['stream', { mode: 'stream' }, true],
    [
      'incremental',
      { mode: 'incremental', incremental: { start_at: NOW, max_window: '30 days', overlap: '1 hour' } },
      true,
    ],
    ['incremental without window settings', { mode: 'incremental' }, false],
    ['an unknown mode', { mode: 'append' }, false],
  ])('lints query trigger mode: %s', (_name, settings, ok) => {
    writeJson(dir, `workflows/${WF}/workflow.json`, {
      ...baseWorkflow(),
      trigger: {
        query_trigger: {
          data_product_id: SOURCE,
          query: 'SELECT id FROM orders WHERE updated_at >= {{from}} AND updated_at < {{to}}',
          primary_key: ['id'],
          ...settings,
        },
      },
    });
    const issues = lintLocalPackage({ projectDir: dir, workflow_id: WF }).issues.filter(issue =>
      issue.path.includes('workflow.json/trigger/query_trigger')
    );
    expect(issues.length === 0).toBe(ok);
  });

  it('rejects a duplicate input pin and an unknown query_trigger field', () => {
    writeJson(dir, `workflows/${WF}/workflow.json`, {
      ...baseWorkflow(),
      trigger: {
        query_trigger: {
          data_product_id: SOURCE,
          input_data_product_ids: [EXTRA, EXTRA],
          query: 'SELECT id FROM primary_dp',
          primary_key: ['id'],
          not_a_query_trigger_field: true,
        },
      },
    });

    const result = lintLocalPackage({ projectDir: dir, workflow_id: WF });
    expect(result.ok).toBe(false);
    const messages = result.issues
      .filter(issue => issue.path.includes('workflow.json/trigger/query_trigger'))
      .map(issue => issue.message);
    expect(messages).toEqual(
      expect.arrayContaining([
        expect.stringContaining('duplicate'),
        'must NOT have additional properties',
      ])
    );
  });
});
