/**
 * CLI: loxtep plan, and the strict half of loxtep push.
 * Plan is read-only. Strict save sends the plan digest so a stale preview fails.
 */

import { findProjectDir } from '../project-context.js';
import { requireCliClient } from '../create-cli-client.js';
import {
  collectFlatBundle,
  collectProjectShapeContractFiles,
  listLocalWorkflowIds,
} from '../../client/workspace-package.js';
import { writePushManifestFromProjectDir } from '../../client/project-workspace-inventory.js';
import type { LoxtepClient } from '../../client/loxtep-client.js';
import type { PublicationPlan } from '../../client/workflows-types.js';
import {
  bundleShapeContractFiles,
  contentHashesFromPlan,
  decisionExitCode,
  declarationRows,
  failCliUsage,
  formatPushError,
  httpPublicationExitCode,
  prefixWorkflowShapeFiles,
  publicationErrorCode,
} from '../publication.js';

export interface PlanCmdOptions {
  configFilePath?: string;
  credentialsPath?: string;
  customerMcpPath?: string;
  debug?: boolean;
  cwd?: string;
  fetch_fn?: typeof fetch;
}

interface PlanStdout {
  command: 'plan';
  project_id: string;
  workflow_id: string | null;
  publication_mode: 'strict';
  plan_digest: string | null;
  declarations: PublicationPlan['declarations'];
  skipped_files: string[];
  exit_code: number;
}

function emitPlan(document: PlanStdout): void {
  console.log(JSON.stringify(document, null, 2));
  process.exitCode = document.exit_code;
}

function emitPlanFailure(exitCode: number, message: string, errorCode: string | null = null): void {
  console.error(message);
  console.log(
    JSON.stringify({
      command: 'plan',
      ok: false,
      exit_code: exitCode,
      error_code: errorCode,
      message,
    })
  );
  process.exitCode = exitCode;
}

interface CollectedPlan {
  files: Record<string, Record<string, unknown>>;
  projectFiles: Record<string, Record<string, unknown>>;
  workflowId: string | null;
  workflowCount: number;
}

function collectPlanFiles(projectDir: string, workflowIds: string[]): CollectedPlan {
  const projectFiles = collectProjectShapeContractFiles(projectDir);
  if (workflowIds.length === 1) {
    const workflowId = workflowIds[0];
    const shapes = bundleShapeContractFiles(collectFlatBundle(projectDir, workflowId));
    return { files: shapes, projectFiles, workflowId, workflowCount: 1 };
  }
  const files: Record<string, Record<string, unknown>> = {};
  for (const workflowId of workflowIds) {
    Object.assign(
      files,
      prefixWorkflowShapeFiles(workflowId, collectFlatBundle(projectDir, workflowId))
    );
  }
  return { files, projectFiles, workflowId: null, workflowCount: workflowIds.length };
}

/**
 * Read-only publication plan. Stdout is always the JSON document.
 * `--json` is accepted and does not change that document.
 */
export async function runPlan(
  params: {
    project_id?: string;
    workflow_id?: string;
    json?: boolean;
  } = {},
  options: PlanCmdOptions = {}
): Promise<void> {
  const cwd = options.cwd ?? process.cwd();
  const projectDir = findProjectDir(cwd) ?? cwd;
  const { client, config } = await requireCliClient(options);

  const projectId = params.project_id ?? config.project_id;
  if (!projectId) {
    failCliUsage('plan', 'Missing project_id. Run `loxtep init` and attach a project first.');
    return;
  }

  const workflowIds = params.workflow_id ? [params.workflow_id] : listLocalWorkflowIds(projectDir);

  let collected: CollectedPlan;
  try {
    collected = collectPlanFiles(projectDir, workflowIds);
  } catch (err) {
    if (err instanceof SyntaxError) {
      emitPlanFailure(3, `Invalid JSON in a Shape or contract file: ${err.message}`);
      return;
    }
    emitPlanFailure(1, err instanceof Error ? err.message : String(err));
    return;
  }

  const hasFiles =
    Object.keys(collected.files).length > 0 || Object.keys(collected.projectFiles).length > 0;
  if (!hasFiles) {
    console.error('No Shape or contract files to plan.');
    emitPlan({
      command: 'plan',
      project_id: projectId,
      workflow_id: collected.workflowId,
      publication_mode: 'strict',
      plan_digest: null,
      declarations: [],
      skipped_files: [],
      exit_code: 0,
    });
    return;
  }

  if (collected.workflowCount > 1) {
    console.error(
      'Plan covers every local workflow. Pass --workflow-id to produce a digest for loxtep push --strict.'
    );
  }

  let plan: PublicationPlan;
  try {
    plan = await client.build.workflows.plan_publication(projectId, {
      ...(Object.keys(collected.files).length > 0 ? { files: collected.files } : {}),
      ...(Object.keys(collected.projectFiles).length > 0
        ? { project_files: collected.projectFiles }
        : {}),
      publication_mode: 'strict',
    });
  } catch (err) {
    emitPlanFailure(httpPublicationExitCode(err), formatPushError(err), publicationErrorCode(err));
    return;
  }

  const exitCode = decisionExitCode(plan.declarations.map(declaration => declaration.decision));
  if (exitCode !== 0) {
    console.error(`Publication plan is blocked (exit ${exitCode}).`);
  }
  emitPlan({
    command: 'plan',
    project_id: projectId,
    workflow_id: collected.workflowId,
    publication_mode: 'strict',
    plan_digest: plan.plan_digest,
    declarations: plan.declarations,
    skipped_files: plan.skipped_files ?? [],
    exit_code: exitCode,
  });
}

