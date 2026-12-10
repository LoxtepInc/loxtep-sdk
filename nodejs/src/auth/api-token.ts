import { buildAuthServiceUrl } from '../config/api-path.js';
import type { DeployTokenAwsCredentials } from './deploy-token.js';

/**
 * API-token exchange.
 *
 * A long-lived org-scoped secret (`lxat_...`) is traded for a 15-minute session
 * at the role chosen when the token was issued, plus bus STS credentials.
 * No browser and no user refresh token. Call it again when the session expires.
 *
 * Endpoint: POST {apiUrl}/organizations/auth/api-token
 *   Authorization: Bearer lxat_...
 *   body: { instance_id? }
 *   -> { success, data: { access_token, expires_in, role, aws_credentials } }
 */

const DEFAULT_FETCH = typeof fetch !== 'undefined' ? fetch : undefined;
const API_TOKEN_AUTH_PREFIX = 'organizations';

export interface ApiTokenExchangeResponse {
  access_token: string;
  expires_in: number;
  role: string;
  aws_credentials?: DeployTokenAwsCredentials;
}

function rethrowNetworkError(url: string, err: unknown): never {
  const e = err instanceof Error ? err : new Error(String(err));
  const cause = (e as { cause?: unknown }).cause;
  const causeMsg = cause instanceof Error ? cause.message : cause != null ? String(cause) : '';
  const tail = [e.message, causeMsg].filter(s => s.length > 0).join(' — ');
  throw new Error(`POST ${url} failed${tail ? `: ${tail}` : ''}`);
}

export async function exchangeApiToken(
  apiUrl: string,
  apiToken: string,
  options?: { instanceId?: string; fetchFn?: typeof fetch }
): Promise<ApiTokenExchangeResponse> {
  const base = apiUrl.replace(/\/$/, '');
  const url = buildAuthServiceUrl(base, API_TOKEN_AUTH_PREFIX, '/auth/api-token');
  const fetchFn = options?.fetchFn ?? DEFAULT_FETCH;
  if (!fetchFn) throw new Error('fetch not available');

  const body: { instance_id?: string } = {};
  if (options?.instanceId) body.instance_id = options.instanceId;

  let res: Response;
  try {
    res = await fetchFn(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiToken}`,
      },
      body: JSON.stringify(body),
    });
  } catch (e) {
    rethrowNetworkError(url, e);
  }

  const json = (await res.json().catch(() => ({}))) as {
    success?: boolean;
    data?: {
      access_token?: string;
      expires_in?: number;
      role?: string;
      aws_credentials?: DeployTokenAwsCredentials;
    };
    error?: unknown;
  };

  if (!res.ok) {
    const rawErr = json?.error;
    const msg =
      typeof rawErr === 'string'
        ? rawErr
        : rawErr && typeof rawErr === 'object' && 'message' in rawErr
          ? String((rawErr as { message?: unknown }).message)
          : res.statusText || `api-token exchange failed (${res.status})`;
    throw new Error(msg);
  }

  const payload = json.success === true && json.data && typeof json.data === 'object' ? json.data : undefined;
  if (!payload?.access_token || !payload.aws_credentials?.access_key_id) {
    throw new Error('Invalid api-token exchange response');
  }
  return {
    access_token: payload.access_token,
    expires_in: payload.expires_in ?? 900,
    role: payload.role ?? '',
    aws_credentials: payload.aws_credentials,
  };
}
