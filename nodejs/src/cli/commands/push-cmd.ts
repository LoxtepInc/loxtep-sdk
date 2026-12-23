/**
 * CLI: loxtep push — upload local workflow packages to workspace S3 (save_workflow_bundle),
 * then trigger project reindex so deploy sees new workflows.
 */

import { findProjectDir } from '../project-context.js';
import { requireCliClient } from '../create-cli-client.js';
import {
  collectFlatBundle,
  collectProjectShapeContractFiles,
  listLocalWorkflowIds,
} from '../../client/workspace-package.js';
import { writePushManifestFromProjectDir } from '../../client/project-workspace-inventory.js';
import { formatLintResult, runLintCheck } from './lint-cmd.js';
import { failCliUsage, formatPushError } from '../publication.js';
import { publishWorkflowsStrict, runPlan } from './plan-cmd.js';
import { runDeclarationsOnly } from './declarations-cmd.js';

export { formatPushError };

export interface PushCmdOptions {
  configFilePath?: string;
  credentialsPath?: string;
  customerMcpPath?: string;
  debug?: boolean;
  cwd?: string;
  fetch_fn?: typeof fetch;
}

/** @deprecated Prefer `../../client/workspace-package.js` — re-exported for existing imports. */
export { collectFlatBundle, listLocalWorkflowIds };

/**
 * Push all local workflow packages via save_workflow_bundle, then reindex the project.
 * `--plan` previews publication and does not write. `--strict` sends the plan digest.
 */
