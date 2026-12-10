/**
 * CLI: loxtep api-tokens and loxtep deploy-tokens.
 *
 * Management calls use the logged-in user JWT. They do not exchange or store
 * the new secret. Public paths match the organizations API gateway:
 *   POST/GET /organizations/organizations/{organization_id}/api-tokens
 *   DELETE   /organizations/api-tokens/{api_token_id}
 *   POST/GET /organizations/organizations/{organization_id}/deploy-tokens
 *   DELETE   /organizations/deploy-tokens/{deploy_token_id}
 * Role names resolve through GET /organizations/roles. A UUID is sent as role_id.
 */

import { decodeJwtClaims } from '../../auth/jwt.js';
import { unwrapApiEnvelope } from '../../client/current-user-response.js';
import { isUuid } from '../../authoring/approval-graph-patch.js';
import { printCliListOutput } from '../cli-list-output.js';
import { createCliHttpClient, type CreateCliClientOptions } from '../create-cli-client.js';
import { loadCliConfig } from '../load-cli-config.js';

const API_USAGE = `Usage: loxtep api-tokens create --name <name> --role <name|id> [--expires-at <iso>] [--organization-id <uuid>]
       loxtep api-tokens list [--organization-id <uuid>] [--debug]
       loxtep api-tokens revoke <api_token_id>`;

const DEPLOY_USAGE = `Usage: loxtep deploy-tokens create --name <name> [--project-id <uuid> ...] [--expires-at <iso>] [--organization-id <uuid>]
       loxtep deploy-tokens list [--organization-id <uuid>] [--debug]
       loxtep deploy-tokens revoke <deploy_token_id>`;

const API_LIST_FIELDS = [
  'api_token_id',
  'name',
  'role_name',
  'role_id',
  'expires_at',
  'revoked_at',
  'revoked_reason',
  'last_used_at',
  'created_by_user_id',
  'created_at',
] as const;

const DEPLOY_LIST_FIELDS = [
  'deploy_token_id',
  'name',
  'project_ids',
  'expires_at',
  'revoked_at',
  'revoked_reason',
  'last_used_at',
  'created_by_user_id',
  'created_at',
] as const;

const API_CREATE_FIELDS = [
  'api_token_id',
  'name',
  'role_id',
  'role_name',
  'expires_at',
  'created_at',
  'raw_key',
] as const;

const DEPLOY_CREATE_FIELDS = [
  'deploy_token_id',
  'name',
  'project_ids',
  'expires_at',
  'created_at',
  'raw_key',
] as const;

export interface TokenHttp {
  get<T = unknown>(path: string): Promise<T>;
  post<T = unknown>(path: string, body?: unknown): Promise<T>;
  delete<T = unknown>(path: string): Promise<T>;
}

export interface TokenCmdOptions extends CreateCliClientOptions {
  /** Test seam. Skips login resolution when set. */
  http?: TokenHttp;
  /** Test seam paired with {@link TokenCmdOptions.http}. */
  getToken?: () => Promise<string | null>;
  debug?: boolean;
}

interface ParsedTokenArgs {
  sub: string;
  positionals: string[];
  values: Map<string, string[]>;
  boolean: Set<string>;
}

function fail(message: string): void {
  console.error(message);
  process.exitCode = 1;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function parseTokenArgs(
  argv: string[],
  spec: { boolean: string[]; value: string[] },
  usage: string
): ParsedTokenArgs | null {
  const sub = argv[0] && !argv[0].startsWith('-') ? argv[0] : '';
  const rest = sub ? argv.slice(1) : argv;
  const values = new Map<string, string[]>();
  const boolean = new Set<string>();
  const positionals: string[] = [];
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i] ?? '';
    if (spec.boolean.includes(arg)) {
      boolean.add(arg);
      continue;
    }
    if (spec.value.includes(arg)) {
      const next = rest[i + 1];
      if (next === undefined || next.startsWith('-')) {
        fail(`Missing value for ${arg}.\n${usage}`);
        return null;
      }
      const list = values.get(arg) ?? [];
      list.push(next);
      values.set(arg, list);
      i++;
      continue;
    }
    if (arg.startsWith('-')) {
      fail(`Unknown argument: ${arg}\n${usage}`);
      return null;
    }
    positionals.push(arg);
  }
  return { sub, positionals, values, boolean };
}

function one(values: Map<string, string[]>, name: string): string | undefined {
  const list = values.get(name);
  return list && list.length > 0 ? list[list.length - 1] : undefined;
}

function normalizeExpiresAt(raw: string): string {
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) {
    throw new Error(
      'expires-at must be an ISO timestamp, for example 2027-01-01T00:00:00.000Z'
    );
  }
  if (parsed.getTime() <= Date.now()) {
    throw new Error('expires-at must be in the future');
  }
  return parsed.toISOString();
}

function requireUuid(value: string, label: string): string {
  if (!isUuid(value)) {
    throw new Error(`${label} must be a UUID. Got '${value}'.`);
  }
  return value;
}

