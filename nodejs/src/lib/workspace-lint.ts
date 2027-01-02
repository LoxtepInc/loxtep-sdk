/**
 * Offline lint of a local Loxtep project package (entity schemas + relationships +
 * project-scoped workflow/data-product name uniqueness).
 */

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { EntityType, validateEntity } from './entity-json-schemas/index.js';

export interface LintIssue {
  path: string;
  severity: 'error';
  message: string;
}

export interface LintResult {
  ok: boolean;
  issues: LintIssue[];
  files_checked: number;
}

export interface LintOptions {
  /** Project root (contains workflows/, connectors/). */
  projectDir: string;
  /** When set, only lint this workflow directory under workflows/<id>/. */
  workflow_id?: string;
  /**
   * Shape version ids already published for this org. Offline lint cannot see them.
   * A contract may bind one of these without a local schema file.
   */
  publishedSchemaVersionIds?: string[];
  /** Collect unresolved references for an optional authenticated publication preview. */
  onUnresolvedSchema?: (path: string, contract: Record<string, unknown>, versionId: string) => void;
}

interface DiscoveredEntity {
  path: string;
  entityType: (typeof EntityType)[keyof typeof EntityType];
  data: Record<string, unknown>;
}

/**
 * Canonical trigger type used by templates, backend validation, and runtime.
 * Only the hyphenated spelling is accepted.
 */
export const DATA_PRODUCT_TRIGGER_TYPE = 'data-product-trigger' as const;

/** Rejected legacy spelling — lint fails with a rename message. */
export const DATA_PRODUCT_TRIGGER_TYPE_LEGACY = 'data_product_trigger' as const;

/**
 * SDK writer input. Native save_workflow_bundle accepts this connection with
 * no org connector. Do not invent a connector_id for it.
 */
export const SDK_INPUT_CONNECTION_TYPE = 'sdk' as const;

/** Entity-type-specific primary ID fields (mirrors platform ENTITY_ID_KEYS). */
const ENTITY_PRIMARY_ID_KEYS: Partial<
  Record<(typeof EntityType)[keyof typeof EntityType], string>
> = {
  [EntityType.CONNECTOR]: 'connector_id',
  [EntityType.CONNECTION]: 'connection_id',
  [EntityType.WORKFLOW]: 'workflow_id',
  [EntityType.TRANSFORMATION]: 'transformation_id',
  [EntityType.VALIDATION]: 'validation_id',
  [EntityType.DATA_PRODUCT]: 'data_product_id',
  [EntityType.DOMAIN]: 'domain_id',
  [EntityType.SCHEMA]: 'schema_id',
  [EntityType.CONTRACT]: 'contract_id',
  [EntityType.QUALITY_RULE]: 'quality_rule_id',
  [EntityType.EXPORT]: 'export_id',
  [EntityType.GRANT]: 'grant_id',
  [EntityType.CONTAINER]: 'container_id',
  [EntityType.PROJECTION]: 'projection_id',
  [EntityType.APPROVAL]: 'approval_node_id',
  [EntityType.AGENT]: 'agent_node_id',
};

/** Entity types that may appear as upstream_entity_id targets within a package. */
const UPSTREAM_REFERENCE_ENTITY_TYPES = new Set<(typeof EntityType)[keyof typeof EntityType]>([
  EntityType.CONNECTION,
  EntityType.TRANSFORMATION,
  EntityType.VALIDATION,
  EntityType.DATA_PRODUCT,
]);

function readJsonObject(filePath: string): Record<string, unknown> | null {
  try {
    const raw = JSON.parse(readFileSync(filePath, 'utf8')) as unknown;
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      return raw as Record<string, unknown>;
    }
    return null;
  } catch {
    return null;
  }
}

function listJsonFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    let st;
    try {
      st = statSync(full);
    } catch {
      continue;
    }
    if (st.isDirectory()) {
      out.push(...listJsonFiles(full));
    } else if (name.endsWith('.json')) {
      out.push(full);
    }
  }
  return out;
}