export async function runPush(
  params: {
    project_id?: string;
    instance_id?: string;
    workflow_id?: string;
    dry_run?: boolean;
    skip_reindex?: boolean;
    plan?: boolean;
    strict?: boolean;
    plan_digest?: string;
    plan_digest_flag?: boolean;
    json?: boolean;
    declarations_only?: boolean;
    targets?: string[];
    remove_targets?: string[];
    renames?: string[];
  } = {},
  options: PushCmdOptions = {}
): Promise<void> {
  const hasDeclarationFlags =
    (params.targets?.length ?? 0) > 0 ||
    (params.remove_targets?.length ?? 0) > 0 ||
    (params.renames?.length ?? 0) > 0;
  if (hasDeclarationFlags && !params.declarations_only) {
    failCliUsage('push', '--target, --remove-target, and --rename require --declarations-only.');
    return;
  }
  if (params.declarations_only) {
    if (params.plan) {
      failCliUsage('push', '--declarations-only cannot be combined with --plan.');
      return;
    }
    if ((params.plan_digest_flag || params.plan_digest !== undefined) && !params.strict) {
      failCliUsage('push', '--plan-digest is only valid with --strict.');
      return;
    }
    if (
      params.strict &&
      params.plan_digest_flag &&
      (params.plan_digest === undefined || params.plan_digest.startsWith('--'))
    ) {
      failCliUsage('push', '--plan-digest needs a value.');
      return;
    }
    await runDeclarationsOnly(params, options);
    return;
  }

  if (params.plan && params.strict) {
    failCliUsage('push', '--plan cannot be combined with --strict.');
    return;
  }
  if (params.plan && params.dry_run) {
    failCliUsage('push', '--plan cannot be combined with --dry-run.');
    return;
  }
  if (params.strict && params.dry_run) {
    failCliUsage('push', '--strict cannot be combined with --dry-run.');
    return;
  }
  if ((params.plan_digest_flag || params.plan_digest !== undefined) && !params.strict) {
    failCliUsage('push', '--plan-digest is only valid with --strict.');
    return;
  }
  if (
    params.strict &&
    params.plan_digest_flag &&
    (params.plan_digest === undefined || params.plan_digest.startsWith('--'))
  ) {
    failCliUsage('push', '--plan-digest needs a value.');
    return;
  }

  if (params.plan) {
    await runPlan(
      {
        project_id: params.project_id,
        workflow_id: params.workflow_id,
        json: params.json,
      },
      options
    );
    return;
  }

  const cwd = options.cwd ?? process.cwd();
  const projectDir = findProjectDir(cwd) ?? cwd;
  const { client, config } = await requireCliClient(options);

  const projectId = params.project_id ?? config.project_id;
  if (!projectId) {
    console.error('Missing project_id. Run `loxtep init` and attach a project first.');
    process.exitCode = 1;
    return;
  }

  const instanceId = (params.instance_id ?? config.instance_id)?.trim();
  if (!instanceId) {
    console.error('Instance id is required for push. Pass --instance-id or run `loxtep attach`.');
    process.exitCode = 1;
    return;
  }

  const workflowIds = params.workflow_id
    ? [params.workflow_id]
    : listLocalWorkflowIds(projectDir);

  if (workflowIds.length === 0) {
    console.error('No local workflows found under workflows/. Run ingest/transform/delivery create first.');
    process.exitCode = 1;
    return;
  }

  if (params.strict && params.plan_digest !== undefined && workflowIds.length !== 1) {
    failCliUsage('push', '--plan-digest needs exactly one workflow. Pass --workflow-id.');
    return;
  }

  // Same entity-package rules as `loxtep deploy` — refuse before any mutation.
  const lint = runLintCheck({
    cwd: projectDir,
    workflow_id: params.workflow_id,
  });
  if (!lint.ok) {
    console.error('Push refused: local entity package failed lint.');
    for (const line of formatLintResult(lint)) {
      console.error(line);
    }
    process.exitCode = 1;
    return;
  }

  if (params.strict) {
    await publishWorkflowsStrict({
      projectId,
      instanceId,
      projectDir,
      workflowIds,
      planDigest: params.plan_digest,
      skipReindex: params.skip_reindex,
      client,
    });
    return;
  }

  const results: Array<{ workflow_id: string; ok: boolean; error?: string }> = [];
  const projectFiles = collectProjectShapeContractFiles(projectDir);
  let attachedProjectFiles = false;

  for (const workflowId of workflowIds) {
    const files = collectFlatBundle(projectDir, workflowId);
    const includeProjectFiles = !attachedProjectFiles && Object.keys(projectFiles).length > 0;
    if (params.dry_run) {
      const projectNote = includeProjectFiles ? `, ${Object.keys(projectFiles).length} project files` : '';
      console.error(
        `[dry-run] would push workflow ${workflowId} (${Object.keys(files).length} files${projectNote})`
      );
      if (includeProjectFiles) attachedProjectFiles = true;
      results.push({ workflow_id: workflowId, ok: true });
      continue;
    }

    try {
      console.error(`Pushing workflow ${workflowId}…`);
      await client.build.workflows.save_workflow_bundle(projectId, {
        instance_id: instanceId,
        files,
        dry_run: false,
        ...(includeProjectFiles ? { project_files: projectFiles } : {}),
      });
      if (includeProjectFiles) attachedProjectFiles = true;
      results.push({ workflow_id: workflowId, ok: true });
    } catch (err) {
      const message = formatPushError(err);
      results.push({ workflow_id: workflowId, ok: false, error: message });
      console.error(`Failed to push ${workflowId}: ${message}`);
    }
  }

  const failed = results.filter(r => !r.ok);
  if (failed.length > 0) {
    process.exitCode = 1;
  }

  let reindex: unknown;
  if (!params.dry_run && !params.skip_reindex && failed.length === 0) {
    console.error('Reindexing project workspace…');
    try {
      reindex = await client.workspace.projects.reindex(projectId, { instance_id: instanceId });
    } catch (err) {
      console.error(
        `Warning: reindex failed (${err instanceof Error ? err.message : String(err)}). Deploy may need a moment or a manual reindex.`
      );
    }
  }

  console.log(
    JSON.stringify(
      {
        project_id: projectId,
        instance_id: instanceId,
        pushed: results,
        reindex,
        dry_run: params.dry_run ?? false,
      },
      null,
      2
    )
  );

  if (failed.length === 0 && !params.dry_run) {
    try {
      writePushManifestFromProjectDir(projectDir, projectId);
    } catch (err) {
      console.error(
        `Warning: could not write local push manifest (${err instanceof Error ? err.message : String(err)}).`
      );
    }
    console.error('Push complete. Next: `loxtep deploy`.');
  }
}
