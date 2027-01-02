/**
 * Shared local workspace package discovery (SDK-first entity-JSON layout).
 *
 * Same layout `loxtep push` / entity-package deploy use — do not invent a
 * second package model for unpublished inventory.
 */

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Find local workflow packages under `workflows/<id>/` (SDK-first entity-JSON
 * layout, as written by `ingest`/`transform`/`delivery create`) — as opposed to
 * the code-first-cli flow's flat `.ts`/`.js` module files.
 */
export function listLocalWorkflowIds(projectDir: string): string[] {
  const workflowsRoot = join(projectDir, 'workflows');
  if (!existsSync(workflowsRoot)) return [];
  return readdirSync(workflowsRoot, { withFileTypes: true })
    .filter(d => d.isDirectory())
    .map(d => d.name)
    .filter(id => existsSync(join(workflowsRoot, id, 'workflow.json')));
}

/**
 * Collect the flat `save_workflow_bundle` files map for one workflow package.
 */
export function collectFlatBundle(
  projectDir: string,
  workflowId: string
): Record<string, Record<string, unknown>> {
  const root = join(projectDir, 'workflows', workflowId);
  const files: Record<string, Record<string, unknown>> = {};

  const workflowJson = JSON.parse(
    readFileSync(join(root, 'workflow.json'), 'utf8')
  ) as Record<string, unknown>;
  files['workflow.json'] = workflowJson;

  for (const entityDir of [
    'connections',
    'data-products',
    'transformations',
    'validations',
    'quality-rules',
    'schemas',
    'contracts',
  ] as const) {
    const dir = join(root, entityDir);
    if (!existsSync(dir)) continue;
    for (const name of readdirSync(dir)) {
      if (!name.endsWith('.json')) continue;
      const entity = JSON.parse(readFileSync(join(dir, name), 'utf8')) as Record<
        string,
        unknown
      >;
      files[`${entityDir}/${name}`] = entity;
    }
  }

  return files;
}

/**
 * Code-first CLI modules: flat `.ts`/`.js` files directly under `workflows/`.
 * Deploy discovers these separately from entity-JSON packages.
 */
export function listLocalWorkflowModuleFiles(projectDir: string): string[] {
  const workflowsRoot = join(projectDir, 'workflows');
  if (!existsSync(workflowsRoot)) return [];
  return readdirSync(workflowsRoot, { withFileTypes: true })
    .filter(d => d.isFile() && (d.name.endsWith('.ts') || d.name.endsWith('.js')))
    .map(d => d.name)
    .sort();
}

/**
 * Project-level schema JSON files under `schemas/` (when present).
 * Walks nested directories. Packaging and inventory use
 * {@link listProjectShapeContractFiles}, which keeps only top-level files.
 */
export function listLocalSchemaPackageFiles(projectDir: string): string[] {
  const schemasRoot = join(projectDir, 'schemas');
  if (!existsSync(schemasRoot)) return [];
  return walkJsonFilesRelative(schemasRoot, 'schemas');
}

/**
 * Project-level contract JSON files under `contracts/` (when present).
 * Walks nested directories. Packaging and inventory use
 * {@link listProjectShapeContractFiles}, which keeps only top-level files.
 */
export function listLocalContractPackageFiles(projectDir: string): string[] {
  const contractsRoot = join(projectDir, 'contracts');
  if (!existsSync(contractsRoot)) return [];
  return walkJsonFilesRelative(contractsRoot, 'contracts');
}

/**
 * Repo-relative path `loxtep push` sends as `project_files`.
 * Top-level only: `schemas/{id}.json` and `contracts/{id}.json`.
 * Nested JSON is not packaged. Workflow-local copies stay in
 * {@link collectFlatBundle} (`workflows/<id>/schemas|contracts/`).
 */
export const PROJECT_SHAPE_CONTRACT_REL_PATTERN = /^(schemas|contracts)\/[^/]+\.json$/;

export type ProjectShapeContractKind = 'schema' | 'contract';

/** `schema` or `contract` for a packaged project-root path, otherwise null. */
export function projectShapeContractKind(relPath: string): ProjectShapeContractKind | null {
  const rel = relPath.replace(/\\/g, '/');
  if (/^schemas\/[^/]+\.json$/.test(rel)) return 'schema';
  if (/^contracts\/[^/]+\.json$/.test(rel)) return 'contract';
  return null;
}

export function isProjectShapeContractPath(relPath: string): boolean {
  return projectShapeContractKind(relPath) != null;
}

/**
 * Sorted repo-relative paths that packaging and push inventory share.
 * Same set as {@link collectProjectShapeContractFiles} keys.
 */
export function listProjectShapeContractFiles(projectDir: string): string[] {
  return [...listLocalSchemaPackageFiles(projectDir), ...listLocalContractPackageFiles(projectDir)]
    .filter(rel => isProjectShapeContractPath(rel))
    .sort();
}

/**
 * Top-level `schemas/{id}.json` and `contracts/{id}.json` for workflow-bundle
 * `project_files`. Keys match {@link listProjectShapeContractFiles}.
 * Throws if a packaged file is not JSON.
 */
export function collectProjectShapeContractFiles(
  projectDir: string
): Record<string, Record<string, unknown>> {
  const files: Record<string, Record<string, unknown>> = {};
  for (const rel of listProjectShapeContractFiles(projectDir)) {
    files[rel] = JSON.parse(readFileSync(join(projectDir, rel), 'utf8')) as Record<
      string,
      unknown
    >;
  }
  return files;
}

/** True for a project-root Shape or contract path. Same rule as {@link collectProjectShapeContractFiles}. */
export function isProjectRootDeclarationPath(relPath: string): boolean {
  return isProjectShapeContractPath(relPath.trim());
}

/**
 * Read only the named project-root Shape and contract files.
 * Unnamed siblings and workflow files are not opened. A non-root path is omitted.
 * Throws SyntaxError when a named file is not JSON.
 */
export function readNamedProjectDeclarations(
  projectDir: string,
  targets: readonly string[]
): Record<string, Record<string, unknown>> {
  const files: Record<string, Record<string, unknown>> = {};
  for (const target of targets) {
    const rel = target.replace(/\\/g, '/').trim();
    if (!isProjectRootDeclarationPath(rel) || files[rel]) continue;
    const abs = join(projectDir, rel);
    if (!existsSync(abs)) continue;
    files[rel] = JSON.parse(readFileSync(abs, 'utf8')) as Record<string, unknown>;
  }
  return files;
}

function walkJsonFilesRelative(absDir: string, relPrefix: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(absDir, { withFileTypes: true })) {
    const abs = join(absDir, entry.name);
    const rel = `${relPrefix}/${entry.name}`;
    if (entry.isDirectory()) {
      out.push(...walkJsonFilesRelative(abs, rel));
    } else if (entry.isFile() && entry.name.endsWith('.json')) {
      out.push(rel);
    }
  }
  return out.sort();
}
