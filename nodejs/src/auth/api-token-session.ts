import type { AwsCredentialIdentity } from '@smithy/types';
import { TokenManager } from './token-manager.js';
import { exchangeApiToken } from './api-token.js';

/**
 * Holds an `lxat_` secret and re-exchanges it within 60s of the session expiry.
 * Each exchange replaces both the JWT and the bus STS credentials.
 */
export function createApiTokenSession(options: {
  apiUrl: string;
  apiToken: string;
  instanceId?: string;
  fetchFn?: typeof fetch;
  onCredentials: (credentials: AwsCredentialIdentity) => void;
}): {
  get_token: () => Promise<string | null>;
  refresh_auth: () => Promise<boolean>;
} {
  const tm = new TokenManager();
  // Earlier of the JWT and the STS expiration. TokenManager.shouldRefresh reads
  // only the JWT `exp` claim, which misses a sooner STS expiry and any test
  // token that is not a real JWT.
  let expiresAt = 0;

  const exchange = async (): Promise<string> => {
    const r = await exchangeApiToken(options.apiUrl, options.apiToken, {
      instanceId: options.instanceId,
      fetchFn: options.fetchFn,
    });
    const creds = r.aws_credentials;
    if (!creds) throw new Error('API token exchange returned no aws_credentials');
    const jwtExp = Math.floor(Date.now() / 1000) + r.expires_in;
    const stsMs = new Date(creds.expiration).getTime();
    const stsExp = Number.isNaN(stsMs) ? jwtExp : Math.floor(stsMs / 1000);
    expiresAt = Math.min(jwtExp, stsExp);
    tm.setToken(r.access_token, undefined, expiresAt);
    const expiration = new Date(creds.expiration);
    options.onCredentials({
      accessKeyId: creds.access_key_id,
      secretAccessKey: creds.secret_access_key,
      sessionToken: creds.session_token,
      ...(Number.isNaN(expiration.getTime()) ? {} : { expiration }),
    });
    return r.access_token;
  };

  const get_token = async (): Promise<string | null> => {
    const now = Math.floor(Date.now() / 1000);
    if (!tm.getToken() || expiresAt - now < 60) return exchange();
    return tm.getToken();
  };

  const refresh_auth = async (): Promise<boolean> => {
    try {
      await exchange();
      return true;
    } catch {
      return false;
    }
  };

  return { get_token, refresh_auth };
}
