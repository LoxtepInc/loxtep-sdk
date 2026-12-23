/**
 * CLI: loxtep push --declarations-only — publish named project-root Shapes and
 * contracts. Does not upload a workflow, reindex, or deploy.
 */

import type { LoxtepClient } from '../../client/loxtep-client.js';
import type { PublicationPlan, PublishDeclarationsResult } from '../../client/workflows-types.js';
import { readNamedProjectDeclarations } from '../../client/workspace-package.js';
import { findProjectDir } from '../project-context.js';
import { requireCliClient, type CreateCliClientOptions } from '../create-cli-client.js';
import {
  contentHashesFromPlan,
  decisionExitCode,
  declarationTargetRefused,
  failCliPublication,
  failCliUsage,
  formatPushError,
  httpPublicationExitCode,
  normalizeDeclarationTarget,
  publicationErrorCode,
} from '../publication.js';

export interface DeclarationRenameFlag {
  from: string;
  to: string;
}

export interface DeclarationsCmdParams {
  project_id?: string;
  strict?: boolean;
  dry_run?: boolean;
  plan_digest?: string;
  targets?: string[];
  remove_targets?: string[];
  renames?: string[];
}

const TARGET_REQUIRED = 'An explicit declaration target is required. Pass --target.';
const WORKFLOW_REFUSED =
  'Only project-root Shape and contract files can be published. Nothing was written.';
const REMOVAL_REFUSED = 'Removing a Shape or contract is not supported. Nothing was written.';
const RENAME_REFUSED = 'Renaming a Shape or contract is not supported. Nothing was written.';

function blankFlag(values: string[] | undefined): boolean {
  return (values ?? []).some(value => value.trim() === '' || value.startsWith('--'));
}

function uniqueNormalized(values: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of values) {
    const key = normalizeDeclarationTarget(value);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(key);
  }
  return out;
}

function parseRenames(values: string[]): DeclarationRenameFlag[] | undefined {
  const renames: DeclarationRenameFlag[] = [];
  for (const value of values) {
    const splitAt = value.indexOf(':');
    if (splitAt <= 0 || splitAt === value.length - 1) {
      failCliUsage('push', '--rename needs from:to.');
      return undefined;
    }
    renames.push({
      from: normalizeDeclarationTarget(value.slice(0, splitAt)),
      to: normalizeDeclarationTarget(value.slice(splitAt + 1)),
    });
  }
  return renames;
}

function emitDeclarations(document: {
  project_id: string;
  publication_mode: 'draft' | 'strict';
  dry_run: boolean;
  wrote: boolean;
  workflow_writes: number;
  plan_digest: string | null;
  declarations: PublicationPlan['declarations'];
  affected: PublishDeclarationsResult['affected'];
  exit_code: number;
}): void {
  console.log(
    JSON.stringify(
      {
        command: 'push',
        declarations_only: true,
        project_id: document.project_id,
        publication_mode: document.publication_mode,
        dry_run: document.dry_run,
        wrote: document.wrote,
        workflow_writes: document.workflow_writes,
        plan_digest: document.plan_digest,
        declarations: document.declarations,
        affected: document.affected,
        exit_code: document.exit_code,
      },
      null,
      2
    )
  );
  process.exitCode = document.exit_code;
}

function emitResult(
  projectId: string,
  mode: 'draft' | 'strict',
  result: PublishDeclarationsResult,
  exitCode: number
): void {
  const plan = result.publication_plan;
  emitDeclarations({
    project_id: projectId,
    publication_mode: mode,
    dry_run: result.dry_run,
    wrote: result.wrote,
    workflow_writes: result.workflow_writes,
    plan_digest: plan?.plan_digest ?? null,
    declarations: plan?.declarations ?? [],
    affected: result.affected ?? [],
    exit_code: exitCode,
  });
}

/**
 * Publish an explicit list of project-root files.
 * A missing target, a workflow path, and a removal or rename stop before any request
 * that would write. `--dry-run` posts `dry_run: true` and does not write.
 */
