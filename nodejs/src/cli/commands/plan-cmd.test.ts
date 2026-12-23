import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  captureCliOutput,
  createLocalProjectHarness,
  parseCliJson,
} from '../__tests__/cli-test-harness.js';
import { MOCK_IDS, createPlatformMockFetch } from '../__tests__/mock-platform-api.js';
import { buildSdkIngestLocalPackage } from '../../lib/sdk-ingest-bundle.js';
import type { LoxtepClient } from '../../client/loxtep-client.js';
import { runPush } from './push-cmd.js';
import { publishWorkflowsStrict, runPlan } from './plan-cmd.js';

const CONNECTOR_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const CONNECTION_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const DATA_PRODUCT_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const USER_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const SHAPE_ID = '12121212-1212-4121-8121-121212121212';
const CONTRACT_ID = '14141414-1414-4141-8141-141414141414';

function writeValidEntityPackage(projectDir: string, workflowId = MOCK_IDS.workflow_id): void {
  const pkg = buildSdkIngestLocalPackage({
    organization_id: MOCK_IDS.organization_id,
    project_id: MOCK_IDS.project_id,
    domain_id: MOCK_IDS.domain_id,
    connector_id: CONNECTOR_ID,
    data_product_name: 'app-events',
    user_id: USER_ID,
    workflow_id: workflowId,
    connection_id: CONNECTION_ID,
    data_product_id: DATA_PRODUCT_ID,
    connector: {
      connector_id: CONNECTOR_ID,
      organization_id: MOCK_IDS.organization_id,
      connector_type: 'sdk',
      metadata: { name: 'SDK' },
    },
  });
  for (const [rel, entity] of Object.entries(pkg.files)) {
    const full = join(projectDir, rel);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, JSON.stringify(entity, null, 2), 'utf-8');
  }
}

function writeProjectShapes(projectDir: string): { shapeKey: string; contractKey: string } {
  const now = '2026-08-04T12:00:00.000Z';
  const shape = {
    schema_id: SHAPE_ID,
    organization_id: MOCK_IDS.organization_id,
    data_product_id: DATA_PRODUCT_ID,
    name: 'Orders',
    version: '1.0.0',
    format: 'json-schema',
    fields: [{ name: 'order_id', type: 'string', required: true }],
    status: 'draft',
    created_at: now,
    updated_at: now,
  };
  const contract = {
    contract_id: CONTRACT_ID,
    organization_id: MOCK_IDS.organization_id,
    data_product_id: DATA_PRODUCT_ID,
    name: 'Orders contract',
    version: '1.0.0',
    status: 'draft',
    created_at: now,
    updated_at: now,
    schema_ref: { schema_version_id: SHAPE_ID, version: '1.0.0', format: 'json-schema' },
  };
  mkdirSync(join(projectDir, 'schemas'), { recursive: true });
  mkdirSync(join(projectDir, 'contracts'), { recursive: true });
  writeFileSync(join(projectDir, 'schemas', `${SHAPE_ID}.json`), JSON.stringify(shape), 'utf-8');
  writeFileSync(join(projectDir, 'contracts', `${CONTRACT_ID}.json`), JSON.stringify(contract), 'utf-8');
  return { shapeKey: `schemas/${SHAPE_ID}.json`, contractKey: `contracts/${CONTRACT_ID}.json` };
}

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function declaration(
  decision: string,
  target: string,
  errorCode: string | null = null
): Record<string, unknown> {
  return {
    target,
    kind: 'schema',
    identity: { name: 'Orders' },
    current_version: decision === 'create' ? null : '1.0.0',
    proposed_version: '1.0.0',
    pin_change: null,
    contract_reference_change: null,
    decision,
    conflicts: decision === 'conflict' ? ['stale version'] : [],
    error_code: errorCode,
    content_hash: `hash-${target}`,
    current_content_hash: decision === 'create' ? null : 'hash-current',
  };
}