interface PublicationRow {
  workflow_id: string;
  saved: boolean;
  plan_digest: string | null;
  decisions: Array<{ target: string; decision: string; error_code: string | null }>;
  exit_code: number;
  error?: string;
}

function emitStrict(document: {
  project_id: string;
  instance_id: string;
  pushed: Array<{ workflow_id: string; ok: boolean; error?: string }>;
  reindex: unknown;
  publication: PublicationRow[];
  exit_code: number;
}): void {
  console.log(
    JSON.stringify(
      {
        project_id: document.project_id,
        instance_id: document.instance_id,
        pushed: document.pushed,
        reindex: document.reindex,
        dry_run: false,
        strict: true,
        publication: document.publication,
        exit_code: document.exit_code,
      },
      null,
      2
    )
  );
  process.exitCode = document.exit_code;
}

/**
 * Plan each workflow, then strict-save when the plan can publish.
 * A blocking plan does not save or reindex. An all-no_op plan saves and skips reindex.
 * With no Shape or contract files, the digest is omitted so a connection-only bundle still applies.
 */
export async function publishWorkflowsStrict(input: {
  projectId: string;
  instanceId: string;
  projectDir: string;
  workflowIds: string[];
  planDigest?: string;
  skipReindex?: boolean;
  client: LoxtepClient;
}): Promise<void> {
  const { projectId, instanceId, projectDir, workflowIds, planDigest, client } = input;

  let projectFiles: Record<string, Record<string, unknown>>;
  let prepared: Array<{
    workflowId: string;
    files: Record<string, Record<string, unknown>>;
    shapes: Record<string, Record<string, unknown>>;
  }>;
  try {
    projectFiles = collectProjectShapeContractFiles(projectDir);
    prepared = workflowIds.map(workflowId => {
      const files = collectFlatBundle(projectDir, workflowId);
      return { workflowId, files, shapes: bundleShapeContractFiles(files) };
    });
  } catch (err) {
    const syntax = err instanceof SyntaxError;
    const message = syntax
      ? `Invalid JSON in a Shape or contract file: ${err.message}`
      : err instanceof Error
        ? err.message
        : String(err);
    console.error(message);
    emitStrict({
      project_id: projectId,
      instance_id: instanceId,
      pushed: [],
      reindex: null,
      publication: [],
      exit_code: syntax ? 3 : 1,
    });
    return;
  }

  const pushed: Array<{ workflow_id: string; ok: boolean; error?: string }> = [];
  const publication: PublicationRow[] = [];
  let attachedProjectFiles = false;
  let anyApply = false;
  let blocked = false;
  let exitCode = 0;

  for (const item of prepared) {
    if (blocked) break;
    const includeProjectFiles = !attachedProjectFiles && Object.keys(projectFiles).length > 0;
    const hasShapeInput =
      Object.keys(item.shapes).length > 0 ||
      (includeProjectFiles && Object.keys(projectFiles).length > 0);

    let plan: PublicationPlan | undefined;
    if (hasShapeInput) {
      try {
        plan = await client.build.workflows.plan_publication(projectId, {
          ...(Object.keys(item.shapes).length > 0 ? { files: item.shapes } : {}),
          ...(includeProjectFiles ? { project_files: projectFiles } : {}),
          publication_mode: 'strict',
        });
      } catch (err) {
        const code = httpPublicationExitCode(err);
        const message = formatPushError(err);
        console.error(`Failed to plan ${item.workflowId}: ${message}`);
        pushed.push({ workflow_id: item.workflowId, ok: false, error: message });
        publication.push({
          workflow_id: item.workflowId,
          saved: false,
          plan_digest: null,
          decisions: [],
          exit_code: code,
          error: message,
        });
        blocked = true;
        exitCode = code;
        break;
      }

      const decisionCode = decisionExitCode(plan.declarations.map(row => row.decision));
      if (decisionCode !== 0) {
        const message = `Publication plan for ${item.workflowId} is blocked (exit ${decisionCode}).`;
        console.error(message);
        pushed.push({ workflow_id: item.workflowId, ok: false, error: message });
        publication.push({
          workflow_id: item.workflowId,
          saved: false,
          plan_digest: plan.plan_digest,
          decisions: declarationRows(plan.declarations),
          exit_code: decisionCode,
          error: message,
        });
        blocked = true;
        exitCode = decisionCode;
        break;
      }
    }

    const declarations = plan?.declarations ?? [];
    let expectedDigest: string | undefined;
    let expectedHashes: Record<string, string> | undefined;
    if (declarations.length > 0) {
      if (planDigest !== undefined && plan && planDigest !== plan.plan_digest) {
        expectedDigest = planDigest;
      } else if (plan) {
        expectedDigest = planDigest ?? plan.plan_digest;
        expectedHashes = contentHashesFromPlan(plan);
      }
    } else if (planDigest !== undefined) {
      expectedDigest = planDigest;
    }

    try {
      console.error(`Pushing workflow ${item.workflowId}…`);
      await client.build.workflows.save_workflow_bundle(projectId, {
        instance_id: instanceId,
        files: item.files,
        dry_run: false,
        ...(includeProjectFiles ? { project_files: projectFiles } : {}),
        publication_mode: 'strict',
        ...(expectedDigest !== undefined ? { expected_plan_digest: expectedDigest } : {}),
        ...(expectedHashes !== undefined ? { expected_content_hashes: expectedHashes } : {}),
      });
      if (includeProjectFiles) attachedProjectFiles = true;
      const applies =
        declarations.length === 0 || declarations.some(row => row.decision !== 'no_op');
      if (applies) anyApply = true;
      pushed.push({ workflow_id: item.workflowId, ok: true });
      publication.push({
        workflow_id: item.workflowId,
        saved: true,
        plan_digest: plan?.plan_digest ?? null,
        decisions: declarationRows(declarations),
        exit_code: 0,
      });
    } catch (err) {
      const code = httpPublicationExitCode(err);
      const message = formatPushError(err);
      console.error(`Failed to push ${item.workflowId}: ${message}`);
      pushed.push({ workflow_id: item.workflowId, ok: false, error: message });
      publication.push({
        workflow_id: item.workflowId,
        saved: false,
        plan_digest: plan?.plan_digest ?? null,
        decisions: declarationRows(declarations),
        exit_code: code,
        error: message,
      });
      blocked = true;
      exitCode = code;
      break;
    }
  }

  let reindex: unknown = null;
  if (!blocked && anyApply && !input.skipReindex) {
    console.error('Reindexing project workspace…');
    try {
      reindex = await client.workspace.projects.reindex(projectId, { instance_id: instanceId });
    } catch (err) {
      console.error(
        `Warning: reindex failed (${err instanceof Error ? err.message : String(err)}). Deploy may need a moment or a manual reindex.`
      );
    }
  }

  if (!blocked) {
    try {
      writePushManifestFromProjectDir(projectDir, projectId);
    } catch (err) {
      console.error(
        `Warning: could not write local push manifest (${err instanceof Error ? err.message : String(err)}).`
      );
    }
    if (anyApply) {
      console.error('Push complete. Next: `loxtep deploy`.');
    } else {
      console.error('Strict push matched the current publication. Nothing new was written.');
    }
  }

  emitStrict({
    project_id: projectId,
    instance_id: instanceId,
    pushed,
    reindex,
    publication,
    exit_code: exitCode,
  });
}
