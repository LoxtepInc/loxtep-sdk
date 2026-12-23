import {
  exchangeDeployToken,
  LoxtepClient,
  type DeployTokenAwsCredentials,
  type DeployTokenExchangeResponse,
} from '../index.js';

it('exchanges a deploy token through the SDK entry point and signs project-scoped catalog reads', async () => {
  const api_url = 'https://example.invalid';
  const project_id = '33333333-3333-4333-8333-333333333333';
  const aws_credentials: DeployTokenAwsCredentials = {
    access_key_id: 'TESTKEY',
    secret_access_key: 'test-secret',
    session_token: 'test-session',
    expiration: '2099-01-01T00:00:00Z',
  };
  const exchange: DeployTokenExchangeResponse = {
    access_token: 'test.jwt',
    expires_in: 900,
    aws_credentials,
  };
  const fetchFn = jest.fn()
    .mockResolvedValueOnce(Response.json({ success: true, data: exchange }))
    .mockResolvedValueOnce(Response.json({ data: { schema: { schema_id: 'shape' }, versions: [] } }))
    .mockResolvedValueOnce(Response.json({ data: { contract_id: 'contract' } }));

  const session = await exchangeDeployToken(api_url, 'lxdt_test', project_id, { fetchFn });
  const client = LoxtepClient.fromDeployTokenExchange(session, { api_url, project_id, fetch_fn: fetchFn });
  expect((await client.define.shapes.get('shape')).schema.schema_id).toBe('shape');
  expect((await client.define.data_contracts.get('contract')).contract_id).toBe('contract');

  expect(fetchFn).toHaveBeenCalledTimes(3);
  for (const [url, init] of fetchFn.mock.calls.slice(1)) {
    expect(new URL(url).searchParams.get('project_id')).toBe(project_id);
    expect(new Headers(init.headers).get('authorization')).toMatch(/^AWS4-HMAC-SHA256 Credential=TESTKEY\//);
  }
});
