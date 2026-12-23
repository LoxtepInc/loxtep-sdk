/**
 * Fixture tests: unpublished inventory dirty vs clean against push-manifest.
 */

import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  buildLocalToCloudInventory,
  buildCloudToDeployedInventory,
  discoverLocalPackageFiles,
  writePushManifestFromProjectDir,
} from './project-workspace-inventory.js';
import { buildProjectWorkspaceStatus } from './project-workspace-status.js';
import {
  collectProjectShapeContractFiles,
  listProjectShapeContractFiles,
} from './workspace-package.js';

const PROJECT_ID = '11111111-1111-1111-1111-111111111111';

function writeFixtureWorkspace(root: string): void {
  mkdirSync(join(root, '.loxtep'), { recursive: true });
  writeFileSync(
    join(root, '.loxtep', 'project.json'),
    JSON.stringify({
      project_id: '11111111-1111-1111-1111-111111111111',
      instance_id: '22222222-2222-2222-2222-222222222222',
      api_url: 'https://apidev.loxtep.io',
    }),
    'utf8'
  );
  const wf = join(root, 'workflows', 'wf_orders');
  mkdirSync(join(wf, 'connections'), { recursive: true });
  mkdirSync(join(wf, 'data-products'), { recursive: true });
  writeFileSync(
    join(wf, 'workflow.json'),
    JSON.stringify({
      workflow_id: 'wf_orders',
      name: 'orders',
      workflow_type: 'ingestion',
    }),
    'utf8'
  );
  writeFileSync(
    join(wf, 'connections', 'shopify.json'),
    JSON.stringify({ connection_id: 'conn_1', name: 'shopify', connector_id: 'c1' }),
    'utf8'
  );
  writeFileSync(
    join(wf, 'data-products', 'orders.json'),
    JSON.stringify({ data_product_id: 'dp_1', name: 'orders' }),
    'utf8'
  );
  mkdirSync(join(root, 'schemas'), { recursive: true });
  writeFileSync(
    join(root, 'schemas', 'order.json'),
    JSON.stringify({ type: 'object', properties: { id: { type: 'string' } } }),
    'utf8'
  );
}

