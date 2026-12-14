import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { LoxtepClient } from '../../client/loxtep-client';
import { parseAgentReportJson, runReportCommand } from './report-cmd';

const REPORT = {
  title: 'CLI list fails closed',
  summary: 'The list command exits before printing rows.',
  what_happened: 'Ran loxtep projects list after login.',
  surface: 'cli',
  command_or_operation: 'projects list',
  skill_name: 'loxtep-sdk',
};

function mockClient(): LoxtepClient & {
  session: { submit_agent_report: jest.Mock };
} {
  const submit_agent_report = jest.fn().mockResolvedValue({
    submission_id: '33333333-3333-4333-8333-333333333333',
    status: 'submitted',
    message: 'Report accepted.',
  });
  return {
    session: { submit_agent_report },
  } as unknown as LoxtepClient & { session: { submit_agent_report: jest.Mock } };
}

describe('parseAgentReportJson', () => {
  it('requires the fields a person needs to act', () => {
    const parsed = parseAgentReportJson(JSON.stringify({ title: 'Too small' }));
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.error).toMatch(/summary/);
  });

  it('sets client_surface to cli and drops a caller submission id', () => {
    const parsed = parseAgentReportJson(
      JSON.stringify({ ...REPORT, submission_id: '11111111-1111-4111-8111-111111111111', client_surface: 'mcp' })
    );
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.body.client_surface).toBe('cli');
      expect(parsed.body).not.toHaveProperty('submission_id');
    }
  });
});

describe('runReportCommand', () => {
  it('prints the submission id from a JSON file', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'loxtep-report-'));
    const file = join(dir, 'report.json');
    await writeFile(file, JSON.stringify(REPORT));
    const client = mockClient();
    const result = await runReportCommand(client, { file });
    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout[0]!)).toMatchObject({
      submission_id: '33333333-3333-4333-8333-333333333333',
      status: 'submitted',
    });
    expect(client.session.submit_agent_report).toHaveBeenCalledWith(
      expect.objectContaining({ client_surface: 'cli', command_or_operation: 'projects list' })
    );
  });

  it('names a missing file', async () => {
    const client = mockClient();
    const result = await runReportCommand(client, { file: '/tmp/does-not-exist-loxtep-report.json' });
    expect(result.exitCode).toBe(1);
    expect(result.stderr[0]).toMatch(/Could not read the report file/);
    expect(client.session.submit_agent_report).not.toHaveBeenCalled();
  });

  it('surfaces an API failure without an issue URL', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'loxtep-report-'));
    const file = join(dir, 'report.json');
    await writeFile(file, JSON.stringify(REPORT));
    const client = mockClient();
    client.session.submit_agent_report.mockRejectedValue(new Error('Validation failed'));
    const result = await runReportCommand(client, { file });
    expect(result.exitCode).toBe(1);
    expect(result.stderr[0]).toBe('Could not submit the report: Validation failed');
    expect(result.stdout).toEqual([]);
  });
});
