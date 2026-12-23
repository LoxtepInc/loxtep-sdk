import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { collectFlatBundle, collectProjectShapeContractFiles } from '../../client/workspace-package.js';
import { runLintCheck } from '../../cli/commands/lint-cmd.js';
import { lintLocalPackage } from '../workspace-lint.js';
import { EntityType, validateEntity } from './index.js';
import { readWorkspaceFieldPii } from './schema-field-pii.js';

const SCHEMA_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ORG = '11111111-1111-4111-8111-111111111111';
const DATA_PRODUCT_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const WORKFLOW_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const PROJECT_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

function schema(fields: Array<Record<string, unknown>>) {
  return {
    schema_id: SCHEMA_ID,
    organization_id: ORG,
    data_product_id: DATA_PRODUCT_ID,
    name: 'Tokens',
    version: '1.0.0',
    format: 'json-schema',
    status: 'draft',
    created_at: '2026-12-22T00:00:00.000Z',
    updated_at: '2026-12-22T00:00:00.000Z',
    fields,
  };
}

const field = {
  name: 'token',
  type: 'string',
  required: true,
  is_pii: true,
  pii_type: 'other',
};

function writeJson(root: string, rel: string, data: Record<string, unknown>): void {
  const full = join(root, rel);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, JSON.stringify(data));
}

describe('workspace schema pii_classification', () => {
  it('accepts two PII fields with the same category and different tiers', () => {
    const result = validateEntity(
      EntityType.SCHEMA,
      schema([
        { ...field, name: 'token_a', pii_classification: 'restricted' },
        { ...field, name: 'token_b', pii_classification: 'highly_restricted' },
      ])
    );
    expect(result.valid).toBe(true);
  });

  it('accepts an omitted tier, a null tier, and a blank string', () => {
    const omitted = validateEntity(EntityType.SCHEMA, schema([field]));
    const cleared = validateEntity(
      EntityType.SCHEMA,
      schema([{ ...field, pii_classification: null }])
    );
    const blank = validateEntity(
      EntityType.SCHEMA,
      schema([{ ...field, pii_classification: '   ' }])
    );
    const blankAndNotPii = validateEntity(
      EntityType.SCHEMA,
      schema([{ ...field, is_pii: false, pii_classification: '   ' }])
    );
    const nested = validateEntity(
      EntityType.SCHEMA,
      schema([
        {
          name: 'payload',
          type: 'object',
          required: true,
          fields: [{ ...field, name: 'nested', pii_classification: 'internal' }],
        },
      ])
    );
    expect(omitted.valid).toBe(true);
    expect(cleared.valid).toBe(true);
    expect(blank.valid).toBe(true);
    expect(blankAndNotPii.valid).toBe(true);
    expect(nested.valid).toBe(true);
  });

  it('rejects an unknown tier, a padded tier, and a non-string tier', () => {
    const unknown = validateEntity(
      EntityType.SCHEMA,
      schema([{ ...field, pii_classification: 'secret' }])
    );
    const padded = validateEntity(
      EntityType.SCHEMA,
      schema([{ ...field, pii_classification: ' restricted' }])
    );
    const number = validateEntity(
      EntityType.SCHEMA,
      schema([{ ...field, pii_classification: 1 }])
    );
    for (const result of [unknown, padded, number]) {
      expect(result.valid).toBe(false);
      expect(result.errors?.some(err => /pii_classification/.test(err.path))).toBe(true);
      expect(result.errors?.some(err => /unknown pii_classification/.test(err.message))).toBe(
        true
      );
    }
    expect(unknown.errors?.[0]?.message).toContain('"secret"');
    expect(number.errors?.[0]?.message).toContain('1');
  });

  it('rejects a tier when is_pii or pii_tagged is false', () => {
    const isPii = validateEntity(
      EntityType.SCHEMA,
      schema([{ ...field, is_pii: false, pii_classification: 'restricted' }])
    );
    const tagged = validateEntity(
      EntityType.SCHEMA,
      schema([{ ...field, is_pii: true, pii_tagged: false, pii_classification: 'confidential' }])
    );
    expect(isPii.valid).toBe(false);
    expect(tagged.valid).toBe(false);
    expect(isPii.errors?.some(err => /is_pii is false/.test(err.message))).toBe(true);
    expect(tagged.errors?.some(err => /disagree/.test(err.message))).toBe(true);
  });

  it('rejects pii_tagged false with a tier when is_pii is omitted', () => {
    const { is_pii: _omitted, ...withoutFlag } = field;
    const result = validateEntity(
      EntityType.SCHEMA,
      schema([{ ...withoutFlag, pii_tagged: false, pii_classification: 'confidential' }])
    );
    expect(result.valid).toBe(false);
    expect(result.errors?.[0]?.message).toMatch(/is_pii is false on field token/);
  });

  it('accepts a tier when is_pii is omitted and marks the field as PII', () => {
    const { is_pii: _omitted, ...withoutFlag } = field;
    const row = { ...withoutFlag, pii_classification: 'restricted' };
    const result = validateEntity(EntityType.SCHEMA, schema([row]));
    expect(result.valid).toBe(true);
    expect(readWorkspaceFieldPii(row, 'token')).toEqual({
      pii_tagged: true,
      pii_classification: 'restricted',
    });
    expect(row).not.toHaveProperty('pii_tagged');
  });

  it('accepts a category that does not match the tier', () => {
    const result = validateEntity(
      EntityType.SCHEMA,
      schema([
        {
          name: 'inbox',
          type: 'string',
          required: true,
          is_pii: true,
          pii_type: 'email',
          pii_classification: 'highly_restricted',
        },
      ])
    );
    expect(result.valid).toBe(true);
  });

  it('does not rewrite the entity under validation', () => {
    const entity = schema([{ ...field, pii_classification: '   ', pii_tagged: true }]);
    const before = structuredClone(entity);
    expect(validateEntity(EntityType.SCHEMA, entity).valid).toBe(true);
    expect(entity).toEqual(before);
  });

  it('still rejects a field property the schema does not define', () => {
    const result = validateEntity(
      EntityType.SCHEMA,
      schema([{ ...field, pii_classification: 'public', unexpected: true }])
    );
    expect(result.valid).toBe(false);
    expect(result.errors?.some(err => /additional/.test(err.message))).toBe(true);
  });
});