describe('project-workspace-inventory', () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'loxtep-inv-'));
    writeFixtureWorkspace(dir);
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('discovers push package paths (workflows, connections, data products, schemas)', () => {
    const files = discoverLocalPackageFiles(dir);
    const paths = files.map(f => f.path);
    expect(paths).toContain('workflows/wf_orders/workflow.json');
    expect(paths).toContain('workflows/wf_orders/connections/shopify.json');
    expect(paths).toContain('workflows/wf_orders/data-products/orders.json');
    expect(paths).toContain('schemas/order.json');
    expect(files.find(f => f.path.includes('connections'))?.entity_kind).toBe('connection');
    expect(files.find(f => f.path.includes('data-products'))?.entity_kind).toBe('data_product');
    expect(files.find(f => f.path.startsWith('schemas/'))?.entity_kind).toBe('schema');
  });

  it('marks dirty when no push manifest (pending_push inventory)', () => {
    const inv = buildLocalToCloudInventory({ projectDir: dir });
    expect(inv.dirty).toBe(true);
    expect(inv.changed_count).toBeGreaterThan(0);
    expect(inv.changes.every(c => c.change === 'pending_push')).toBe(true);
    expect(inv.summary).toMatch(/no local push manifest/i);
  });

  it('marks clean when local matches written push manifest', () => {
    writePushManifestFromProjectDir(dir, '11111111-1111-1111-1111-111111111111');
    const inv = buildLocalToCloudInventory({ projectDir: dir });
    expect(inv.dirty).toBe(false);
    expect(inv.changed_count).toBe(0);
    expect(inv.changes).toEqual([]);
    expect(inv.summary).toMatch(/matches last push/i);
  });

  it('marks modified after local edit vs push manifest', () => {
    writePushManifestFromProjectDir(dir, '11111111-1111-1111-1111-111111111111');
    const connPath = join(dir, 'workflows', 'wf_orders', 'connections', 'shopify.json');
    const before = JSON.parse(readFileSync(connPath, 'utf8')) as Record<string, unknown>;
    writeFileSync(connPath, JSON.stringify({ ...before, name: 'shopify-v2' }), 'utf8');

    const inv = buildLocalToCloudInventory({ projectDir: dir });
    expect(inv.dirty).toBe(true);
    expect(inv.changes.some(c => c.change === 'modified' && c.path.includes('shopify.json'))).toBe(
      true
    );
  });

  it('escalates cloud_only when cloud workflow ids include extras', () => {
    writePushManifestFromProjectDir(dir, '11111111-1111-1111-1111-111111111111');
    const inv = buildLocalToCloudInventory({
      projectDir: dir,
      cloud_workflow_ids: ['wf_orders', 'wf_remote_only'],
    });
    expect(inv.dirty).toBe(true);
    expect(inv.changes.some(c => c.change === 'cloud_only' && c.workflow_id === 'wf_remote_only')).toBe(
      true
    );
  });

  it('builds Cloud→Deployed pending_deploy inventory when never deployed', () => {
    writePushManifestFromProjectDir(dir, '11111111-1111-1111-1111-111111111111');
    const l2c = buildLocalToCloudInventory({ projectDir: dir });
    const c2d = buildCloudToDeployedInventory({
      local_to_cloud: l2c,
      deployed_state: 'never_deployed',
      cloud_to_deployed_dirty: true,
      cloud_to_deployed_summary: 'Never deployed',
      projectDir: dir,
    });
    expect(c2d.dirty).toBe(true);
    expect(c2d.changed_count).toBeGreaterThan(0);
    expect(c2d.changes.every(c => c.change === 'pending_deploy')).toBe(true);
  });

  it('status --unpublished depth attaches file lists on ProjectWorkspaceStatus', () => {
    const status = buildProjectWorkspaceStatus({
      population_depth: 'unpublished',
      local: {
        project_id: '11111111-1111-1111-1111-111111111111',
        path: dir,
        project_file: join(dir, '.loxtep', 'project.json'),
        instance_id: '22222222-2222-2222-2222-222222222222',
        api_url: 'https://apidev.loxtep.io',
      },
      cloud: {
        project_id: '11111111-1111-1111-1111-111111111111',
        organization_id: '33333333-3333-3333-3333-333333333333',
        name: 'demo',
        status: 'active',
        is_active: true,
        created_at: '2026-08-01T00:00:00.000Z',
        updated_at: '2026-08-02T00:00:00.000Z',
      },
      deployments: [],
    });
    expect(status.population_depth).toBe('unpublished');
    expect(status.unpublished.local_to_cloud.dirty).toBe(true);
    expect(status.unpublished.local_to_cloud.changes.length).toBeGreaterThan(0);
    expect(status.unpublished.cloud_to_deployed.dirty).toBe(true);
    expect(status.unpublished.cloud_to_deployed.changes.length).toBeGreaterThan(0);
  });

  function writeRootContract(name: string, body: Record<string, unknown>): void {
    mkdirSync(join(dir, 'contracts'), { recursive: true });
    writeFileSync(join(dir, 'contracts', name), JSON.stringify(body), 'utf8');
  }

  it('inventories the same project-root paths push packages, and skips nested files', () => {
    writeRootContract('orders.json', { contract_id: 'c-orders', name: 'orders' });
    mkdirSync(join(dir, 'schemas', 'nested'), { recursive: true });
    mkdirSync(join(dir, 'contracts', 'nested'), { recursive: true });
    writeFileSync(join(dir, 'schemas', 'nested', 'extra.json'), JSON.stringify({ type: 'object' }), 'utf8');
    writeFileSync(join(dir, 'contracts', 'nested', 'extra.json'), JSON.stringify({ contract_id: 'nested' }), 'utf8');

    const listed = listProjectShapeContractFiles(dir);
    expect(Object.keys(collectProjectShapeContractFiles(dir)).sort()).toEqual(listed);
    expect(listed).toEqual(['contracts/orders.json', 'schemas/order.json']);
    const discoveredRoots = discoverLocalPackageFiles(dir)
      .map(f => f.path)
      .filter(p => p.startsWith('schemas/') || p.startsWith('contracts/'));
    expect(discoveredRoots).toEqual(listed);
    expect(discoverLocalPackageFiles(dir).find(f => f.path === 'contracts/orders.json')).toMatchObject({
      entity_kind: 'contract',
      workflow_id: null,
    });
  });

  it('never treats an unpushed root contract add, edit, rename, or delete as clean', () => {
    writePushManifestFromProjectDir(dir, PROJECT_ID);
    writeRootContract('orders.json', { contract_id: 'c-orders', name: 'orders' });

    const added = buildLocalToCloudInventory({ projectDir: dir });
    expect(added.dirty).toBe(true);
    expect(added.changes.map(c => ({ path: c.path, change: c.change, entity_kind: c.entity_kind, workflow_id: c.workflow_id }))).toEqual([
      { path: 'contracts/orders.json', change: 'added', entity_kind: 'contract', workflow_id: null },
    ]);

    const statusDepth = buildProjectWorkspaceStatus({
      population_depth: 'status',
      local: {
        project_id: PROJECT_ID,
        path: dir,
        project_file: join(dir, '.loxtep', 'project.json'),
        instance_id: '22222222-2222-2222-2222-222222222222',
        api_url: 'https://apidev.loxtep.io',
      },
      cloud: {
        project_id: PROJECT_ID,
        organization_id: '33333333-3333-3333-3333-333333333333',
        name: 'demo',
        status: 'active',
        is_active: true,
        created_at: '2026-08-01T00:00:00.000Z',
        updated_at: '2026-08-02T00:00:00.000Z',
      },
      deployments: [],
    });
    expect(statusDepth.unpublished.local_to_cloud.dirty).toBe(true);
    expect(statusDepth.unpublished.local_to_cloud.changes).toEqual([]);

    const unpublished = buildProjectWorkspaceStatus({
      population_depth: 'unpublished',
      local: {
        project_id: PROJECT_ID,
        path: dir,
        project_file: join(dir, '.loxtep', 'project.json'),
        instance_id: '22222222-2222-2222-2222-222222222222',
        api_url: 'https://apidev.loxtep.io',
      },
      cloud: {
        project_id: PROJECT_ID,
        organization_id: '33333333-3333-3333-3333-333333333333',
        name: 'demo',
        status: 'active',
        is_active: true,
        created_at: '2026-08-01T00:00:00.000Z',
        updated_at: '2026-08-02T00:00:00.000Z',
      },
      deployments: [],
    });
    expect(unpublished.unpublished.local_to_cloud.changes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: 'contracts/orders.json', change: 'added', entity_kind: 'contract' }),
      ])
    );

    writePushManifestFromProjectDir(dir, PROJECT_ID);
    expect(buildLocalToCloudInventory({ projectDir: dir }).dirty).toBe(false);

    writeRootContract('orders.json', { contract_id: 'c-orders', name: 'orders-v2' });
    const edited = buildLocalToCloudInventory({ projectDir: dir });
    expect(edited.dirty).toBe(true);
    expect(edited.changes.map(c => ({ path: c.path, change: c.change }))).toEqual([
      { path: 'contracts/orders.json', change: 'modified' },
    ]);
    expect(edited.changes.every(c => !c.path.startsWith('workflows/'))).toBe(true);

    writePushManifestFromProjectDir(dir, PROJECT_ID);
    renameSync(join(dir, 'contracts', 'orders.json'), join(dir, 'contracts', 'renamed.json'));
    const renamed = buildLocalToCloudInventory({ projectDir: dir });
    expect(renamed.dirty).toBe(true);
    expect(renamed.changes.map(c => ({ path: c.path, change: c.change, entity_kind: c.entity_kind, workflow_id: c.workflow_id }))).toEqual([
      { path: 'contracts/orders.json', change: 'removed', entity_kind: 'contract', workflow_id: null },
      { path: 'contracts/renamed.json', change: 'added', entity_kind: 'contract', workflow_id: null },
    ]);

    writePushManifestFromProjectDir(dir, PROJECT_ID);
    rmSync(join(dir, 'contracts', 'renamed.json'));
    const removed = buildLocalToCloudInventory({ projectDir: dir });
    expect(removed.dirty).toBe(true);
    expect(removed.changes.map(c => ({ path: c.path, change: c.change, entity_kind: c.entity_kind }))).toEqual([
      { path: 'contracts/renamed.json', change: 'removed', entity_kind: 'contract' },
    ]);
  });

  it('keeps a clean manifest clean when only unpackaged contract files appear', () => {
    writePushManifestFromProjectDir(dir, PROJECT_ID);
    mkdirSync(join(dir, 'contracts', 'nested'), { recursive: true });
    writeFileSync(join(dir, 'contracts', 'nested', 'extra.json'), JSON.stringify({ contract_id: 'nested' }), 'utf8');
    writeFileSync(join(dir, 'contracts', 'notes.txt'), 'not json', 'utf8');

    const inv = buildLocalToCloudInventory({ projectDir: dir });
    expect(inv.dirty).toBe(false);
    expect(inv.changes).toEqual([]);
    expect(listProjectShapeContractFiles(dir)).toEqual(['schemas/order.json']);
  });

  it('hashes an invalid root contract without throwing, and collect still rejects it', () => {
    writePushManifestFromProjectDir(dir, PROJECT_ID);
    mkdirSync(join(dir, 'contracts'), { recursive: true });
    writeFileSync(join(dir, 'contracts', 'bad.json'), '{', 'utf8');

    expect(() => discoverLocalPackageFiles(dir)).not.toThrow();
    const inv = buildLocalToCloudInventory({ projectDir: dir });
    expect(inv.dirty).toBe(true);
    expect(inv.changes.map(c => ({ path: c.path, change: c.change, entity_kind: c.entity_kind, workflow_id: c.workflow_id }))).toEqual([
      { path: 'contracts/bad.json', change: 'added', entity_kind: 'contract', workflow_id: null },
    ]);
    expect(() => collectProjectShapeContractFiles(dir)).toThrow();
  });

  it('keeps workflow-local contracts on their workflow when a root contract changes', () => {
    const localDir = join(dir, 'workflows', 'wf_orders', 'contracts');
    mkdirSync(localDir, { recursive: true });
    writeFileSync(join(localDir, 'local.json'), JSON.stringify({ contract_id: 'local', name: 'local' }), 'utf8');
    writeRootContract('orders.json', { contract_id: 'c-orders', name: 'orders' });

    const found = discoverLocalPackageFiles(dir).find(
      f => f.path === 'workflows/wf_orders/contracts/local.json'
    );
    expect(found).toMatchObject({ entity_kind: 'contract', workflow_id: 'wf_orders' });
    expect(listProjectShapeContractFiles(dir)).not.toContain('workflows/wf_orders/contracts/local.json');

    writePushManifestFromProjectDir(dir, PROJECT_ID);
    writeFileSync(join(localDir, 'local.json'), JSON.stringify({ contract_id: 'local', name: 'local-v2' }), 'utf8');
    const inv = buildLocalToCloudInventory({ projectDir: dir });
    expect(inv.dirty).toBe(true);
    expect(inv.changes.map(c => ({ path: c.path, change: c.change, workflow_id: c.workflow_id }))).toEqual([
      {
        path: 'workflows/wf_orders/contracts/local.json',
        change: 'modified',
        workflow_id: 'wf_orders',
      },
    ]);
  });

  it('scopes a selected workflow without hiding root contracts or other workflows project-wide', () => {
    const billing = join(dir, 'workflows', 'wf_billing');
    mkdirSync(join(billing, 'contracts'), { recursive: true });
    writeFileSync(
      join(billing, 'workflow.json'),
      JSON.stringify({ workflow_id: 'wf_billing', name: 'billing', workflow_type: 'ingestion' }),
      'utf8'
    );
    writeFileSync(
      join(billing, 'contracts', 'local.json'),
      JSON.stringify({ contract_id: 'billing-local', name: 'billing' }),
      'utf8'
    );
    writeFileSync(join(dir, 'workflows', 'wf_orders.ts'), 'export const id = "wf_orders";\n', 'utf8');
    writeFileSync(join(dir, 'workflows', 'wf_billing.ts'), 'export const id = "wf_billing";\n', 'utf8');
    writeRootContract('orders.json', { contract_id: 'c-orders', name: 'orders' });

    const scoped = discoverLocalPackageFiles(dir, { workflow_id: 'wf_orders' }).map(f => f.path);
    expect(scoped).toContain('workflows/wf_orders/workflow.json');
    expect(scoped).toContain('workflows/wf_orders.ts');
    expect(scoped).toContain('contracts/orders.json');
    expect(scoped).toContain('schemas/order.json');
    expect(scoped.some(p => p.includes('wf_billing'))).toBe(false);
    expect(
      discoverLocalPackageFiles(dir, { workflow_id: 'wf_orders' }).find(f => f.path === 'contracts/orders.json')
        ?.workflow_id
    ).toBeNull();

    const missing = discoverLocalPackageFiles(dir, { workflow_id: 'wf_absent' }).map(f => f.path);
    expect(missing.some(p => p.startsWith('workflows/'))).toBe(false);
    expect(missing).toEqual(['contracts/orders.json', 'schemas/order.json']);

    writePushManifestFromProjectDir(dir, PROJECT_ID);
    writeFileSync(
      join(billing, 'workflow.json'),
      JSON.stringify({ workflow_id: 'wf_billing', name: 'billing-v2', workflow_type: 'ingestion' }),
      'utf8'
    );

    const scopedInv = buildLocalToCloudInventory({ projectDir: dir, workflow_id: 'wf_orders' });
    expect(scopedInv.dirty).toBe(false);
    expect(scopedInv.changes).toEqual([]);

    const projectWide = buildLocalToCloudInventory({ projectDir: dir });
    expect(projectWide.dirty).toBe(true);
    expect(projectWide.changes.map(c => c.path)).toEqual(['workflows/wf_billing/workflow.json']);

    writePushManifestFromProjectDir(dir, PROJECT_ID);
    writeRootContract('orders.json', { contract_id: 'c-orders', name: 'orders-v2' });
    const scopedContract = buildLocalToCloudInventory({ projectDir: dir, workflow_id: 'wf_orders' });
    expect(scopedContract.dirty).toBe(true);
    expect(scopedContract.changes.map(c => ({ path: c.path, change: c.change, workflow_id: c.workflow_id }))).toEqual([
      { path: 'contracts/orders.json', change: 'modified', workflow_id: null },
    ]);

    const absentCloud = buildLocalToCloudInventory({
      projectDir: dir,
      workflow_id: 'wf_absent',
      cloud_workflow_ids: ['wf_absent', 'wf_orders'],
    });
    expect(absentCloud.changes.some(c => c.change === 'cloud_only' && c.workflow_id === 'wf_orders')).toBe(false);
    expect(absentCloud.changes.some(c => c.change === 'cloud_only' && c.workflow_id === 'wf_absent')).toBe(true);
  });
});
