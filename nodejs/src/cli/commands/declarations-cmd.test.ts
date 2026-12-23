import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  captureCliOutput,
  createLocalProjectHarness,
  parseCliJson,
} from '../__tests__/cli-test-harness.js';
import { createPlatformMockFetch } from '../__tests__/mock-platform-api.js';
import { readNamedProjectDeclarations } from '../../client/workspace-package.js';
import { runPush } from './push-cmd.js';

const SHAPE = 'schemas/orders.json';
const SENTINEL = 'WORKFLOW_FILE_SENTINEL';
const UNOWNED = 'UNOWNED_CONTRACT_SENTINEL';

interface RecordedCall {
  url: string;
  body: unknown;
}

function writeJson(projectDir: string, rel: string, body: unknown): void {
  const full = join(projectDir, rel);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, typeof body === 'string' ? body : JSON.stringify(body), 'utf-8');
}

function writeDeclarationProject(projectDir: string): void {
  writeJson(projectDir, SHAPE, { name: 'Orders', version: '1.0.0' });
  writeJson(projectDir, 'contracts/other.json', { name: UNOWNED });
  writeJson(projectDir, 'schemas/broken.json', '{');
  writeJson(projectDir, 'workflows/wf/workflow.json', { marker: SENTINEL });
  writeJson(projectDir, 'workflows/wf/schemas/local.json', { marker: SENTINEL });
}

function declaration(decision: string, target: string): Record<string, unknown> {
  return {
    target,
    kind: 'schema',
    identity: { name: 'Orders' },
    current_version: decision === 'create' ? null : '1.0.0',
    proposed_version: '1.0.0',
    pin_change: null,
    contract_reference_change: null,
    decision,
    conflicts: [],
    error_code: null,
    content_hash: `hash-${target}`,
    current_content_hash: decision === 'create' ? null : 'hash-current',
  };
}

function publicationData(
  decision: string,
  digest: string,
  target: string,
  dryRun: boolean,
  wrote: boolean
): unknown {
  return {
    success: true,
    data: {
      dry_run: dryRun,
      wrote,
      workflow_writes: 0,
      publication_plan: {
        plan_digest: digest,
        skipped_files: [],
        declarations: [declaration(decision, target)],
      },
      affected: [
        {
          target,
          kind: 'schema',
          decision,
          schema_id: null,
          schema_version_id: null,
          contract_id: null,
          data_product_id: null,
          version: '1.0.0',
        },
      ],
    },
  };
}

function watchFetch(
  onDeclarations: (url: string, body: unknown) => Response | undefined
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
    if (url.includes('/declarations')) {
      const handled = onDeclarations(url, body);
      if (handled) return handled;
    }
    return base(input, init);
  };
  return { fetchFn, calls };
}

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function urlsIncluding(calls: RecordedCall[], part: string): RecordedCall[] {
  return calls.filter(call => call.url.includes(part));
}

async function withoutInstance(projectDir: string): Promise<void> {
  const projectPath = join(projectDir, '.loxtep', 'project.json');
  const project = JSON.parse(readFileSync(projectPath, 'utf-8')) as Record<string, unknown>;
  delete project.instance_id;
  writeFileSync(projectPath, JSON.stringify(project), 'utf-8');
}

