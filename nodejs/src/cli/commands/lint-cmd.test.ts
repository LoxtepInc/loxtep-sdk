/**
 * Unit tests for `loxtep lint` helpers.
 */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { formatLintResult, runLint, runLintCheck } from './lint-cmd.js';
import type { LintResult } from '../../lib/workspace-lint.js';

import { createCliClient } from '../create-cli-client.js';

jest.mock('../create-cli-client.js', () => ({ createCliClient: jest.fn() }));

describe('formatLintResult', () => {
  it('formats ok results', () => {
    const result: LintResult = { ok: true, files_checked: 3, issues: [] };
    expect(formatLintResult(result)).toEqual(['Lint passed (3 file(s) checked).']);
  });

  it('formats fail results with issue paths', () => {
    const result: LintResult = {
      ok: false,
      files_checked: 2,
      issues: [
        { path: 'workflows/wf/workflow.json', severity: 'error', message: 'missing name' },
      ],
    };
    const lines = formatLintResult(result);
    expect(lines[0]).toContain('Lint failed (1 issue(s)');
    expect(lines[1]).toContain('workflows/wf/workflow.json: missing name');
  });
});

describe('runLintCheck / runLint', () => {
  let tmpDir: string;

  beforeEach(() => {
    process.exitCode = 0;
    tmpDir = mkdtempSync(join(tmpdir(), 'loxtep-lint-cmd-'));
  });

  afterEach(() => {
    jest.restoreAllMocks();
    rmSync(tmpDir, { recursive: true, force: true });
    process.exitCode = 0;
  });

  it('runLintCheck returns ok when no local entity package', () => {
    const result = runLintCheck({ cwd: tmpDir });
    expect(result).toEqual({ ok: true, files_checked: 0, issues: [] });
  });

  it.each([
    ['no_op', '615b1058-6c87-4d14-b1ca-ae31e46eb487', 'wf', 0],
    ['no_op', '26859cbd-0c70-4494-9261-775610c78622', undefined, 0],
    ['invalid', '26859cbd-0c70-4494-9261-775610c78622', undefined, 1],
    ['offline', '615b1058-6c87-4d14-b1ca-ae31e46eb487', undefined, 1],
  ] as const)('checks %s Shape pin %s', async (decision, pin, workflow_id, exitCode) => {
    const contract = {
      contract_id: '11111111-1111-4111-8111-111111111111',
      organization_id: '22222222-2222-4222-8222-222222222222',
      data_product_id: '33333333-3333-4333-8333-333333333333',
      name: 'Orders contract',
      version: '1.0.0',
      status: 'draft',
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
      schema_ref: { schema_version_id: pin, version: '1.0.1', format: 'json-schema' },
    };
    const target = `contracts/${contract.contract_id}.json`;
    mkdirSync(join(tmpDir, 'contracts'));
    writeFileSync(join(tmpDir, target), JSON.stringify(contract));
    const plan = jest.fn().mockResolvedValue({
      declarations: [{ target, kind: 'contract', decision }],
    });
    (createCliClient as jest.Mock).mockResolvedValueOnce(decision === 'offline' ? null : {
      config: { project_id: 'project' },
      client: { build: { workflows: { plan_publication: plan } } },
    });
    const errors = jest.spyOn(console, 'error').mockImplementation(() => {});
    jest.spyOn(console, 'log').mockImplementation(() => {});

    await runLint({ cwd: tmpDir, workflow_id });

    expect(process.exitCode).toBe(exitCode);
    if (exitCode) expect(errors.mock.calls.flat().join(' ')).toContain(pin);
    if (decision === 'offline') expect(plan).not.toHaveBeenCalled();
    else expect(plan).toHaveBeenCalledWith('project', {
      publication_mode: 'strict',
      project_files: { [target]: contract },
    });
  });

  it('runLint exits 1 when no local entity package', async () => {
    const errSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    await runLint({ cwd: tmpDir });
    expect(process.exitCode).toBe(1);
    expect(errSpy.mock.calls.flat().join(' ')).toContain('No local entity package found');
    errSpy.mockRestore();
  });
});
