import { readAgentReportAccepted } from './agent-report';
import { createSessionApi } from './session';
import type { LoxtepHttpClient } from '../http/client';

const ACCEPTED = {
  submission_id: '33333333-3333-4333-8333-333333333333',
  status: 'submitted' as const,
  message: 'Report accepted.',
};

describe('readAgentReportAccepted', () => {
  it('reads the data envelope', () => {
    expect(readAgentReportAccepted({ success: true, data: ACCEPTED })).toEqual(ACCEPTED);
  });

  it('reads a bare acceptance body', () => {
    expect(readAgentReportAccepted(ACCEPTED)).toEqual(ACCEPTED);
  });

  it('rejects a body with no submission id', () => {
    expect(() => readAgentReportAccepted({ success: true, data: {} })).toThrow(/submission_id/);
  });
});

describe('session.submit_agent_report', () => {
  it('posts the report and defaults client_surface to sdk', async () => {
    const post = jest.fn().mockResolvedValue({ success: true, data: ACCEPTED });
    const http = { post } as unknown as LoxtepHttpClient;
    const session = createSessionApi(http);
    const result = await session.submit_agent_report({
      title: 'CLI list fails closed',
      summary: 'The list command exits before printing rows.',
      what_happened: 'Ran loxtep projects list after login.',
      surface: 'cli',
      command_or_operation: 'projects list',
    });
    expect(result).toEqual(ACCEPTED);
    expect(post).toHaveBeenCalledWith('/ai/agent-reports', {
      title: 'CLI list fails closed',
      summary: 'The list command exits before printing rows.',
      what_happened: 'Ran loxtep projects list after login.',
      surface: 'cli',
      command_or_operation: 'projects list',
      client_surface: 'sdk',
    });
  });

  it('keeps an explicit client_surface', async () => {
    const post = jest.fn().mockResolvedValue({ success: true, data: ACCEPTED });
    const http = { post } as unknown as LoxtepHttpClient;
    const session = createSessionApi(http);
    await session.submit_agent_report({
      title: 'CLI list fails closed',
      summary: 'The list command exits before printing rows.',
      what_happened: 'Ran loxtep projects list after login.',
      surface: 'cli',
      command_or_operation: 'projects list',
      client_surface: 'cli',
    });
    expect(post.mock.calls[0][1].client_surface).toBe('cli');
  });
});