export async function runDeclarationsOnly(
  params: DeclarationsCmdParams,
  options: CreateCliClientOptions = {}
): Promise<void> {
  if (blankFlag(params.targets)) {
    failCliUsage('push', '--target needs a value.');
    return;
  }
  if (blankFlag(params.remove_targets)) {
    failCliUsage('push', '--remove-target needs a value.');
    return;
  }
  if (blankFlag(params.renames)) {
    failCliUsage('push', '--rename needs a value.');
    return;
  }

  const targets = uniqueNormalized(params.targets ?? []);
  if (targets.length === 0) {
    failCliUsage('push', TARGET_REQUIRED);
    return;
  }

  const removeTargets = uniqueNormalized(params.remove_targets ?? []);
  const renames = parseRenames(params.renames ?? []);
  if (renames === undefined) return;

  const refused = [
    ...targets,
    ...removeTargets,
    ...renames.flatMap(rename => [rename.from, rename.to]),
  ].filter(declarationTargetRefused);
  if (refused.length > 0) {
    failCliPublication('push', 3, 'publication_workflow_not_allowed', WORKFLOW_REFUSED);
    return;
  }

  if (removeTargets.length > 0) {
    failCliPublication('push', 2, 'publication_removal_unsupported', REMOVAL_REFUSED);
    return;
  }
  if (renames.length > 0) {
    failCliPublication('push', 2, 'publication_rename_unsupported', RENAME_REFUSED);
    return;
  }

  const cwd = options.cwd ?? process.cwd();
  const projectDir = findProjectDir(cwd) ?? cwd;
  const { client, config } = await requireCliClient(options);
  const projectId = params.project_id ?? config.project_id;
  if (!projectId) {
    failCliUsage('push', 'Missing project_id. Run `loxtep init` and attach a project first.');
    return;
  }

  let projectFiles: Record<string, Record<string, unknown>>;
  try {
    projectFiles = readNamedProjectDeclarations(projectDir, targets);
  } catch (err) {
    if (err instanceof SyntaxError) {
      failCliPublication(
        'push',
        3,
        'publication_invalid_raw_json',
        `Invalid JSON in a Shape or contract file: ${err.message}`
      );
      return;
    }
    failCliPublication('push', 1, null, err instanceof Error ? err.message : String(err));
    return;
  }

  for (const target of targets) {
    if (!projectFiles[target]) {
      failCliPublication(
        'push',
        3,
        'publication_declaration_missing',
        `Declaration ${target} was not found. Nothing was written.`
      );
      return;
    }
  }

  const mode = params.strict ? 'strict' : 'draft';
  const posted = await postDeclarations(client, projectId, {
    targets,
    project_files: projectFiles,
    publication_mode: mode,
    dry_run: params.dry_run === true || params.strict === true,
    ...(params.dry_run && params.strict && params.plan_digest !== undefined
      ? { expected_plan_digest: params.plan_digest }
      : {}),
  });
  if (!posted) return;

  if (params.dry_run) {
    const exitCode = decisionExitCode(
      (posted.publication_plan?.declarations ?? []).map(row => row.decision)
    );
    if (exitCode !== 0) {
      console.error(`Declaration preview is blocked (exit ${exitCode}).`);
    }
    emitResult(projectId, mode, posted, exitCode);
    return;
  }

  if (!params.strict) {
    const exitCode = decisionExitCode(
      (posted.publication_plan?.declarations ?? []).map(row => row.decision)
    );
    emitResult(projectId, mode, posted, exitCode);
    return;
  }

  const plan = posted.publication_plan;
  if (!plan) {
    failCliPublication(
      'push',
      1,
      null,
      'Declaration preview did not include a publication plan. Nothing was written.'
    );
    return;
  }
  const decisionCode = decisionExitCode(plan.declarations.map(row => row.decision));
  if (decisionCode !== 0) {
    console.error(`Declaration preview is blocked (exit ${decisionCode}). Nothing was written.`);
    emitResult(projectId, mode, { ...posted, wrote: false, dry_run: true }, decisionCode);
    return;
  }

  let expectedDigest: string | undefined;
  let expectedHashes: Record<string, string> | undefined;
  if (params.plan_digest !== undefined && params.plan_digest !== plan.plan_digest) {
    expectedDigest = params.plan_digest;
  } else {
    expectedDigest = params.plan_digest ?? plan.plan_digest;
    if (plan.declarations.length > 0) expectedHashes = contentHashesFromPlan(plan);
  }

  const written = await postDeclarations(client, projectId, {
    targets,
    project_files: projectFiles,
    publication_mode: 'strict',
    dry_run: false,
    ...(expectedDigest !== undefined ? { expected_plan_digest: expectedDigest } : {}),
    ...(expectedHashes !== undefined ? { expected_content_hashes: expectedHashes } : {}),
  });
  if (!written) return;
  emitResult(projectId, 'strict', written, 0);
}

async function postDeclarations(
  client: LoxtepClient,
  projectId: string,
  input: {
    targets: string[];
    project_files: Record<string, Record<string, unknown>>;
    publication_mode: 'draft' | 'strict';
    dry_run: boolean;
    expected_plan_digest?: string;
    expected_content_hashes?: Record<string, string>;
  }
): Promise<PublishDeclarationsResult | undefined> {
  try {
    return await client.build.workflows.publish_declarations(projectId, input);
  } catch (err) {
    failCliPublication(
      'push',
      httpPublicationExitCode(err),
      publicationErrorCode(err),
      formatPushError(err)
    );
    return undefined;
  }
}