function planBody(
  decision: string,
  digest: string,
  target: string,
  errorCode: string | null = null
): unknown {
  return {
    success: true,
    data: {
      plan_digest: digest,
      skipped_files: ['grants/ignored.json'],
      declarations: [declaration(decision, target, errorCode)],
    },
  };
}

interface RecordedCall {
  url: string;
  body: unknown;
}

function watchFetch(
  onPublication: (url: string, body: unknown) => Response | undefined
): { fetchFn: typeof fetch; calls: RecordedCall[] } {
  const base = createPlatformMockFetch();
  const calls: RecordedCall[] = [];
  const fetchFn: typeof fetch = async (input, init) => {
    const url = String(input);
    let body: unknown;
    if (init?.body) {
      try {
        body = JSON.parse(String(init.body));
      } catch {
        body = String(init.body);
      }
    }
    calls.push({ url, body });
    if (url.includes('/publication-plan') || url.includes('/workflow-bundle') || url.includes('/reindex')) {
      const handled = onPublication(url, body);
      if (handled) return handled;
    }
    return base(input, init);
  };
  return { fetchFn, calls };
}

function urlsIncluding(calls: RecordedCall[], part: string): RecordedCall[] {
  return calls.filter(call => call.url.includes(part));
}

describe('loxtep plan and strict push', () => {
  afterEach(() => {
    process.exitCode = 0;
  });

  it('rejects mixed plan, strict, and dry-run flags before any request', async () => {
    const out = captureCliOutput();
    try {
      await runPush({ plan: true, strict: true });
      expect(process.exitCode).toBe(1);
      await runPush({ plan: true, dry_run: true });
      expect(process.exitCode).toBe(1);
      await runPush({ strict: true, dry_run: true });
      expect(process.exitCode).toBe(1);
      await runPush({ plan_digest: 'abc' });
      expect(process.exitCode).toBe(1);
      expect(out.stdout).toContain('"exit_code":1');
    } finally {
      out.restore();
    }
  });

  it('returns exit 3 for invalid local JSON and issues no plan or write request', async () => {
    const harness = await createLocalProjectHarness();
    const { fetchFn, calls } = watchFetch(() => jsonResponse(500, { message: 'should not be called' }));
    try {
      mkdirSync(join(harness.projectDir, 'schemas'), { recursive: true });
      writeFileSync(join(harness.projectDir, 'schemas', 'orders.json'), '{', 'utf-8');
      const out = captureCliOutput();
      try {
        await runPlan({}, { ...harness.cliOptions, fetch_fn: fetchFn });
        expect(process.exitCode).toBe(3);
        const body = parseCliJson(out.stdout) as { command: string; exit_code: number; ok: boolean };
        expect(body).toMatchObject({ command: 'plan', ok: false, exit_code: 3 });
        expect(urlsIncluding(calls, '/publication-plan')).toHaveLength(0);
        expect(urlsIncluding(calls, '/workflow-bundle')).toHaveLength(0);
        expect(urlsIncluding(calls, '/reindex')).toHaveLength(0);
      } finally {
        out.restore();
      }
    } finally {
      await harness.destroy();
    }
  });

  it('exits 3 when the plan reports an invalid definition and does not write', async () => {
    const harness = await createLocalProjectHarness();
    const { fetchFn, calls } = watchFetch(url => {
      if (url.includes('/publication-plan')) {
        return jsonResponse(200, planBody('invalid', 'digest-bad', 'schemas/orders.json', 'publication_request_invalid'));
      }
      return jsonResponse(500, { message: 'write' });
    });
    try {
      mkdirSync(join(harness.projectDir, 'schemas'), { recursive: true });
      writeFileSync(
        join(harness.projectDir, 'schemas', 'orders.json'),
        JSON.stringify({ schema_id: 'not-a-name' }),
        'utf-8'
      );
      const out = captureCliOutput();
      try {
        await runPlan({}, { ...harness.cliOptions, fetch_fn: fetchFn });
        expect(process.exitCode).toBe(3);
        const body = parseCliJson(out.stdout) as { exit_code: number; plan_digest: string };
        expect(body.exit_code).toBe(3);
        expect(body.plan_digest).toBe('digest-bad');
        expect(urlsIncluding(calls, '/publication-plan')).toHaveLength(1);
        expect(urlsIncluding(calls, '/workflow-bundle')).toHaveLength(0);
        expect(urlsIncluding(calls, '/reindex')).toHaveLength(0);
      } finally {
        out.restore();
      }
    } finally {
      await harness.destroy();
    }
  });

  it('exits 4 when publication is forbidden and does not write', async () => {
    const harness = await createLocalProjectHarness();
    const { fetchFn, calls } = watchFetch(url => {
      if (url.includes('/publication-plan')) {
        return jsonResponse(403, {
          message: 'Publication is not allowed.',
          details: { error_code: 'publication_forbidden' },
        });
      }
      return undefined;
    });
    try {
      mkdirSync(join(harness.projectDir, 'schemas'), { recursive: true });
      writeFileSync(
        join(harness.projectDir, 'schemas', 'orders.json'),
        JSON.stringify({ name: 'Orders' }),
        'utf-8'
      );
      const out = captureCliOutput();
      try {
        await runPlan({}, { ...harness.cliOptions, fetch_fn: fetchFn });
        expect(process.exitCode).toBe(4);
        const body = parseCliJson(out.stdout) as { exit_code: number; error_code: string };
        expect(body).toMatchObject({ exit_code: 4, error_code: 'publication_forbidden' });
        expect(urlsIncluding(calls, '/workflow-bundle')).toHaveLength(0);
        expect(urlsIncluding(calls, '/reindex')).toHaveLength(0);
      } finally {
        out.restore();
      }
    } finally {
      await harness.destroy();
    }
  });

  it('treats an identical no_op plan as success and issues no write', async () => {
    const harness = await createLocalProjectHarness();
    const { fetchFn, calls } = watchFetch(url => {
      if (url.includes('/publication-plan')) {
        return jsonResponse(200, planBody('no_op', 'digest-same', 'schemas/orders.json'));
      }
      return undefined;
    });
    try {
      mkdirSync(join(harness.projectDir, 'schemas'), { recursive: true });
      writeFileSync(
        join(harness.projectDir, 'schemas', 'orders.json'),
        JSON.stringify({ name: 'Orders', version: '1.0.0' }),
        'utf-8'
      );
      const out = captureCliOutput();
      try {
        await runPlan({ json: true }, { ...harness.cliOptions, fetch_fn: fetchFn });
        expect(process.exitCode ?? 0).toBe(0);
        const body = parseCliJson(out.stdout) as {
          command: string;
          publication_mode: string;
          plan_digest: string;
          exit_code: number;
        };
        expect(body).toMatchObject({
          command: 'plan',
          publication_mode: 'strict',
          plan_digest: 'digest-same',
          exit_code: 0,
        });
        expect(urlsIncluding(calls, '/publication-plan')).toHaveLength(1);
        expect(urlsIncluding(calls, '/workflow-bundle')).toHaveLength(0);
        expect(urlsIncluding(calls, '/reindex')).toHaveLength(0);
      } finally {
        out.restore();
      }
    } finally {
      await harness.destroy();
    }
  });

  it('exits 2 on a stale version conflict and issues no write', async () => {
    const harness = await createLocalProjectHarness();
    const { fetchFn, calls } = watchFetch(url => {
      if (url.includes('/publication-plan')) {
        return jsonResponse(
          200,
          planBody('conflict', 'digest-stale', 'schemas/orders.json', 'publication_version_conflict')
        );
      }
      return undefined;
    });
    try {
      mkdirSync(join(harness.projectDir, 'schemas'), { recursive: true });
      writeFileSync(
        join(harness.projectDir, 'schemas', 'orders.json'),
        JSON.stringify({ name: 'Orders', version: '9.0.0' }),
        'utf-8'
      );
      const out = captureCliOutput();
      try {
        await runPlan({}, { ...harness.cliOptions, fetch_fn: fetchFn });
        expect(process.exitCode).toBe(2);
        const body = parseCliJson(out.stdout) as { exit_code: number };
        expect(body.exit_code).toBe(2);
        expect(urlsIncluding(calls, '/workflow-bundle')).toHaveLength(0);
        expect(urlsIncluding(calls, '/reindex')).toHaveLength(0);
      } finally {
        out.restore();
      }
    } finally {
      await harness.destroy();
    }
  });

  it('plans one workflow with bundle-relative keys and project files', async () => {
    const harness = await createLocalProjectHarness();
    let planned: unknown;
    const { fetchFn, calls } = watchFetch((url, body) => {
      if (url.includes('/publication-plan')) {
        planned = body;
        return jsonResponse(200, planBody('no_op', 'digest-one', `schemas/${SHAPE_ID}.json`));
      }
      return undefined;
    });
    try {
      writeValidEntityPackage(harness.projectDir);
      mkdirSync(join(harness.projectDir, 'workflows', MOCK_IDS.workflow_id, 'schemas'), { recursive: true });
      writeFileSync(
        join(harness.projectDir, 'workflows', MOCK_IDS.workflow_id, 'schemas', 'orders.json'),
        JSON.stringify({ name: 'Local', version: '1.0.0' }),
        'utf-8'
      );
      const { shapeKey } = writeProjectShapes(harness.projectDir);
      const out = captureCliOutput();
      try {
        await runPlan({ workflow_id: MOCK_IDS.workflow_id }, { ...harness.cliOptions, fetch_fn: fetchFn });
        expect(process.exitCode ?? 0).toBe(0);
        const body = planned as { files: Record<string, unknown>; project_files: Record<string, unknown>; publication_mode: string };
        expect(body.publication_mode).toBe('strict');
        expect(Object.keys(body.files)).toEqual(['schemas/orders.json']);
        expect(Object.keys(body.project_files)).toContain(shapeKey);
        expect(urlsIncluding(calls, '/workflow-bundle')).toHaveLength(0);
        const printed = parseCliJson(out.stdout) as { workflow_id: string };
        expect(printed.workflow_id).toBe(MOCK_IDS.workflow_id);
      } finally {
        out.restore();
      }
    } finally {
      await harness.destroy();
    }
  });

  it('prefixes every workflow when no workflow id is passed', async () => {
    const harness = await createLocalProjectHarness();
    let planned: unknown;
    const { fetchFn } = watchFetch((url, body) => {
      if (url.includes('/publication-plan')) {
        planned = body;
        return jsonResponse(200, planBody('create', 'digest-all', 'workflows/a/schemas/orders.json'));
      }
      return undefined;
    });
    try {
      for (const id of ['wf-a', 'wf-b']) {
        const root = join(harness.projectDir, 'workflows', id);
        mkdirSync(join(root, 'schemas'), { recursive: true });
        writeFileSync(join(root, 'workflow.json'), JSON.stringify({ workflow_id: id }), 'utf-8');
        writeFileSync(join(root, 'schemas', 'orders.json'), JSON.stringify({ name: id }), 'utf-8');
      }
      const out = captureCliOutput();
      try {
        await runPlan({}, { ...harness.cliOptions, fetch_fn: fetchFn });
        expect(process.exitCode ?? 0).toBe(0);
        const keys = Object.keys((planned as { files: Record<string, unknown> }).files);
        expect(keys).toEqual(
          expect.arrayContaining([
            'workflows/wf-a/schemas/orders.json',
            'workflows/wf-b/schemas/orders.json',
          ])
        );
        expect(keys.some(key => key === 'schemas/orders.json')).toBe(false);
        expect(out.stderr).toContain('--workflow-id');
        const printed = parseCliJson(out.stdout) as { workflow_id: string | null };
        expect(printed.workflow_id).toBeNull();
      } finally {
        out.restore();
      }
    } finally {
      await harness.destroy();
    }
  });

  it('returns a local empty plan when nothing can be published', async () => {
    const harness = await createLocalProjectHarness();
    const { fetchFn, calls } = watchFetch(() => jsonResponse(500, { message: 'no' }));
    try {
      writeValidEntityPackage(harness.projectDir);
      const out = captureCliOutput();
      try {
        await runPlan({}, { ...harness.cliOptions, fetch_fn: fetchFn });
        expect(process.exitCode ?? 0).toBe(0);
        const body = parseCliJson(out.stdout) as { plan_digest: string | null; declarations: unknown[]; exit_code: number };
        expect(body).toMatchObject({ plan_digest: null, declarations: [], exit_code: 0 });
        expect(out.stderr).toContain('No Shape or contract files to plan.');
        expect(urlsIncluding(calls, '/publication-plan')).toHaveLength(0);
      } finally {
        out.restore();
      }
    } finally {
      await harness.destroy();
    }
  });

  it('push --dry-run and push --plan issue no write requests', async () => {
    const harness = await createLocalProjectHarness();
    const { fetchFn, calls } = watchFetch(url => {
      if (url.includes('/publication-plan')) {
        return jsonResponse(200, planBody('new_version', 'digest-plan', `schemas/${SHAPE_ID}.json`));
      }
      return undefined;
    });
    try {
      writeValidEntityPackage(harness.projectDir);
      writeProjectShapes(harness.projectDir);
      const dry = captureCliOutput();
      try {
        await runPush({ dry_run: true }, { ...harness.cliOptions, fetch_fn: fetchFn });
        expect(process.exitCode ?? 0).toBe(0);
        expect(urlsIncluding(calls, '/publication-plan')).toHaveLength(0);
        expect(urlsIncluding(calls, '/workflow-bundle')).toHaveLength(0);
        expect(urlsIncluding(calls, '/reindex')).toHaveLength(0);
      } finally {
        dry.restore();
      }

      const planned = captureCliOutput();
      try {
        await runPush({ plan: true }, { ...harness.cliOptions, fetch_fn: fetchFn });
        expect(process.exitCode ?? 0).toBe(0);
        expect(urlsIncluding(calls, '/publication-plan')).toHaveLength(1);
        expect(urlsIncluding(calls, '/workflow-bundle')).toHaveLength(0);
        expect(urlsIncluding(calls, '/reindex')).toHaveLength(0);
        const body = parseCliJson(planned.stdout) as { command: string; publication_mode: string };
        expect(body.command).toBe('plan');
        expect(body.publication_mode).toBe('strict');
      } finally {
        planned.restore();
      }
    } finally {
      await harness.destroy();
    }
  });

  it('push --plan does not require an instance id', async () => {
    const harness = await createLocalProjectHarness({ instance_id: '' });
    const { fetchFn, calls } = watchFetch(url => {
      if (url.includes('/publication-plan')) {
        return jsonResponse(200, planBody('no_op', 'digest-plan', 'schemas/orders.json'));
      }
      return undefined;
    });
    try {
      mkdirSync(join(harness.projectDir, 'schemas'), { recursive: true });
      writeFileSync(
        join(harness.projectDir, 'schemas', 'orders.json'),
        JSON.stringify({ name: 'Orders' }),
        'utf-8'
      );
      const out = captureCliOutput();
      try {
        await runPush({ plan: true }, { ...harness.cliOptions, fetch_fn: fetchFn });
        expect(process.exitCode ?? 0).toBe(0);
        expect(out.stderr).not.toContain('Instance id is required');
        expect(urlsIncluding(calls, '/publication-plan')).toHaveLength(1);
        expect(urlsIncluding(calls, '/workflow-bundle')).toHaveLength(0);
      } finally {
        out.restore();
      }
    } finally {
      await harness.destroy();
    }
  });

  it('strict no_op saves the digest and does not reindex', async () => {
    const harness = await createLocalProjectHarness();
    const target = `schemas/${SHAPE_ID}.json`;
    const { fetchFn, calls } = watchFetch(url => {
      if (url.includes('/publication-plan')) {
        return jsonResponse(200, planBody('no_op', 'digest-same', target));
      }
      if (url.includes('/workflow-bundle')) {
        return jsonResponse(200, {
          success: true,
          data: { success: true, workflow_id: MOCK_IDS.workflow_id, created_entities: [] },
        });
      }
      if (url.includes('/reindex')) return jsonResponse(500, { message: 'reindex' });
      return undefined;
    });
    try {
      writeValidEntityPackage(harness.projectDir);
      writeProjectShapes(harness.projectDir);
      const out = captureCliOutput();
      try {
        await runPush({ strict: true }, { ...harness.cliOptions, fetch_fn: fetchFn });
        expect(process.exitCode ?? 0).toBe(0);
        expect(urlsIncluding(calls, '/publication-plan')).toHaveLength(1);
        const saves = urlsIncluding(calls, '/workflow-bundle');
        expect(saves).toHaveLength(1);
        expect(saves[0].body).toMatchObject({
          publication_mode: 'strict',
          expected_plan_digest: 'digest-same',
          expected_content_hashes: { [target]: `hash-${target}` },
          dry_run: false,
        });
        expect(urlsIncluding(calls, '/reindex')).toHaveLength(0);
        const printed = parseCliJson(out.stdout) as { strict: boolean; exit_code: number };
        expect(printed.strict).toBe(true);
        expect(printed.exit_code).toBe(0);
      } finally {
        out.restore();
      }
    } finally {
      await harness.destroy();
    }
  });

  it('strict conflict does not save or reindex', async () => {
    const harness = await createLocalProjectHarness();
    const { fetchFn, calls } = watchFetch(url => {
      if (url.includes('/publication-plan')) {
        return jsonResponse(
          200,
          planBody('conflict', 'digest-stale', `schemas/${SHAPE_ID}.json`, 'publication_version_conflict')
        );
      }
      return jsonResponse(500, { message: 'write' });
    });
    try {
      writeValidEntityPackage(harness.projectDir);
      writeProjectShapes(harness.projectDir);
      const out = captureCliOutput();
      try {
        await runPush({ strict: true }, { ...harness.cliOptions, fetch_fn: fetchFn });
        expect(process.exitCode).toBe(2);
        expect(urlsIncluding(calls, '/publication-plan')).toHaveLength(1);
        expect(urlsIncluding(calls, '/workflow-bundle')).toHaveLength(0);
        expect(urlsIncluding(calls, '/reindex')).toHaveLength(0);
      } finally {
        out.restore();
      }
    } finally {
      await harness.destroy();
    }
  });

  it('strict save sends only the caller digest when the fresh plan differs', async () => {
    const harness = await createLocalProjectHarness();
    const { fetchFn, calls } = watchFetch(url => {
      if (url.includes('/publication-plan')) {
        return jsonResponse(200, planBody('new_version', 'fresh-digest', `schemas/${SHAPE_ID}.json`));
      }
      if (url.includes('/workflow-bundle')) {
        return jsonResponse(409, {
          message: 'Workflow bundle save failed',
          details: {
            error_code: 'publication_precondition_failed',
            message: 'Publication plan is stale. Preview again before saving.',
          },
        });
      }
      return undefined;
    });
    try {
      writeValidEntityPackage(harness.projectDir);
      writeProjectShapes(harness.projectDir);
      const out = captureCliOutput();
      try {
        await runPush(
          { strict: true, plan_digest: 'caller-digest', workflow_id: MOCK_IDS.workflow_id },
          { ...harness.cliOptions, fetch_fn: fetchFn }
        );
        expect(process.exitCode).toBe(2);
        const saves = urlsIncluding(calls, '/workflow-bundle');
        expect(saves).toHaveLength(1);
        const body = saves[0].body as Record<string, unknown>;
        expect(body.expected_plan_digest).toBe('caller-digest');
        expect(body.expected_content_hashes).toBeUndefined();
        expect(body.publication_mode).toBe('strict');
        expect(urlsIncluding(calls, '/reindex')).toHaveLength(0);
      } finally {
        out.restore();
      }
    } finally {
      await harness.destroy();
    }
  });

  it('strict new_version saves and reindexes once', async () => {
    const harness = await createLocalProjectHarness();
    const { fetchFn, calls } = watchFetch(url => {
      if (url.includes('/publication-plan')) {
        return jsonResponse(200, planBody('new_version', 'digest-next', `schemas/${SHAPE_ID}.json`));
      }
      if (url.includes('/workflow-bundle')) {
        return jsonResponse(200, {
          success: true,
          data: {
            success: true,
            workflow_id: MOCK_IDS.workflow_id,
            created_entities: [{ entity_type: 'schema', entity_id: SHAPE_ID, path: 'schemas' }],
          },
        });
      }
      if (url.includes('/reindex')) {
        return jsonResponse(200, { success: true, data: { reindexed: true } });
      }
      return undefined;
    });
    try {
      writeValidEntityPackage(harness.projectDir);
      writeProjectShapes(harness.projectDir);
      const out = captureCliOutput();
      try {
        await runPush({ strict: true }, { ...harness.cliOptions, fetch_fn: fetchFn });
        expect(process.exitCode ?? 0).toBe(0);
        expect(urlsIncluding(calls, '/workflow-bundle')).toHaveLength(1);
        expect(urlsIncluding(calls, '/reindex')).toHaveLength(1);
        expect(out.stdout).toContain('"strict": true');
      } finally {
        out.restore();
      }
    } finally {
      await harness.destroy();
    }
  });

  it('strict invalid JSON is exit 3 and issues no write when called without lint', async () => {
    const harness = await createLocalProjectHarness();
    try {
      writeValidEntityPackage(harness.projectDir);
      mkdirSync(join(harness.projectDir, 'schemas'), { recursive: true });
      writeFileSync(join(harness.projectDir, 'schemas', 'orders.json'), '{', 'utf-8');
      const out = captureCliOutput();
      try {
        await publishWorkflowsStrict({
          projectId: MOCK_IDS.project_id,
          instanceId: MOCK_IDS.instance_id,
          projectDir: harness.projectDir,
          workflowIds: [MOCK_IDS.workflow_id],
          client: {} as LoxtepClient,
        });
        expect(process.exitCode).toBe(3);
        const body = parseCliJson(out.stdout) as { strict: boolean; exit_code: number };
        expect(body).toMatchObject({ strict: true, exit_code: 3 });
      } finally {
        out.restore();
      }
    } finally {
      await harness.destroy();
    }
  });

  it('refuses --plan-digest when more than one workflow is selected', async () => {
    const harness = await createLocalProjectHarness();
    const { fetchFn, calls } = watchFetch(() => jsonResponse(500, { message: 'no' }));
    try {
      for (const id of ['wf-a', 'wf-b']) {
        const root = join(harness.projectDir, 'workflows', id);
        mkdirSync(root, { recursive: true });
        writeFileSync(join(root, 'workflow.json'), JSON.stringify({ workflow_id: id }), 'utf-8');
      }
      const out = captureCliOutput();
      try {
        await runPush(
          { strict: true, plan_digest: 'digest-1' },
          { ...harness.cliOptions, fetch_fn: fetchFn }
        );
        expect(process.exitCode).toBe(1);
        expect(out.stderr).toContain('--workflow-id');
        expect(urlsIncluding(calls, '/publication-plan')).toHaveLength(0);
        expect(urlsIncluding(calls, '/workflow-bundle')).toHaveLength(0);
      } finally {
        out.restore();
      }
    } finally {
      await harness.destroy();
    }
  });
});