/** Workflow-scoped entity folders (`workflows/<id>/<segment>/<file>.json`). */
const WORKFLOW_SCOPED_SEGMENTS: ReadonlyArray<
  [string, (typeof EntityType)[keyof typeof EntityType]]
> = [
  ['connections', EntityType.CONNECTION],
  ['data-products', EntityType.DATA_PRODUCT],
  ['transformations', EntityType.TRANSFORMATION],
  ['validations', EntityType.VALIDATION],
  ['schemas', EntityType.SCHEMA],
  ['contracts', EntityType.CONTRACT],
  ['quality-rules', EntityType.QUALITY_RULE],
  ['exports', EntityType.EXPORT],
  ['grants', EntityType.GRANT],
  ['containers', EntityType.CONTAINER],
  ['projections', EntityType.PROJECTION],
  ['approvals', EntityType.APPROVAL],
  ['agents', EntityType.AGENT],
];

/** Human-readable list of the paths lint understands (used in the unrecognised-file issue). */
export const RECOGNISED_PACKAGE_PATHS: readonly string[] = [
  'connectors/<file>.json',
  'domains/<file>.json',
  'grants/<file>.json',
  'schemas/<file>.json',
  'contracts/<file>.json',
  '.loxtep/connection-bindings.json',
  'workflows/<id>/workflow.json',
  'workflows/<id>/_graph.json',
  ...WORKFLOW_SCOPED_SEGMENTS.map(([segment]) => `workflows/<id>/${segment}/<file>.json`),
];

/** Project-level declared connection bindings manifest (#4876). */
export const CONNECTION_BINDINGS_MANIFEST_REL_PATH = '.loxtep/connection-bindings.json';

function normalizeEnvironmentKey(raw: string): string {
  const t = raw.trim().toLowerCase();
  if (t === 'staging') return 'stage';
  if (t === 'production') return 'prod';
  return t;
}

interface DeclaredBindingLite {
  environment_key?: string | null;
  instance_id?: string | null;
  connector_id: string;
}

function parseDeclaredBindingsLite(
  raw: unknown,
  path: string,
  issues: LintIssue[]
): DeclaredBindingLite[] {
  if (raw == null) return [];
  if (!Array.isArray(raw)) {
    issues.push({
      path,
      severity: 'error',
      message: 'bindings must be an array of { environment_key|instance_id, connector_id }',
    });
    return [];
  }
  const out: DeclaredBindingLite[] = [];
  raw.forEach((item, i) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      issues.push({
        path: `${path}[${i}]`,
        severity: 'error',
        message: 'binding entry must be an object',
      });
      return;
    }
    const obj = item as Record<string, unknown>;
    const connectorId =
      typeof obj.connector_id === 'string' && obj.connector_id.trim()
        ? obj.connector_id.trim()
        : '';
    const environmentKey =
      typeof obj.environment_key === 'string' && obj.environment_key.trim()
        ? normalizeEnvironmentKey(obj.environment_key)
        : null;
    const instanceId =
      typeof obj.instance_id === 'string' && obj.instance_id.trim()
        ? obj.instance_id.trim()
        : null;
    if (!connectorId) {
      issues.push({
        path: `${path}[${i}]`,
        severity: 'error',
        message: 'binding requires connector_id',
      });
      return;
    }
    if (!environmentKey && !instanceId) {
      issues.push({
        path: `${path}[${i}]`,
        severity: 'error',
        message: 'binding requires environment_key and/or instance_id',
      });
      return;
    }
    out.push({
      environment_key: environmentKey,
      instance_id: instanceId,
      connector_id: connectorId,
    });
  });
  return out;
}