describe('loxtep lint and packaging', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'loxtep-schema-pii-'));
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  const shape = schema([
    { ...field, name: 'token_a', pii_classification: 'restricted' },
    { ...field, name: 'token_b', pii_type: 'email', pii_classification: 'highly_restricted' },
  ]);

  it('accepts tiers in project and workflow schema files', () => {
    writeJson(root, `schemas/${SCHEMA_ID}.json`, shape);
    writeJson(root, `workflows/${WORKFLOW_ID}/workflow.json`, {
      workflow_id: WORKFLOW_ID,
      organization_id: ORG,
      project_id: PROJECT_ID,
      name: 'Tokens flow',
      template_id: '00000000-0000-4000-8000-0000000000a1',
      workflow_type: 'enrichment',
      domain_id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
      status: 'active',
      configuration: {},
      metadata: {},
      created_at: '2026-12-22T00:00:00.000Z',
      updated_at: '2026-12-22T00:00:00.000Z',
    });
    writeJson(root, `workflows/${WORKFLOW_ID}/schemas/${SCHEMA_ID}.json`, shape);

    const lint = runLintCheck({ cwd: root });
    expect(lint.issues).toEqual([]);
    expect(lint.ok).toBe(true);

    const projectFiles = collectProjectShapeContractFiles(root);
    expect(projectFiles[`schemas/${SCHEMA_ID}.json`]).toEqual(shape);

    const bundle = collectFlatBundle(root, WORKFLOW_ID);
    expect(bundle[`schemas/${SCHEMA_ID}.json`]).toEqual(shape);
    expect(JSON.stringify(bundle[`schemas/${SCHEMA_ID}.json`])).not.toContain('pii_tagged');
  });

  it('rejects a contradictory tier during the push lint preflight', () => {
    writeJson(
      root,
      `schemas/${SCHEMA_ID}.json`,
      schema([{ ...field, is_pii: false, pii_classification: 'restricted' }])
    );
    const lint = runLintCheck({ cwd: root });
    expect(lint.ok).toBe(false);
    expect(lint.issues.some(issue => /is_pii is false/.test(issue.message))).toBe(true);
    expect(lint.issues.some(issue => issue.path.includes('pii_classification'))).toBe(true);

    const packaged = collectProjectShapeContractFiles(root);
    const fields = packaged[`schemas/${SCHEMA_ID}.json`]?.fields as Array<Record<string, unknown>>;
    expect(fields[0]?.pii_classification).toBe('restricted');
    expect(fields[0]?.is_pii).toBe(false);
  });

  it('reports an unknown tier from lintLocalPackage', () => {
    writeJson(
      root,
      `schemas/${SCHEMA_ID}.json`,
      schema([{ ...field, pii_classification: 'secret' }])
    );
    const lint = lintLocalPackage({ projectDir: root });
    expect(lint.ok).toBe(false);
    expect(lint.issues.some(issue => /unknown pii_classification "secret"/.test(issue.message))).toBe(
      true
    );
  });
});