async function resolveOrganizationId(
  explicit: string | undefined,
  getToken: (() => Promise<string | null>) | undefined,
  options: TokenCmdOptions
): Promise<string> {
  const flag = explicit?.trim();
  if (flag) return requireUuid(flag, '--organization-id');
  if (getToken) {
    const token = await getToken();
    if (token) {
      const claim = decodeJwtClaims(token).organization_id;
      if (typeof claim === 'string' && claim.trim()) return claim.trim();
    }
  }
  const { config } = await loadCliConfig({
    configFilePath: options.configFilePath,
    cwd: options.cwd,
  });
  const fromConfig = config.organization_id?.trim();
  if (fromConfig) return fromConfig;
  throw new Error(
    'No organization id on this session. Set LOXTEP_ORGANIZATION_ID or pass --organization-id.'
  );
}

function extractItems(payload: unknown): Record<string, unknown>[] {
  const unwrapped = unwrapApiEnvelope(payload);
  if (Array.isArray(unwrapped)) {
    return unwrapped.filter((item): item is Record<string, unknown> => asRecord(item) != null);
  }
  const record = asRecord(unwrapped);
  if (!record) return [];
  if (Array.isArray(record.items)) {
    return record.items.filter((item): item is Record<string, unknown> => asRecord(item) != null);
  }
  const nested = asRecord(record.data);
  if (nested && Array.isArray(nested.items)) {
    return nested.items.filter((item): item is Record<string, unknown> => asRecord(item) != null);
  }
  return [];
}

function extractObject(payload: unknown): Record<string, unknown> {
  const unwrapped = unwrapApiEnvelope(payload);
  const record = asRecord(unwrapped);
  if (!record) throw new Error('Invalid token response');
  if (
    typeof record.raw_key === 'string' ||
    typeof record.api_token_id === 'string' ||
    typeof record.deploy_token_id === 'string' ||
    record.revoked === true
  ) {
    return record;
  }
  const nested = asRecord(record.data);
  return nested ?? record;
}

function pickFields(
  row: Record<string, unknown>,
  fields: readonly string[]
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const field of fields) {
    if (row[field] !== undefined) out[field] = row[field];
  }
  return out;
}

async function openTokens(
  options: TokenCmdOptions
): Promise<{ http: TokenHttp; getToken?: () => Promise<string | null> } | null> {
  if (options.http) return { http: options.http, getToken: options.getToken };
  const cli = await createCliHttpClient({
    configFilePath: options.configFilePath,
    credentialsPath: options.credentialsPath,
    customerMcpPath: options.customerMcpPath,
    cwd: options.cwd,
    fetch_fn: options.fetch_fn,
  });
  if (!cli) {
    fail('Missing api_url or access token. Run: loxtep login');
    return null;
  }
  return { http: cli.http, getToken: cli.auth.get_token };
}

async function resolveRoleId(http: TokenHttp, role: string): Promise<string> {
  const trimmed = role.trim();
  if (!trimmed) throw new Error('--role is required.');
  if (isUuid(trimmed)) return trimmed;
  let payload: unknown;
  try {
    payload = await http.get<unknown>(
      `/organizations/roles?search=${encodeURIComponent(trimmed)}&limit=100`
    );
  } catch (err) {
    throw new Error(
      `${(err as Error).message}\nPass --role with a role id if you cannot list roles.`
    );
  }
  const want = trimmed.toLowerCase();
  const matches = extractItems(payload).filter(item => {
    const name = typeof item.name === 'string' ? item.name.toLowerCase() : '';
    return name === want && typeof item.role_id === 'string';
  });
  if (matches.length === 1) return String(matches[0]?.role_id);
  if (matches.length === 0) {
    throw new Error(
      `No role named '${trimmed}'. Pass a role id, or a role name such as integration, engineer, viewer, or admin.`
    );
  }
  const lines = matches.map(item => `${String(item.role_id)}  ${String(item.name)}`);
  throw new Error(`Multiple roles named '${trimmed}'. Pass a role id:\n${lines.join('\n')}`);
}

function orgCollectionPath(kind: 'api-tokens' | 'deploy-tokens', organizationId: string): string {
  return `/organizations/organizations/${encodeURIComponent(organizationId)}/${kind}`;
}

function revokePath(kind: 'api-tokens' | 'deploy-tokens', tokenId: string): string {
  return `/organizations/${kind}/${encodeURIComponent(tokenId)}`;
}

async function runList(
  kind: 'api-tokens' | 'deploy-tokens',
  fields: readonly string[],
  parsed: ParsedTokenArgs,
  options: TokenCmdOptions
): Promise<void> {
  if (parsed.positionals.length > 0) {
    fail(`Unexpected argument: ${parsed.positionals[0]}\n${kind === 'api-tokens' ? API_USAGE : DEPLOY_USAGE}`);
    return;
  }
  const opened = await openTokens(options);
  if (!opened) return;
  const organizationId = await resolveOrganizationId(
    one(parsed.values, '--organization-id'),
    opened.getToken,
    options
  );
  const raw = await opened.http.get<unknown>(orgCollectionPath(kind, organizationId));
  const rows = extractItems(raw).map(row => pickFields(row, fields));
  printCliListOutput(rows, rows, {
    debug: parsed.boolean.has('--debug') || options.debug,
    label: `${kind} list`,
  });
}

