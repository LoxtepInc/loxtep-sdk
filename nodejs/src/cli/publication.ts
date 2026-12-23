/**
 * Publication plan helpers shared by `loxtep plan` and `loxtep push --strict`.
 *
 * Strict save re-plans prepared bundle entries in import order (schemas, then
 * contracts, stable within a type) and then project_files. A plan that will be
 * sent as expected_plan_digest must use that same key order.
 */

import { LoxtepError } from '../errors/base.js';
import { sanitizePlatformErrorMessage } from '../errors/sanitize-message.js';
import type { PublicationPlan, PublicationPlanDeclaration } from '../client/workflows-types.js';

const SCHEMA_KEY = /^schemas\/[^/]+\.json$/;
const CONTRACT_KEY = /^contracts\/[^/]+\.json$/;

/** Shape and contract keys only, schemas before contracts, original order within each. */
export function bundleShapeContractFiles(
  files: Record<string, Record<string, unknown>>
): Record<string, Record<string, unknown>> {
  const schemas: Array<[string, Record<string, unknown>]> = [];
  const contracts: Array<[string, Record<string, unknown>]> = [];
  for (const entry of Object.entries(files)) {
    if (SCHEMA_KEY.test(entry[0])) schemas.push(entry);
    else if (CONTRACT_KEY.test(entry[0])) contracts.push(entry);
  }
  return Object.fromEntries([...schemas, ...contracts]);
}

/** Preview keys for several workflows. That digest is not a save precondition. */
export function prefixWorkflowShapeFiles(
  workflowId: string,
  files: Record<string, Record<string, unknown>>
): Record<string, Record<string, unknown>> {
  const out: Record<string, Record<string, unknown>> = {};
  for (const [key, value] of Object.entries(bundleShapeContractFiles(files))) {
    out[`workflows/${workflowId}/${key}`] = value;
  }
  return out;
}

export function contentHashesFromPlan(plan: PublicationPlan): Record<string, string> {
  const hashes: Record<string, string> = {};
  for (const declaration of plan.declarations) {
    hashes[declaration.target] = declaration.content_hash;
  }
  return hashes;
}

/** conflict 2, then forbidden 4, then invalid 3. Publishable decisions are 0. */
export function decisionExitCode(decisions: readonly string[]): number {
  if (decisions.includes('conflict')) return 2;
  if (decisions.includes('forbidden')) return 4;
  if (decisions.includes('invalid')) return 3;
  return 0;
}

const ERROR_EXIT: Record<string, number> = {
  publication_version_conflict: 2,
  publication_target_ambiguous: 2,
  publication_precondition_failed: 2,
  publication_removal_unsupported: 2,
  publication_rename_unsupported: 2,
  publication_request_invalid: 3,
  publication_invalid_raw_json: 3,
  publication_database_required: 3,
  publication_target_required: 3,
  publication_declaration_missing: 3,
  publication_workflow_not_allowed: 3,
  publication_forbidden: 4,
  publication_target_unavailable: 4,
};

const ROOT_DECLARATION = /^(schemas|contracts)\/[^/]+\.json$/;

export function normalizeDeclarationTarget(target: string): string {
  return target.replace(/\\/g, '/').trim();
}

/** Workflow paths and any non-root file are refused before a declarations request. */
export function declarationTargetRefused(target: string): boolean {
  const key = normalizeDeclarationTarget(target);
  if (!key) return true;
  if (
    key === 'workflow.json' ||
    key.endsWith('/workflow.json') ||
    key.startsWith('workflows/') ||
    key.includes('/workflows/')
  ) {
    return true;
  }
  return !ROOT_DECLARATION.test(key);
}

export function publicationErrorCode(err: unknown): string | null {
  if (!(err instanceof LoxtepError) || !err.details) return null;
  if (typeof err.details.error_code === 'string') return err.details.error_code;
  const nested = err.details.details;
  if (nested && typeof nested === 'object' && typeof (nested as { error_code?: unknown }).error_code === 'string') {
    return (nested as { error_code: string }).error_code;
  }
  return null;
}

/** Map a publication HTTP error to a CI exit code. Other failures are 1. */
export function httpPublicationExitCode(err: unknown): number {
  const code = publicationErrorCode(err);
  if (code && code in ERROR_EXIT) return ERROR_EXIT[code];
  const status = err instanceof LoxtepError ? err.status_code : undefined;
  if (status === 409) return 2;
  if (status === 400) return 3;
  if (status === 403) return 4;
  return 1;
}

/** Prefer details.error when the top-level message is an opaque wrapper. */
export function formatPushError(err: unknown): string {
  let message: string;
  if (err instanceof LoxtepError) {
    const detail =
      (typeof err.details?.error === 'string' && err.details.error.trim()) ||
      (typeof err.details?.message === 'string' && err.details.message.trim()) ||
      undefined;
    if (detail && detail !== err.message && !err.message.includes(detail)) {
      message = `${err.message}: ${detail}`;
    } else {
      message = err.message;
    }
  } else {
    message = err instanceof Error ? err.message : String(err);
  }
  return sanitizePlatformErrorMessage(message);
}

export function failCliUsage(command: 'plan' | 'push', message: string): void {
  console.error(message);
  console.log(
    JSON.stringify({ command, ok: false, exit_code: 1, error_code: null, message })
  );
  process.exitCode = 1;
}

export function failCliPublication(
  command: 'plan' | 'push',
  exitCode: number,
  errorCode: string | null,
  message: string
): void {
  console.error(message);
  console.log(
    JSON.stringify({ command, ok: false, exit_code: exitCode, error_code: errorCode, message })
  );
  process.exitCode = exitCode;
}

export function declarationRows(
  declarations: PublicationPlanDeclaration[]
): Array<{ target: string; decision: string; error_code: string | null }> {
  return declarations.map(declaration => ({
    target: declaration.target,
    decision: declaration.decision,
    error_code: declaration.error_code,
  }));
}
