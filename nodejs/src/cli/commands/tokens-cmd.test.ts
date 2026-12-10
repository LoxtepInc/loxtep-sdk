/**
 * api-tokens and deploy-tokens call the organizations management routes.
 * Create prints the secret once and does not persist it.
 */

import { writeCredentials } from '../credentials.js';
import { loadCliConfig } from '../load-cli-config.js';
import { captureCliOutput } from '../__tests__/cli-test-harness.js';
import { runApiTokens, runDeployTokens, type TokenHttp } from './tokens-cmd.js';

jest.mock('../credentials.js', () => ({
  writeCredentials: jest.fn(),
}));

jest.mock('../load-cli-config.js', () => ({
  loadCliConfig: jest.fn(),
}));

const ORG = '11111111-1111-4111-8111-111111111111';
const ROLE = '22222222-2222-4222-8222-222222222222';
const API_TOKEN = '33333333-3333-4333-8333-333333333333';
const DEPLOY_TOKEN = '55555555-5555-4555-8555-555555555555';
const PROJECT_A = '44444444-4444-4444-8444-444444444444';
const PROJECT_B = '66666666-6666-4666-8666-666666666666';

function jwtWithOrg(organizationId: string): string {
  const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(JSON.stringify({ organization_id: organizationId })).toString(
    'base64url'
  );
  return `${header}.${payload}.sig`;
}

interface Call {
  method: string;
  path: string;
  body?: unknown;
}

function mockHttp(handler: (call: Call) => unknown): { http: TokenHttp; calls: Call[] } {
  const calls: Call[] = [];
  const respond = (method: string, path: string, body?: unknown) => {
    const call = { method, path, body };
    calls.push(call);
    return handler(call);
  };
  return {
    calls,
    http: {
      get: (path: string) => Promise.resolve(respond('GET', path)),
      post: (path: string, body?: unknown) => Promise.resolve(respond('POST', path, body)),
      delete: (path: string) => Promise.resolve(respond('DELETE', path)),
    },
  };
}

