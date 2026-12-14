/**
 * CLI: loxtep report --file <path>
 *
 * Submits one product report. The JSON file uses the same fields as
 * POST /ai/agent-reports. This command sets client_surface to cli.
 * The printed result is the submission id and the acceptance message.
 */

import { readFile } from 'node:fs/promises';

import type { LoxtepClient } from '../../client/loxtep-client.js';
import {
  AGENT_REPORT_SURFACES,
  type SubmitAgentReportInput,
} from '../../client/agent-report-types.js';
import type { CliResult } from '../project-context.js';

export interface ReportCommandOptions {
  /** Path to the report JSON, or `-` to read stdin. */
  file: string;
}

const REQUIRED = ['title', 'summary', 'what_happened', 'surface', 'command_or_operation'] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

function requiredString(record: Record<string, unknown>, key: string): string | null {
  const value = record[key];
  if (typeof value !== 'string' || value.trim().length === 0) return null;
  return value;
}

export function parseAgentReportJson(raw: string): { ok: true; body: SubmitAgentReportInput } | { ok: false; error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, error: 'Report file is not valid JSON.' };
  }
  if (!isRecord(parsed)) {
    return { ok: false, error: 'Report JSON must be an object.' };
  }
  for (const key of REQUIRED) {
    if (requiredString(parsed, key) == null) {
      return { ok: false, error: `Report is missing ${key}.` };
    }
  }
  const surface = requiredString(parsed, 'surface')!;
  if (!(AGENT_REPORT_SURFACES as readonly string[]).includes(surface)) {
    return {
      ok: false,
      error: `Invalid surface '${surface}'. Must be one of: ${AGENT_REPORT_SURFACES.join(', ')}.`,
    };
  }
  const body: SubmitAgentReportInput = {
    title: requiredString(parsed, 'title')!,
    summary: requiredString(parsed, 'summary')!,
    what_happened: requiredString(parsed, 'what_happened')!,
    surface: surface as SubmitAgentReportInput['surface'],
    command_or_operation: requiredString(parsed, 'command_or_operation')!,
    client_surface: 'cli',
  };
  if (typeof parsed.expected === 'string') body.expected = parsed.expected;
  if (typeof parsed.error_text === 'string') body.error_text = parsed.error_text;
  if (typeof parsed.agent_name === 'string') body.agent_name = parsed.agent_name;
  if (typeof parsed.skill_name === 'string') body.skill_name = parsed.skill_name;
  if (Array.isArray(parsed.steps)) {
    if (!parsed.steps.every(step => typeof step === 'string')) {
      return { ok: false, error: 'Report steps must be an array of strings.' };
    }
    body.steps = parsed.steps;
  }
  if (parsed.installation != null) {
    if (!isRecord(parsed.installation)) {
      return { ok: false, error: 'Report installation must be an object.' };
    }
    body.installation = parsed.installation as SubmitAgentReportInput['installation'];
  }
  if (parsed.evidence != null) {
    if (!isRecord(parsed.evidence)) {
      return { ok: false, error: 'Report evidence must be an object.' };
    }
    body.evidence = parsed.evidence as SubmitAgentReportInput['evidence'];
  }
  return { ok: true, body };
}

async function readReportText(file: string): Promise<string> {
  if (file === '-') {
    const chunks: Buffer[] = [];
    for await (const chunk of process.stdin) {
      chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
    }
    return Buffer.concat(chunks).toString('utf8');
  }
  return readFile(file, 'utf8');
}

export async function runReportCommand(
  client: LoxtepClient,
  options: ReportCommandOptions
): Promise<CliResult> {
  let raw: string;
  try {
    raw = await readReportText(options.file);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return { exitCode: 1, stdout: [], stderr: [`Could not read the report file: ${message}`] };
  }
  const parsed = parseAgentReportJson(raw);
  if (!parsed.ok) {
    return { exitCode: 1, stdout: [], stderr: [parsed.error] };
  }
  try {
    const accepted = await client.session.submit_agent_report(parsed.body);
    return {
      exitCode: 0,
      stdout: [JSON.stringify(accepted, null, 2)],
      stderr: [],
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return { exitCode: 1, stdout: [], stderr: [`Could not submit the report: ${message}`] };
  }
}