function loadConnectionBindingsManifest(
  projectDir: string,
  issues: LintIssue[]
): DeclaredBindingLite[] {
  const full = join(projectDir, CONNECTION_BINDINGS_MANIFEST_REL_PATH);
  if (!existsSync(full)) return [];
  const data = readJsonObject(full);
  if (!data) {
    issues.push({
      path: CONNECTION_BINDINGS_MANIFEST_REL_PATH,
      severity: 'error',
      message: 'Invalid or unreadable JSON object',
    });
    return [];
  }
  const connections = data.connections;
  if (connections == null) return [];
  if (!Array.isArray(connections)) {
    issues.push({
      path: CONNECTION_BINDINGS_MANIFEST_REL_PATH,
      severity: 'error',
      message: 'connections must be an array',
    });
    return [];
  }
  const all: DeclaredBindingLite[] = [];
  connections.forEach((entry, i) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      issues.push({
        path: `${CONNECTION_BINDINGS_MANIFEST_REL_PATH} connections[${i}]`,
        severity: 'error',
        message: 'expected object with connection_id|connection_key and bindings',
      });
      return;
    }
    const e = entry as Record<string, unknown>;
    const idOk = typeof e.connection_id === 'string' && e.connection_id.trim();
    const keyOk = typeof e.connection_key === 'string' && e.connection_key.trim();
    if (!idOk && !keyOk) {
      issues.push({
        path: `${CONNECTION_BINDINGS_MANIFEST_REL_PATH} connections[${i}]`,
        severity: 'error',
        message: 'connection_id or connection_key required',
      });
    }
    all.push(
      ...parseDeclaredBindingsLite(
        e.bindings,
        `${CONNECTION_BINDINGS_MANIFEST_REL_PATH} connections[${i}].bindings`,
        issues
      )
    );
  });
  return all;
}

/**
 * Map a package-relative path to the entity type whose shipped schema validates it.
 * Returns null for a path lint does not recognise; callers must report it, not skip it.
 */
export function classifyPackagePath(
  relPath: string
): (typeof EntityType)[keyof typeof EntityType] | null {
  const rel = relPath.replace(/\\/g, '/');
  if (rel.startsWith('connectors/') && rel.endsWith('.json')) {
    return EntityType.CONNECTOR;
  }
  if (rel.startsWith('domains/') && rel.endsWith('.json')) {
    return EntityType.DOMAIN;
  }
  if (/^grants\/[^/]+\.json$/.test(rel)) {
    return EntityType.GRANT;
  }
  if (/^schemas\/[^/]+\.json$/.test(rel)) {
    return EntityType.SCHEMA;
  }
  if (/^contracts\/[^/]+\.json$/.test(rel)) {
    return EntityType.CONTRACT;
  }
  if (/^workflows\/[^/]+\/workflow\.json$/.test(rel)) {
    return EntityType.WORKFLOW;
  }
  if (/^workflows\/[^/]+\/_graph\.json$/.test(rel)) {
    return EntityType.WORKFLOW_GRAPH;
  }
  const scoped = rel.match(/^workflows\/[^/]+\/([^/]+)\/[^/]+\.json$/);
  if (scoped) {
    const hit = WORKFLOW_SCOPED_SEGMENTS.find(([segment]) => segment === scoped[1]);
    if (hit) return hit[1];
  }
  return null;
}

function discoverEntities(
  projectDir: string,
  workflowId?: string,
  unrecognised: string[] = []
): DiscoveredEntity[] {
  const entities: DiscoveredEntity[] = [];
  const roots: string[] = [
    join(projectDir, 'connectors'),
    join(projectDir, 'domains'),
    join(projectDir, 'grants'),
    join(projectDir, 'schemas'),
    join(projectDir, 'contracts'),
  ];

  if (workflowId) {
    roots.push(join(projectDir, 'workflows', workflowId));
  } else {
    roots.push(join(projectDir, 'workflows'));
  }

  // Also scan .loxtep/ so connection-bindings.json is classified (not "unrecognised").
  roots.push(join(projectDir, '.loxtep'));

  for (const root of roots) {
    for (const filePath of listJsonFiles(root)) {
      const rel = relative(projectDir, filePath).replace(/\\/g, '/');
      if (rel === CONNECTION_BINDINGS_MANIFEST_REL_PATH) {
        // Handled separately in lintLocalPackage (not an entity schema).
        continue;
      }
      // Ignore other .loxtep files (e.g. project.json) — not entity packages.
      if (rel.startsWith('.loxtep/')) {
        continue;
      }
      const entityType = classifyPackagePath(rel);
      if (!entityType) {
        unrecognised.push(rel);
        continue;
      }
      const data = readJsonObject(filePath);
      if (!data) {
        entities.push({
          path: rel,
          entityType,
          data: {},
        });
        continue;
      }
      entities.push({ path: rel, entityType, data });
    }
  }

  return entities;
}

