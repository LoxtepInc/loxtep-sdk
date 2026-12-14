/**
 * Read the POST /ai/agent-reports acceptance body.
 * The API returns { success, data: { submission_id, status, message } }.
 */

import type { AgentReportAccepted } from './agent-report-types.js';

export function readAgentReportAccepted(res: unknown): AgentReportAccepted {
  const data =
    res && typeof res === 'object' && 'data' in res
      ? (res as { data?: unknown }).data
      : res;
  if (
    data &&
    typeof data === 'object' &&
    typeof (data as { submission_id?: unknown }).submission_id === 'string' &&
    (data as { submission_id: string }).submission_id.length > 0
  ) {
    const accepted = data as AgentReportAccepted;
    return {
      submission_id: accepted.submission_id,
      status: 'submitted',
      message: typeof accepted.message === 'string' ? accepted.message : '',
    };
  }
  throw new Error('Report was accepted but the response had no submission_id.');
}
