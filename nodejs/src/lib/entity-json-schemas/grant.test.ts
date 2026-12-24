import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EntityType, validateEntity } from './index.js';
import { lintLocalPackage } from '../workspace-lint.js';

const ORG = '55555555-5555-4555-8555-555555555555';
const CONTAINING = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const PRODUCT = '22222222-2222-4222-8222-222222222222';
const DOMAIN = '33333333-3333-4333-8333-333333333333';
const NOW = '2026-10-26T00:00:00.000Z';

const CONSUMERS = [
  'dddddddd-dddd-4ddd-8ddd-ddddddddddd1',
  'dddddddd-dddd-4ddd-8ddd-ddddddddddd2',
  'dddddddd-dddd-4ddd-8ddd-ddddddddddd3',
  'dddddddd-dddd-4ddd-8ddd-ddddddddddd4',
] as const;

const CONNECTIONS = [
  '44444444-4444-4444-8444-444444444441',
  '44444444-4444-4444-8444-444444444442',
  '44444444-4444-4444-8444-444444444443',
  '44444444-4444-4444-8444-444444444444',
] as const;

function grantId(n: number): string {
  return `11111111-1111-4111-8111-11111111111${n}`;
}

function projectGrant(index: number, extra: Record<string, unknown> = {}) {
  return {
    grant_id: grantId(index),
    organization_id: ORG,
    data_product_id: PRODUCT,
    project_id: CONTAINING,
    party_subject_type: 'project',
    consuming_project_id: CONSUMERS[index - 1],
    access_method: 'event_stream',
    connection_id: CONNECTIONS[index - 1],
    status: 'active',
    created_at: NOW,
    updated_at: NOW,
    ...extra,
  };
}

function writeJson(root: string, rel: string, data: Record<string, unknown>): void {
  const full = join(root, rel);
  mkdirSync(join(full, '..'), { recursive: true });
  writeFileSync(full, JSON.stringify(data));
}

describe('grant schema project principals', () => {
  it('accepts a project event_stream grant and does not restate it as a domain', () => {
    const row = projectGrant(1);
    const result = validateEntity(EntityType.GRANT, row);
    expect(result.errors ?? []).toEqual([]);
    expect(result.valid).toBe(true);
    expect(row.party_subject_type).toBe('project');
    expect(row.consuming_project_id).toBe(CONSUMERS[0]);
    expect(row.connection_id).toBe(CONNECTIONS[0]);
    expect(row.project_id).not.toBe(row.consuming_project_id);
  });

  it('requires consuming_project_id and rejects a domain id in its place', () => {
    const missing = projectGrant(1);
    delete (missing as { consuming_project_id?: string }).consuming_project_id;
    const missingResult = validateEntity(EntityType.GRANT, missing);
    expect(missingResult.valid).toBe(false);
    expect(JSON.stringify(missingResult.errors)).toContain('consuming_project_id');

    const domainOnly = projectGrant(1, { domain_id: DOMAIN });
    delete (domainOnly as { consuming_project_id?: string }).consuming_project_id;
    const domainResult = validateEntity(EntityType.GRANT, domainOnly);
    expect(domainResult.valid).toBe(false);
    expect(JSON.stringify(domainResult.errors)).toContain('consuming_project_id');
    expect(domainOnly.party_subject_type).toBe('project');
  });

  it('rejects a consuming project id that repeats the containing project', () => {
    const result = validateEntity(
      EntityType.GRANT,
      projectGrant(1, { consuming_project_id: CONTAINING })
    );
    expect(result.valid).toBe(false);
    expect(JSON.stringify(result.errors)).toContain(
      'consuming_project_id must differ from the containing project_id'
    );
    expect(JSON.stringify(result.errors)).not.toContain('additionalProperty');
  });

  it.each(['sql', 'api_endpoint', 'webhook', 'export', 'event_stream'])(
    'accepts party_subject_type project when access_method is %s',
    access_method => {
      const result = validateEntity(EntityType.GRANT, projectGrant(1, { access_method }));
      expect(result.errors ?? []).toEqual([]);
      expect(result.valid).toBe(true);
    }
  );

  it('rejects an unknown access_method on a project principal', () => {
    const result = validateEntity(EntityType.GRANT, projectGrant(1, { access_method: 'carrier_pigeon' }));
    expect(result.valid).toBe(false);
    expect(JSON.stringify(result.errors)).toContain('access_method');
  });

  it('still accepts a domain principal on sql', () => {
    const result = validateEntity(EntityType.GRANT, {
      grant_id: grantId(9),
      organization_id: ORG,
      data_product_id: PRODUCT,
      project_id: CONTAINING,
      party_subject_type: 'domain',
      domain_id: DOMAIN,
      access_method: 'sql',
      status: 'active',
      created_at: NOW,
      updated_at: NOW,
    });
    expect(result.errors ?? []).toEqual([]);
    expect(result.valid).toBe(true);
  });

  it('lints a package that contains four project event_stream grants', () => {
    const root = mkdtempSync(join(tmpdir(), 'loxtep-project-grants-'));
    try {
      for (let index = 1; index <= 4; index += 1) {
        writeJson(root, `grants/${grantId(index)}.json`, projectGrant(index));
      }
      const result = lintLocalPackage({ projectDir: root });
      expect(result.issues).toEqual([]);
      expect(result.ok).toBe(true);
      expect(result.files_checked).toBe(4);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('lints a project event_stream grant authored under a workflow', () => {
    const root = mkdtempSync(join(tmpdir(), 'loxtep-workflow-grant-'));
    const workflow = '44444444-4444-4444-8444-44444444444a';
    try {
      writeJson(root, `workflows/${workflow}/grants/${grantId(1)}.json`, projectGrant(1));
      const result = lintLocalPackage({ projectDir: root });
      expect(result.issues).toEqual([]);
      expect(result.ok).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
