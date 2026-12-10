import { exchangeApiToken } from './api-token.js';
import { createApiTokenSession } from './api-token-session.js';

const CREDS = {
  access_key_id: 'ASIA',
  secret_access_key: 'secret',
  session_token: 'sess',
  expiration: new Date(Date.now() + 900_000).toISOString(),
};

describe('exchangeApiToken', () => {
  it('POSTs the secret and optional instance id', async () => {
    const fetchFn = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        success: true,
        data: {
          access_token: 'jwt',
          expires_in: 900,
          role: 'integration',
          aws_credentials: CREDS,
        },
      }),
    });
    const r = await exchangeApiToken('https://apidev.loxtep.io', 'lxat_abc', {
      instanceId: '11111111-1111-1111-1111-111111111111',
      fetchFn: fetchFn as unknown as typeof fetch,
    });
    expect(r.role).toBe('integration');
    expect(r.aws_credentials?.access_key_id).toBe('ASIA');
    expect(fetchFn).toHaveBeenCalledWith(
      'https://apidev.loxtep.io/organizations/auth/api-token',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ Authorization: 'Bearer lxat_abc' }),
        body: JSON.stringify({ instance_id: '11111111-1111-1111-1111-111111111111' }),
      })
    );
  });

  it('rejects an exchange with no bus credentials', async () => {
    const fetchFn = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ success: true, data: { access_token: 'jwt', expires_in: 900 } }),
    });
    await expect(
      exchangeApiToken('https://apidev.loxtep.io', 'lxat_abc', {
        fetchFn: fetchFn as unknown as typeof fetch,
      })
    ).rejects.toThrow('Invalid api-token exchange response');
  });
});

describe('createApiTokenSession', () => {
  it('exchanges again inside 60s of expiry and replaces STS credentials', async () => {
    const soon = new Date(Date.now() + 30_000).toISOString();
    const later = new Date(Date.now() + 900_000).toISOString();
    const fetchFn = jest
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          success: true,
          data: {
            access_token: 'jwt-1',
            expires_in: 30,
            role: 'integration',
            aws_credentials: { ...CREDS, expiration: soon, access_key_id: 'OLD' },
          },
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          success: true,
          data: {
            access_token: 'jwt-2',
            expires_in: 900,
            role: 'integration',
            aws_credentials: { ...CREDS, expiration: later, access_key_id: 'NEW' },
          },
        }),
      });
    const seen: string[] = [];
    const session = createApiTokenSession({
      apiUrl: 'https://apidev.loxtep.io',
      apiToken: 'lxat_abc',
      fetchFn: fetchFn as unknown as typeof fetch,
      onCredentials: c => seen.push(c.accessKeyId),
    });
    await session.get_token();
    const second = await session.get_token();
    expect(second).toBe('jwt-2');
    expect(seen).toEqual(['OLD', 'NEW']);
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });
});
