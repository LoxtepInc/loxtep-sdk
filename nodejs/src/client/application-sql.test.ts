import { LoxtepClient } from './loxtep-client.js';
import { LoxtepHttpClient } from '../http/client.js';

const page = {
  query_id: 'q1',
  status: 'completed',
  rows: [{ id: 2 }],
  columns: ['id'],
  row_count: 1,
  total_count: 3,
  execution_time_ms: 5,
  sampled: false,
};
const client = new LoxtepClient({
  auth: { type: 'jwt', token: 'test' },
  api_url: 'https://api.example.com',
});
afterEach(() => jest.restoreAllMocks());

it('sends bound values separately and returns the next offset', async () => {
  const post = jest.spyOn(LoxtepHttpClient.prototype, 'post').mockResolvedValue({ data: page });
  const options = { parameters: ["O'Brien"], limit: 1, offset: 1, instance_id: 'i' };
  const sql = 'SELECT id FROM customers WHERE name = ? ORDER BY id';
  expect(await client.query.sql(sql, options)).toEqual({ ...page, next_offset: 2 });
  expect(post).toHaveBeenCalledWith('/dataproducts/warehouse/execute', { sql, ...options });
  post.mockResolvedValue(page);
  expect((await client.query.sql(sql, { ...options, offset: 2 })).next_offset).toBeNull();
});

it.each([
  { status: 'failed' },
  { status: 'partial' },
  { sampled: true },
  { status: undefined },
  { files_expected: 3, files_read: 2 },
  { applied_caps: { row_limit: 1 } },
  { total_count: undefined },
  { rows: [] },
])('rejects incomplete pages %j', async (change) => {
  jest.spyOn(LoxtepHttpClient.prototype, 'post').mockResolvedValue({ ...page, ...change });
  await expect(client.query.sql('SELECT 1', { limit: 1 })).rejects.toMatchObject({
    query_id: 'q1',
  });
});

it('executes only the published name or the compiled, bound table request on the instance', async () => {
  const post = jest
    .spyOn(LoxtepHttpClient.prototype, 'post')
    .mockResolvedValue({ ...page, total_count: 1 });
  const path = '/dataproducts/warehouse/application';
  await client.query.run('overview', { instance_id: 'i', parameters: [1] });
  expect(post).toHaveBeenCalledWith(path, {
    name: 'overview',
    instance_id: 'i',
    parameters: [1],
    limit: 100,
    offset: 0,
  });
  await client
    .table('a.b', { execution: 'instance', instance_id: 'i' })
    .select('id')
    .where('a"b', "O'Brien")
    .where('x', null)
    .orderBy('id', 'desc')
    .limit(1)
    .execute();
  expect(post).toHaveBeenLastCalledWith(path, {
    instance_id: 'i',
    parameters: ["O'Brien"],
    limit: 1,
    offset: 0,
    sql: 'SELECT "id" FROM "a.b" WHERE "a""b" = ? AND "x" IS NULL ORDER BY "id" DESC',
  });
  await expect(client.query.sql('SELECT 1', { execution: 'instance' })).rejects.toThrow(
    'instance_id',
  );
  expect(post).toHaveBeenCalledTimes(2);
});

it('sends administrator policy updates to the grant route', async () => {
  const post = jest
    .spyOn(LoxtepHttpClient.prototype, 'post')
    .mockResolvedValue({ data: { revision: 'v' } });
  const request = {
    operation: 'replace' as const,
    instance_id: 'i',
    api_token_id: 't',
    policy: {
      data_product_ids: ['product'],
      published: [{ name: 'catalog', sql: 'SELECT id FROM products' }],
    },
  };
  expect(await client.query.grants(request)).toEqual({ revision: 'v' });
  expect(post).toHaveBeenCalledWith('/dataproducts/warehouse/grants', request);
});