async function runRevoke(
  kind: 'api-tokens' | 'deploy-tokens',
  idField: 'api_token_id' | 'deploy_token_id',
  parsed: ParsedTokenArgs,
  options: TokenCmdOptions,
  usage: string
): Promise<void> {
  const tokenId = parsed.positionals[0];
  if (!tokenId || parsed.positionals.length !== 1) {
    fail(usage);
    return;
  }
  requireUuid(tokenId, idField);
  const opened = await openTokens(options);
  if (!opened) return;
  const raw = await opened.http.delete<unknown>(revokePath(kind, tokenId));
  const body = pickFields(extractObject(raw), [idField, 'revoked']);
  console.log(JSON.stringify(body, null, 2));
}

function printCreated(body: Record<string, unknown>, fields: readonly string[]): void {
  if (typeof body.raw_key !== 'string' || body.raw_key.length === 0) {
    throw new Error('The API did not return a token secret.');
  }
  console.error(
    'Save this secret now. It is shown once and is not written to credentials.json.'
  );
  console.log(JSON.stringify(pickFields(body, fields), null, 2));
}

export async function runApiTokens(
  argv: string[],
  options: TokenCmdOptions = {}
): Promise<void> {
  const parsed = parseTokenArgs(
    argv,
    {
      boolean: ['--debug'],
      value: ['--name', '--role', '--expires-at', '--organization-id'],
    },
    API_USAGE
  );
  if (!parsed) return;
  try {
    if (parsed.sub === 'list') {
      await runList('api-tokens', API_LIST_FIELDS, parsed, options);
      return;
    }
    if (parsed.sub === 'revoke') {
      await runRevoke('api-tokens', 'api_token_id', parsed, options, API_USAGE);
      return;
    }
    if (parsed.sub !== 'create') {
      fail(API_USAGE);
      return;
    }
    if (parsed.positionals.length > 0) {
      fail(`Unexpected argument: ${parsed.positionals[0]}\n${API_USAGE}`);
      return;
    }
    const name = one(parsed.values, '--name')?.trim();
    const role = one(parsed.values, '--role')?.trim();
    if (!name || !role) {
      fail(API_USAGE);
      return;
    }
    const expiresRaw = one(parsed.values, '--expires-at');
    const expiresAt = expiresRaw ? normalizeExpiresAt(expiresRaw) : undefined;
    const opened = await openTokens(options);
    if (!opened) return;
    const organizationId = await resolveOrganizationId(
      one(parsed.values, '--organization-id'),
      opened.getToken,
      options
    );
    const roleId = await resolveRoleId(opened.http, role);
    const raw = await opened.http.post<unknown>(orgCollectionPath('api-tokens', organizationId), {
      name,
      role_id: roleId,
      ...(expiresAt ? { expires_at: expiresAt } : {}),
    });
    printCreated(extractObject(raw), API_CREATE_FIELDS);
  } catch (err) {
    fail((err as Error).message);
  }
}

export async function runDeployTokens(
  argv: string[],
  options: TokenCmdOptions = {}
): Promise<void> {
  const parsed = parseTokenArgs(
    argv,
    {
      boolean: ['--debug'],
      value: ['--name', '--project-id', '--expires-at', '--organization-id'],
    },
    DEPLOY_USAGE
  );
  if (!parsed) return;
  try {
    if (parsed.sub === 'list') {
      await runList('deploy-tokens', DEPLOY_LIST_FIELDS, parsed, options);
      return;
    }
    if (parsed.sub === 'revoke') {
      await runRevoke('deploy-tokens', 'deploy_token_id', parsed, options, DEPLOY_USAGE);
      return;
    }
    if (parsed.sub !== 'create') {
      fail(DEPLOY_USAGE);
      return;
    }
    if (parsed.positionals.length > 0) {
      fail(`Unexpected argument: ${parsed.positionals[0]}\n${DEPLOY_USAGE}`);
      return;
    }
    const name = one(parsed.values, '--name')?.trim();
    if (!name) {
      fail(DEPLOY_USAGE);
      return;
    }
    const projectIds = (parsed.values.get('--project-id') ?? []).map(id =>
      requireUuid(id, '--project-id')
    );
    const expiresRaw = one(parsed.values, '--expires-at');
    const expiresAt = expiresRaw ? normalizeExpiresAt(expiresRaw) : undefined;
    const opened = await openTokens(options);
    if (!opened) return;
    const organizationId = await resolveOrganizationId(
      one(parsed.values, '--organization-id'),
      opened.getToken,
      options
    );
    const raw = await opened.http.post<unknown>(
      orgCollectionPath('deploy-tokens', organizationId),
      {
        name,
        ...(projectIds.length > 0 ? { project_ids: projectIds } : {}),
        ...(expiresAt ? { expires_at: expiresAt } : {}),
      }
    );
    printCreated(extractObject(raw), DEPLOY_CREATE_FIELDS);
  } catch (err) {
    fail((err as Error).message);
  }
}