describe('loxtep push --declarations-only', () => {
  afterEach(() => {
    process.exitCode = 0;
  });

  it('reads only the named root file', async () => {
    const harness = await createLocalProjectHarness();
    try {
      writeDeclarationProject(harness.projectDir);
      const files = readNamedProjectDeclarations(harness.projectDir, [SHAPE]);
      expect(Object.keys(files)).toEqual([SHAPE]);
      expect(JSON.stringify(files)).not.toContain(SENTINEL);
      expect(JSON.stringify(files)).not.toContain(UNOWNED);
    } finally {
      await harness.destroy();
    }
  });

  it('requires an explicit target and does not call the service', async () => {
    const fetchFn = jest.fn();
    const out = captureCliOutput();
    try {
      await runPush({ declarations_only: true }, { fetch_fn: fetchFn });
      expect(process.exitCode).toBe(1);
      expect(out.stdout).toContain('explicit declaration target');
      expect(out.stderr).toContain('explicit declaration target');
      expect(fetchFn).not.toHaveBeenCalled();
    } finally {
      out.restore();
    }
  });

  it('rejects a workflow path and a non-root file before any request', async () => {
    const fetchFn = jest.fn();
    const out = captureCliOutput();
    try {
      await runPush(
        { declarations_only: true, targets: ['workflows/wf/schemas/orders.json'] },
        { fetch_fn: fetchFn }
      );
      expect(process.exitCode).toBe(3);
      const body = parseCliJson(out.stdout) as { error_code: string; exit_code: number };
      expect(body.error_code).toBe('publication_workflow_not_allowed');
      expect(body.exit_code).toBe(3);
      expect(fetchFn).not.toHaveBeenCalled();

      process.exitCode = 0;
      await runPush(
        { declarations_only: true, targets: ['schemas/nested/orders.json'] },
        { fetch_fn: fetchFn }
      );
      expect(process.exitCode).toBe(3);
      expect(fetchFn).not.toHaveBeenCalled();
    } finally {
      out.restore();
    }
  });

  it('reports removal and rename before any request', async () => {
    const fetchFn = jest.fn();
    const out = captureCliOutput();
    try {
      await runPush(
        {
          declarations_only: true,
          targets: [SHAPE],
          remove_targets: [SHAPE],
        },
        { fetch_fn: fetchFn }
      );
      expect(process.exitCode).toBe(2);
      expect(parseCliJson(out.stdout)).toMatchObject({
        error_code: 'publication_removal_unsupported',
        exit_code: 2,
      });
      expect(out.stderr).toContain('not supported');
      expect(fetchFn).not.toHaveBeenCalled();

      process.exitCode = 0;
      await runPush(
        {
          declarations_only: true,
          targets: [SHAPE],
          renames: [`${SHAPE}:schemas/purchases.json`],
        },
        { fetch_fn: fetchFn }
      );
      expect(process.exitCode).toBe(2);
      expect(out.stdout).toContain('publication_rename_unsupported');
      expect(fetchFn).not.toHaveBeenCalled();
    } finally {
      out.restore();
    }
  });

  it('publishes one root file and sends no workflow file', async () => {
    const harness = await createLocalProjectHarness({ instance_id: '' });
    const { fetchFn, calls } = watchFetch(() =>
      jsonResponse(200, publicationData('create', 'digest-new', SHAPE, false, true))
    );
    try {
      writeDeclarationProject(harness.projectDir);
      await withoutInstance(harness.projectDir);
      const out = captureCliOutput();
      try {
        await runPush(
          { declarations_only: true, targets: [SHAPE] },
          { ...harness.cliOptions, fetch_fn: fetchFn, cwd: harness.projectDir }
        );
        expect(process.exitCode ?? 0).toBe(0);
        const posts = urlsIncluding(calls, '/declarations');
        expect(posts).toHaveLength(1);
        const body = posts[0].body as Record<string, unknown>;
        expect(body.targets).toEqual([SHAPE]);
        expect(Object.keys(body.project_files as object)).toEqual([SHAPE]);
        expect(body.dry_run).toBe(false);
        expect(body.publication_mode).toBe('draft');
        expect(JSON.stringify(body)).not.toContain(SENTINEL);
        expect(JSON.stringify(body)).not.toContain(UNOWNED);
        expect(JSON.stringify(body)).not.toContain('workflow');
        expect(urlsIncluding(calls, '/workflow-bundle')).toHaveLength(0);
        expect(urlsIncluding(calls, '/reindex')).toHaveLength(0);
        expect(urlsIncluding(calls, '/publication-plan')).toHaveLength(0);
        const printed = parseCliJson(out.stdout) as { wrote: boolean; workflow_writes: number };
        expect(printed.wrote).toBe(true);
        expect(printed.workflow_writes).toBe(0);
      } finally {
        out.restore();
      }
    } finally {
      await harness.destroy();
    }
  });

  it('dry-run posts once and writes nothing', async () => {
    const harness = await createLocalProjectHarness({ instance_id: '' });
    const { fetchFn, calls } = watchFetch(() =>
      jsonResponse(200, publicationData('create', 'digest-dry', SHAPE, true, false))
    );
    try {
      writeDeclarationProject(harness.projectDir);
      await withoutInstance(harness.projectDir);
      const out = captureCliOutput();
      try {
        await runPush(
          { declarations_only: true, targets: [SHAPE], dry_run: true },
          { ...harness.cliOptions, fetch_fn: fetchFn, cwd: harness.projectDir }
        );
        expect(process.exitCode ?? 0).toBe(0);
        expect(out.stderr).not.toContain('Instance id is required');
        const posts = urlsIncluding(calls, '/declarations');
        expect(posts).toHaveLength(1);
        expect(posts[0].body).toMatchObject({ dry_run: true, targets: [SHAPE] });
        expect(urlsIncluding(calls, '/workflow-bundle')).toHaveLength(0);
        expect(urlsIncluding(calls, '/reindex')).toHaveLength(0);
        const printed = parseCliJson(out.stdout) as {
          dry_run: boolean;
          wrote: boolean;
          workflow_writes: number;
          exit_code: number;
        };
        expect(printed.dry_run).toBe(true);
        expect(printed.wrote).toBe(false);
        expect(printed.workflow_writes).toBe(0);
        expect(printed.exit_code).toBe(0);
      } finally {
        out.restore();
      }
    } finally {
      await harness.destroy();
    }
  });

  it('strict retry of an identical plan posts the digest and does not write or reindex', async () => {
    const harness = await createLocalProjectHarness();
    const { fetchFn, calls } = watchFetch((_url, body) => {
      const dryRun = (body as { dry_run?: boolean }).dry_run === true;
      return jsonResponse(
        200,
        publicationData('no_op', 'digest-same', SHAPE, dryRun, false)
      );
    });
    try {
      writeDeclarationProject(harness.projectDir);
      const out = captureCliOutput();
      try {
        await runPush(
          { declarations_only: true, targets: [SHAPE], strict: true },
          { ...harness.cliOptions, fetch_fn: fetchFn, cwd: harness.projectDir }
        );
        expect(process.exitCode ?? 0).toBe(0);
        const posts = urlsIncluding(calls, '/declarations');
        expect(posts).toHaveLength(2);
        expect(posts[0].body).toMatchObject({ dry_run: true, publication_mode: 'strict' });
        expect(posts[1].body).toMatchObject({
          dry_run: false,
          publication_mode: 'strict',
          expected_plan_digest: 'digest-same',
          expected_content_hashes: { [SHAPE]: `hash-${SHAPE}` },
        });
        expect(JSON.stringify(posts[1].body)).not.toContain(SENTINEL);
        expect(urlsIncluding(calls, '/workflow-bundle')).toHaveLength(0);
        expect(urlsIncluding(calls, '/reindex')).toHaveLength(0);
        const printed = parseCliJson(out.stdout) as { wrote: boolean; workflow_writes: number };
        expect(printed.wrote).toBe(false);
        expect(printed.workflow_writes).toBe(0);
      } finally {
        out.restore();
      }
    } finally {
      await harness.destroy();
    }
  });

  it('a stale caller digest does not send content hashes and stops on 409', async () => {
    const harness = await createLocalProjectHarness();
    const { fetchFn, calls } = watchFetch((_url, body) => {
      const request = body as { dry_run?: boolean };
      if (request.dry_run === true) {
        return jsonResponse(200, publicationData('revise_same_version', 'fresh-digest', SHAPE, true, false));
      }
      return jsonResponse(409, {
        success: false,
        error: {
          message: 'Publication plan is stale. Nothing was written.',
          details: {
            error_code: 'publication_precondition_failed',
            workflow_writes: 0,
          },
        },
      });
    });
    try {
      writeDeclarationProject(harness.projectDir);
      const out = captureCliOutput();
      try {
        await runPush(
          {
            declarations_only: true,
            targets: [SHAPE],
            strict: true,
            plan_digest: 'caller-digest',
          },
          { ...harness.cliOptions, fetch_fn: fetchFn, cwd: harness.projectDir }
        );
        expect(process.exitCode).toBe(2);
        const posts = urlsIncluding(calls, '/declarations');
        expect(posts).toHaveLength(2);
        const write = posts[1].body as Record<string, unknown>;
        expect(write.expected_plan_digest).toBe('caller-digest');
        expect(write.expected_content_hashes).toBeUndefined();
        expect(urlsIncluding(calls, '/reindex')).toHaveLength(0);
        expect(urlsIncluding(calls, '/workflow-bundle')).toHaveLength(0);
        expect(parseCliJson(out.stdout)).toMatchObject({
          exit_code: 2,
          error_code: 'publication_precondition_failed',
        });
      } finally {
        out.restore();
      }
    } finally {
      await harness.destroy();
    }
  });
});