describe('api-tokens and deploy-tokens', () => {
  beforeEach(() => {
    process.exitCode = 0;
    jest.clearAllMocks();
  });

  afterEach(() => {
    process.exitCode = 0;
  });

  it('resolves a role name and prints the api secret once', async () => {
    const { http, calls } = mockHttp(call => {
      if (call.method === 'GET') {
        return {
          success: true,
          data: { items: [{ role_id: ROLE, name: 'integration' }] },
        };
      }
      return {
        success: true,
        data: {
          api_token_id: API_TOKEN,
          name: 'patch-login',
          role_id: ROLE,
          role_name: 'integration',
          expires_at: null,
          created_at: '2026-12-09T00:00:00.000Z',
          raw_key: 'lxat_secret',
          key_hash: 'should-not-print',
        },
      };
    });
    const out = captureCliOutput();
    await runApiTokens(['create', '--name', 'patch-login', '--role', 'integration'], {
      http,
      getToken: async () => jwtWithOrg(ORG),
    });
    out.restore();

    expect(process.exitCode).toBe(0);
    expect(calls[0]).toMatchObject({
      method: 'GET',
      path: '/organizations/roles?search=integration&limit=100',
    });
    expect(calls[1]).toEqual({
      method: 'POST',
      path: `/organizations/organizations/${ORG}/api-tokens`,
      body: { name: 'patch-login', role_id: ROLE },
    });
    const printed = JSON.parse(out.stdout) as Record<string, unknown>;
    expect(printed.raw_key).toBe('lxat_secret');
    expect(printed).not.toHaveProperty('key_hash');
    expect(out.stderr).toContain('not written to credentials.json');
    expect(writeCredentials).not.toHaveBeenCalled();
    expect(loadCliConfig).not.toHaveBeenCalled();
  });

  it('sends a role id without listing roles', async () => {
    const { http, calls } = mockHttp(() => ({
      success: true,
      data: {
        api_token_id: API_TOKEN,
        name: 'hook',
        role_id: ROLE,
        role_name: 'engineer',
        expires_at: '2027-01-01T00:00:00.000Z',
        created_at: '2026-12-09T00:00:00.000Z',
        raw_key: 'lxat_other',
      },
    }));
    const out = captureCliOutput();
    await runApiTokens(
      [
        'create',
        '--name',
        'hook',
        '--role',
        ROLE,
        '--expires-at',
        '2027-01-01T00:00:00.000Z',
        '--organization-id',
        ORG,
      ],
      { http }
    );
    out.restore();
    expect(process.exitCode).toBe(0);
    expect(calls.map(call => call.method)).toEqual(['POST']);
    expect(calls[0]?.body).toMatchObject({
      name: 'hook',
      role_id: ROLE,
      expires_at: '2027-01-01T00:00:00.000Z',
    });
  });

  it('lists api tokens without the secret or hash', async () => {
    const { http } = mockHttp(() => ({
      success: true,
      data: {
        items: [
          {
            api_token_id: API_TOKEN,
            name: 'patch-login',
            role_name: 'integration',
            role_id: ROLE,
            raw_key: 'lxat_secret',
            key_hash: 'abc',
            expires_at: null,
          },
        ],
      },
    }));
    const out = captureCliOutput();
    await runApiTokens(['list', '--debug'], {
      http,
      getToken: async () => jwtWithOrg(ORG),
    });
    out.restore();
    expect(process.exitCode).toBe(0);
    const rows = JSON.parse(out.stdout) as Record<string, unknown>[];
    expect(rows).toEqual([
      {
        api_token_id: API_TOKEN,
        name: 'patch-login',
        role_name: 'integration',
        role_id: ROLE,
        expires_at: null,
      },
    ]);
    expect(out.stderr).not.toContain('lxat_secret');
    expect(out.stderr).not.toContain('key_hash');
    expect(out.stdout).not.toContain('abc');
  });

  it('revokes an api token by id', async () => {
    const { http, calls } = mockHttp(() => ({
      success: true,
      data: { api_token_id: API_TOKEN, revoked: true },
    }));
    const out = captureCliOutput();
    await runApiTokens(['revoke', API_TOKEN], { http });
    out.restore();
    expect(process.exitCode).toBe(0);
    expect(calls).toEqual([
      { method: 'DELETE', path: `/organizations/api-tokens/${API_TOKEN}`, body: undefined },
    ]);
    expect(JSON.parse(out.stdout)).toEqual({ api_token_id: API_TOKEN, revoked: true });
  });

  it('creates a deploy token pinned to the given projects', async () => {
    const { http, calls } = mockHttp(() => ({
      success: true,
      data: {
        deploy_token_id: DEPLOY_TOKEN,
        name: 'ci',
        project_ids: [PROJECT_A, PROJECT_B],
        expires_at: null,
        created_at: '2026-12-09T00:00:00.000Z',
        raw_key: 'lxdt_secret',
      },
    }));
    const out = captureCliOutput();
    await runDeployTokens(
      ['create', '--name', 'ci', '--project-id', PROJECT_A, '--project-id', PROJECT_B],
      { http, getToken: async () => jwtWithOrg(ORG) }
    );
    out.restore();
    expect(process.exitCode).toBe(0);
    expect(calls[0]).toEqual({
      method: 'POST',
      path: `/organizations/organizations/${ORG}/deploy-tokens`,
      body: { name: 'ci', project_ids: [PROJECT_A, PROJECT_B] },
    });
    expect(JSON.parse(out.stdout)).toMatchObject({ raw_key: 'lxdt_secret' });
    expect(writeCredentials).not.toHaveBeenCalled();
  });

  it('omits project_ids when a deploy token is org-wide', async () => {
    const { http, calls } = mockHttp(() => ({
      success: true,
      data: {
        deploy_token_id: DEPLOY_TOKEN,
        name: 'ci',
        project_ids: null,
        expires_at: null,
        created_at: '2026-12-09T00:00:00.000Z',
        raw_key: 'lxdt_secret',
      },
    }));
    const out = captureCliOutput();
    await runDeployTokens(['create', '--name', 'ci', '--organization-id', ORG], { http });
    out.restore();
    expect(calls[0]?.body).toEqual({ name: 'ci' });
    expect(process.exitCode).toBe(0);
  });

  it('uses LOXTEP_ORGANIZATION_ID when the session has no org claim', async () => {
    (loadCliConfig as jest.Mock).mockResolvedValue({ config: { organization_id: ORG } });
    const { http, calls } = mockHttp(() => ({
      success: true,
      data: { items: [] },
    }));
    const out = captureCliOutput();
    await runDeployTokens(['list'], { http, getToken: async () => null });
    out.restore();
    expect(process.exitCode).toBe(0);
    expect(calls[0]?.path).toBe(`/organizations/organizations/${ORG}/deploy-tokens`);
    expect(JSON.parse(out.stdout)).toEqual([]);
  });

  it('rejects a missing role, an unknown flag, a bad expiry, and an unknown role', async () => {
    const { http, calls } = mockHttp(() => ({ success: true, data: { items: [] } }));
    const missing = captureCliOutput();
    await runApiTokens(['create', '--name', 'hook'], { http });
    missing.restore();
    expect(process.exitCode).toBe(1);
    expect(missing.stderr).toContain('Usage: loxtep api-tokens');
    expect(calls).toHaveLength(0);

    process.exitCode = 0;
    const unknown = captureCliOutput();
    await runApiTokens(['create', '--name', 'hook', '--role', 'integration', '--project-id', PROJECT_A], {
      http,
    });
    unknown.restore();
    expect(process.exitCode).toBe(1);
    expect(unknown.stderr).toContain('Unknown argument: --project-id');

    process.exitCode = 0;
    const expired = captureCliOutput();
    await runApiTokens(
      ['create', '--name', 'hook', '--role', ROLE, '--expires-at', '2000-01-01T00:00:00.000Z'],
      { http }
    );
    expired.restore();
    expect(process.exitCode).toBe(1);
    expect(expired.stderr).toContain('expires-at must be in the future');
    expect(calls).toHaveLength(0);

    process.exitCode = 0;
    const missingRole = captureCliOutput();
    await runApiTokens(['create', '--name', 'hook', '--role', 'no-such-role'], {
      http,
      getToken: async () => jwtWithOrg(ORG),
    });
    missingRole.restore();
    expect(process.exitCode).toBe(1);
    expect(missingRole.stderr).toContain("No role named 'no-such-role'");
    expect(calls.some(call => call.method === 'POST')).toBe(false);
  });

  it('rejects a deploy revoke id that is not a uuid', async () => {
    const { http, calls } = mockHttp(() => ({}));
    const out = captureCliOutput();
    await runDeployTokens(['revoke', 'not-a-uuid'], { http });
    out.restore();
    expect(process.exitCode).toBe(1);
    expect(out.stderr).toContain('must be a UUID');
    expect(calls).toHaveLength(0);
  });
});
