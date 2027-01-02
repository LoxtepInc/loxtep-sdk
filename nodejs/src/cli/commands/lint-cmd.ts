/**
 * CLI: loxtep lint [--workflow <id>]
 * Local package lint with strict publication preview for external Shape references.
 */

import {
  hasLocalEntityPackage,
  lintLocalPackage,
  type LintResult,
} from '../../lib/workspace-lint.js';
import { createCliClient } from '../create-cli-client.js';
import { decisionExitCode, formatPushError } from '../publication.js';
import { findProjectDir } from '../project-context.js';

export interface LintCmdOptions {
  cwd?: string;
  workflow_id?: string;
}

export function formatLintResult(result: LintResult): string[] {
  const lines: string[] = [];
  if (result.ok) {
    lines.push(`Lint passed (${result.files_checked} file(s) checked).`);
    return lines;
  }
  lines.push(`Lint failed (${result.issues.length} issue(s), ${result.files_checked} file(s) checked):`);
  for (const issue of result.issues) {
    lines.push(`  ${issue.path}: ${issue.message}`);
  }
  return lines;
}

/**
 * Run lint and return structured result (for deploy preflight / tests).
 * When no local entity package exists, returns ok (deploy TS-module path still applies).
 */
export function runLintCheck(options: LintCmdOptions = {}): LintResult {
  const cwd = options.cwd ?? process.cwd();
  const projectDir = findProjectDir(cwd) ?? cwd;

  if (!hasLocalEntityPackage(projectDir) && !options.workflow_id) {
    return {
      ok: true,
      files_checked: 0,
      issues: [],
    };
  }

  return lintLocalPackage({
    projectDir,
    workflow_id: options.workflow_id,
  });
}

async function lintWithPublicationPreview(projectDir: string, workflow_id?: string): Promise<LintResult> {
  const local = { projectDir, workflow_id };
  const projectFiles: Record<string, Record<string, unknown>> = {};
  const files: Record<string, Record<string, unknown>> = {};
  const pins = new Map<string, string>();
  const result = lintLocalPackage({
    ...local,
    onUnresolvedSchema(path, contract, versionId) {
      const targets = path.startsWith('workflows/') ? files : projectFiles;
      targets[path] = contract;
      pins.set(path, versionId);
    },
  });

  if (!pins.size) return result;
  const session = await createCliClient({ cwd: projectDir });
  if (!session?.config.project_id) return result;

  // Preview only contracts, so no proposed Shape can satisfy an external pin.
  const plan = await session.client.build.workflows.plan_publication(session.config.project_id, {
    publication_mode: 'strict',
    ...(Object.keys(projectFiles).length > 0 ? { project_files: projectFiles } : {}),
    ...(Object.keys(files).length > 0 ? { files } : {}),
  });
  const publishedSchemaVersionIds: string[] = [];
  for (const { target, kind, decision } of plan.declarations) {
    const pin = pins.get(target);
    if (pin && kind === 'contract' && decisionExitCode([decision]) === 0) {
      publishedSchemaVersionIds.push(pin);
    }
  }
  return publishedSchemaVersionIds.length
    ? lintLocalPackage({ ...local, publishedSchemaVersionIds })
    : result;
}

export async function runLint(options: LintCmdOptions = {}): Promise<void> {
  const cwd = options.cwd ?? process.cwd();
  const projectDir = findProjectDir(cwd) ?? cwd;

  if (!hasLocalEntityPackage(projectDir) && !options.workflow_id) {
    console.error('No local entity package found (workflows/*/workflow.json or connectors/).');
    console.error('Run `loxtep ingest provision` first, or pass --workflow <id>.');
    process.exitCode = 1;
    return;
  }

  let result: LintResult;
  try {
    result = await lintWithPublicationPreview(projectDir, options.workflow_id);
  } catch (err) {
    console.error(`Lint failed: ${formatPushError(err)}`);
    process.exitCode = 1;
    return;
  }

  for (const line of formatLintResult(result)) {
    if (result.ok) console.log(line);
    else console.error(line);
  }

  if (!result.ok) {
    process.exitCode = 1;
  }
}