function entityName(entity: DiscoveredEntity): string | undefined {
  const name = entity.data.name;
  if (typeof name !== 'string') return undefined;
  const trimmed = name.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function entityStableId(entity: DiscoveredEntity): string {
  const primary = primaryEntityId(entity);
  if (primary) return primary;
  if (entity.entityType === EntityType.WORKFLOW) {
    const match = entity.path.match(/^workflows\/([^/]+)\/workflow\.json$/);
    if (match?.[1]) return match[1];
  }
  return entity.path;
}

/**
 * Resolve the entity's own primary ID for its type.
 * Never prefers parent/reference IDs (workflow_id, connector_id on connections, etc.).
 */
export function primaryEntityId(entity: {
  entityType: (typeof EntityType)[keyof typeof EntityType];
  data: Record<string, unknown>;
}): string | undefined {
  const key = ENTITY_PRIMARY_ID_KEYS[entity.entityType];
  if (!key) return undefined;
  const id = entity.data[key];
  return typeof id === 'string' && id.length > 0 ? id : undefined;
}

/**
 * True when a connection is a data-product trigger (canonical hyphen spelling only).
 * Checks `type` then `connector_type`, matching backend resolveConnectionConnectorType.
 */
export function isDataProductTriggerConnection(data: Record<string, unknown>): boolean {
  const raw = data.type ?? data.connector_type;
  return typeof raw === 'string' && raw.trim() === DATA_PRODUCT_TRIGGER_TYPE;
}

/**
 * True when a connection uses the rejected underscore spelling of the trigger type.
 */
export function isLegacyDataProductTriggerSpelling(data: Record<string, unknown>): boolean {
  const candidates = [data.type, data.connector_type];
  return candidates.some(
    raw => typeof raw === 'string' && raw.trim() === DATA_PRODUCT_TRIGGER_TYPE_LEGACY
  );
}

/**
 * True when a connection is an SDK input (canonical `type` or `connector_type` "sdk").
 * Checks `type` then `connector_type`, matching isDataProductTriggerConnection.
 * An SDK input is not bound to an org connector.
 */
export function isSdkInputConnection(data: Record<string, unknown>): boolean {
  const raw = data.type ?? data.connector_type;
  return typeof raw === 'string' && raw.trim() === SDK_INPUT_CONNECTION_TYPE;
}

function pathInWorkflow(relPath: string, workflowId: string): boolean {
  return (
    relPath === `workflows/${workflowId}/workflow.json` ||
    relPath.startsWith(`workflows/${workflowId}/`)
  );
}

/**
 * Flag duplicate workflow / data-product display names across the local project.
 * Matches Postgres UNIQUE(project_id, name) on workflows and data_products.
 */
function checkProjectScopedNameUniqueness(
  entities: DiscoveredEntity[],
  issues: LintIssue[],
  scopeWorkflowId?: string
): void {
  type NameGroup = { name: string; kind: 'workflow' | 'data product'; entities: DiscoveredEntity[] };
  const groups = new Map<string, NameGroup>();

  for (const entity of entities) {
    const kind =
      entity.entityType === EntityType.WORKFLOW
        ? ('workflow' as const)
        : entity.entityType === EntityType.DATA_PRODUCT
          ? ('data product' as const)
          : null;
    if (!kind) continue;
    const name = entityName(entity);
    if (!name) continue;
    const key = `${kind}:${name}`;
    const existing = groups.get(key);
    if (existing) {
      existing.entities.push(entity);
    } else {
      groups.set(key, { name, kind, entities: [entity] });
    }
  }

  for (const group of groups.values()) {
    const byId = new Map<string, DiscoveredEntity>();
    for (const entity of group.entities) {
      byId.set(entityStableId(entity), entity);
    }
    if (byId.size < 2) continue;

    const distinct = [...byId.values()];
    const scoped = scopeWorkflowId
      ? distinct.filter(e => pathInWorkflow(e.path, scopeWorkflowId))
      : distinct;
    if (scoped.length === 0) continue;

    for (const entity of scoped) {
      const others = distinct
        .filter(o => o.path !== entity.path)
        .map(o => o.path)
        .sort();
      issues.push({
        path: entity.path,
        severity: 'error',
        message:
          `Duplicate ${group.kind} name "${group.name}" in this project ` +
          `(also ${others.join(', ')}). Names must be unique within a project.`,
      });
    }
  }
}

function buildEntityIndex(
  entities: DiscoveredEntity[]
): Map<(typeof EntityType)[keyof typeof EntityType], Map<string, DiscoveredEntity>> {
  const byType = new Map<(typeof EntityType)[keyof typeof EntityType], Map<string, DiscoveredEntity>>();
  for (const entity of entities) {
    const id = primaryEntityId(entity);
    if (!id) continue;
    let typeMap = byType.get(entity.entityType);
    if (!typeMap) {
      typeMap = new Map();
      byType.set(entity.entityType, typeMap);
    }
    typeMap.set(id, entity);
  }
  return byType;
}

function resolveUpstreamEntityType(
  data: Record<string, unknown>
): (typeof EntityType)[keyof typeof EntityType] | undefined {
  const upstreamType = data.upstream_entity_type;
  if (typeof upstreamType !== 'string') return undefined;
  if ((Object.values(EntityType) as string[]).includes(upstreamType)) {
    return upstreamType as (typeof EntityType)[keyof typeof EntityType];
  }
  return undefined;
}

function findUpstreamInIndex(
  byType: Map<(typeof EntityType)[keyof typeof EntityType], Map<string, DiscoveredEntity>>,
  upstreamId: string,
  preferredType?: (typeof EntityType)[keyof typeof EntityType]
): { entity: DiscoveredEntity; entityType: (typeof EntityType)[keyof typeof EntityType] } | undefined {
  if (preferredType) {
    const typed = byType.get(preferredType)?.get(upstreamId);
    if (typed) return { entity: typed, entityType: preferredType };
    return undefined;
  }
  for (const entityType of UPSTREAM_REFERENCE_ENTITY_TYPES) {
    const typed = byType.get(entityType)?.get(upstreamId);
    if (typed) return { entity: typed, entityType };
  }
  return undefined;
}

function checkUpstreamReferences(
  entities: DiscoveredEntity[],
  byType: Map<(typeof EntityType)[keyof typeof EntityType], Map<string, DiscoveredEntity>>,
  issues: LintIssue[]
): void {
  const upstreamCarriers: Array<(typeof EntityType)[keyof typeof EntityType]> = [
    EntityType.DATA_PRODUCT,
    EntityType.TRANSFORMATION,
    EntityType.VALIDATION,
    EntityType.CONNECTION,
  ];

  for (const entity of entities) {
    if (!upstreamCarriers.includes(entity.entityType)) continue;
    const upstream = entity.data.upstream_entity_id;
    if (typeof upstream !== 'string' || upstream.length === 0) continue;

    const preferredType = resolveUpstreamEntityType(entity.data);
    const found = findUpstreamInIndex(byType, upstream, preferredType);

    if (!found) {
      // Wrong-type: ID exists under another entity type when a type was declared.
      if (preferredType) {
        const elsewhere = findUpstreamInIndex(byType, upstream);
        if (elsewhere) {
          issues.push({
            path: entity.path,
            severity: 'error',
            message:
              `upstream_entity_id "${upstream}" is a ${elsewhere.entityType} entity, ` +
              `but upstream_entity_type is "${preferredType}"`,
          });
          continue;
        }
      }
      issues.push({
        path: entity.path,
        severity: 'error',
        message: preferredType
          ? `upstream_entity_id "${upstream}" not found as ${preferredType} in local package`
          : `upstream_entity_id "${upstream}" not found in local package`,
      });
    }
  }
}

/**
 * Lint local entity JSON against shipped schemas and basic relationship checks.
 */
export function lintLocalPackage(options: LintOptions): LintResult {
  const { projectDir, workflow_id } = options;
  const issues: LintIssue[] = [];

  if (!existsSync(projectDir)) {
    return {
      ok: false,
      files_checked: 0,
      issues: [{ path: projectDir, severity: 'error', message: 'Project directory not found' }],
    };
  }

  const unrecognised: string[] = [];
  const entities = discoverEntities(projectDir, workflow_id, unrecognised);
  const byType = buildEntityIndex(entities);

  // A file lint cannot classify is never silently skipped: it is reported so the
  // author either moves it to a recognised path or removes it.
  for (const rel of unrecognised.sort()) {
    issues.push({
      path: rel,
      severity: 'error',
      message:
        'Unrecognised file: not a Loxtep entity path, so lint cannot validate it. ' +
        `Expected one of: ${RECOGNISED_PACKAGE_PATHS.join(', ')}`,
    });
  }

  for (const entity of entities) {
    if (Object.keys(entity.data).length === 0) {
      issues.push({
        path: entity.path,
        severity: 'error',
        message: 'Invalid or unreadable JSON object',
      });
      continue;
    }

    const result = validateEntity(entity.entityType, entity.data);
    if (!result.valid && result.errors) {
      for (const err of result.errors) {
        issues.push({
          path: `${entity.path}${err.path}`,
          severity: 'error',
          message: err.message,
        });
      }
    }
  }

  // Declared connection bindings (#4876): per-connection bindings[] + optional
  // project .loxtep/connection-bindings.json. Multi-env packages must declare prod.
  const manifestBindings = loadConnectionBindingsManifest(projectDir, issues);
  const bindingsByConnectionPath = new Map<string, DeclaredBindingLite[]>();
  const allDeclaredBindings: DeclaredBindingLite[] = [...manifestBindings];
  for (const entity of entities) {
    if (entity.entityType !== EntityType.CONNECTION) continue;
    const parsed = parseDeclaredBindingsLite(
      entity.data.bindings,
      `${entity.path}#/bindings`,
      issues
    );
    bindingsByConnectionPath.set(entity.path, parsed);
    allDeclaredBindings.push(...parsed);
  }
  const declaredEnvs = new Set(
    allDeclaredBindings
      .map(b => b.environment_key)
      .filter((k): k is string => typeof k === 'string' && k.length > 0)
  );
  const projectIsMultiEnv = declaredEnvs.size > 1;
  const manifestPresent = existsSync(join(projectDir, CONNECTION_BINDINGS_MANIFEST_REL_PATH));

  // Relationship checks
  for (const entity of entities) {
    if (entity.entityType === EntityType.CONNECTION) {
      if (isLegacyDataProductTriggerSpelling(entity.data)) {
        issues.push({
          path: entity.path,
          severity: 'error',
          message:
            `connection type must be "${DATA_PRODUCT_TRIGGER_TYPE}" ` +
            `(not "${DATA_PRODUCT_TRIGGER_TYPE_LEGACY}")`,
        });
        continue;
      }
      // DP→DP triggers are not bound to an external connector.
      // SDK inputs are valid with no org connector. A connector_id that is
      // present is still checked against local connectors/.
      if (isDataProductTriggerConnection(entity.data)) {
        continue;
      }
      const connectorId = entity.data.connector_id;
      const hasLegacyConnector = typeof connectorId === 'string' && connectorId.length > 0;
      const entityBindings = bindingsByConnectionPath.get(entity.path) ?? [];
      const localConnectors = entities.filter(e => e.entityType === EntityType.CONNECTOR);
      const localIds = localConnectors
        .map(c => c.data.connector_id)
        .filter((id): id is string => typeof id === 'string' && id.length > 0);

      if (hasLegacyConnector) {
        if (localIds.length > 0 && !localIds.includes(connectorId as string)) {
          issues.push({
            path: entity.path,
            severity: 'error',
            message: `connector_id "${connectorId}" not found under connectors/`,
          });
        }
      } else if (entityBindings.length === 0 && !isSdkInputConnection(entity.data)) {
        issues.push({
          path: entity.path,
          severity: 'error',
          message:
            'connection is missing connector_id and bindings[] ' +
            '(declare per-environment bindings or a legacy home connector_id)',
        });
      }

      if (projectIsMultiEnv && entityBindings.length > 0) {
        const envs = new Set(
          entityBindings
            .map(b => b.environment_key)
            .filter((k): k is string => typeof k === 'string' && k.length > 0)
        );
        if (!envs.has('prod')) {
          issues.push({
            path: entity.path,
            severity: 'error',
            message:
              'multi-env project declares connection bindings but is missing environment_key "prod" ' +
              '(fail closed — no silent stage copy). Add { "environment_key": "prod", "connector_id": "…" }.',
          });
        }
      }

      if (localIds.length > 0) {
        for (const b of entityBindings) {
          if (!localIds.includes(b.connector_id)) {
            const label = b.environment_key
              ? `environment_key "${b.environment_key}"`
              : `instance_id "${b.instance_id}"`;
            issues.push({
              path: entity.path,
              severity: 'error',
              message: `bindings ${label} connector_id "${b.connector_id}" not found under connectors/`,
            });
          }
        }
      }
    }
  }

  checkUpstreamReferences(entities, byType, issues);
  checkContractSchemaBindings(entities, issues, options);

  // Name uniqueness is project-scoped in Postgres — always scan the full local tree,
  // even when --workflow narrows schema validation to one package.
  const uniquenessEntities = workflow_id != null ? discoverEntities(projectDir) : entities;
  checkProjectScopedNameUniqueness(uniquenessEntities, issues, workflow_id);

  return {
    ok: issues.length === 0,
    issues,
    files_checked: entities.length + unrecognised.length + (manifestPresent ? 1 : 0),
  };
}

/**
 * True when the project has at least one entity JSON package file to lint.
 */
function directoryHasJson(dir: string): boolean {
  return existsSync(dir) && listJsonFiles(dir).length > 0;
}


function collectPackageSchemaIds(entities: DiscoveredEntity[]): Set<string> {
  const ids = new Set<string>();
  for (const entity of entities) {
    if (entity.entityType !== EntityType.SCHEMA) continue;
    for (const key of ['schema_id', 'schema_version_id'] as const) {
      const value = entity.data[key];
      if (typeof value === 'string' && value.length > 0) ids.add(value);
    }
  }
  return ids;
}

/**
 * A contract binding must name a schema file in this package (schema_id or
 * schema_version_id) or a version id the caller already published.
 */
function checkContractSchemaBindings(
  entities: DiscoveredEntity[],
  issues: LintIssue[],
  { publishedSchemaVersionIds, onUnresolvedSchema }: LintOptions
): void {
  const localIds = collectPackageSchemaIds(entities);
  const published = new Set(publishedSchemaVersionIds ?? []);
  for (const entity of entities) {
    if (entity.entityType !== EntityType.CONTRACT) continue;
    const ref = entity.data.schema_ref;
    if (!ref || typeof ref !== 'object') continue;
    const versionId = (ref as { schema_version_id?: unknown }).schema_version_id;
    if (typeof versionId !== 'string' || versionId.length === 0) continue;
    if (localIds.has(versionId) || published.has(versionId)) continue;
    onUnresolvedSchema?.(entity.path, entity.data, versionId);
    issues.push({
      path: entity.path,
      severity: 'error',
      message:
        `schema_ref.schema_version_id "${versionId}" is not in this package or already published`,
    });
  }
}

export function hasLocalEntityPackage(projectDir: string): boolean {
  if (
    directoryHasJson(join(projectDir, 'schemas')) ||
    directoryHasJson(join(projectDir, 'contracts')) ||
    directoryHasJson(join(projectDir, 'grants'))
  ) {
    return true;
  }
  const workflowsDir = join(projectDir, 'workflows');
  if (!existsSync(workflowsDir)) return false;
  for (const name of readdirSync(workflowsDir)) {
    const wfJson = join(workflowsDir, name, 'workflow.json');
    if (existsSync(wfJson)) return true;
  }
  return (
    existsSync(join(projectDir, 'connectors')) &&
    listJsonFiles(join(projectDir, 'connectors')).length > 0
  );
}
