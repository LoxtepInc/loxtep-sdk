/**
 * `loxtep queue info` must fail instead of printing an empty/placeholder result with exit 0 (issue #94).
 */

import { runQueueInfo } from './queue-cmd.js';
import { captureCliOutput } from '../__tests__/cli-test-harness.js';
import { requireCliClient } from '../create-cli-client.js';

jest.mock('../create-cli-client.js', () => ({ requireCliClient: jest.fn() }));

const mockClient = (over: { dp?: unknown; queue?: unknown }) => {
  (requireCliClient as jest.Mock).mockResolvedValue({
    client: {
      instance_id: 'inst-1',
      setInstanceId: jest.fn(),
      build: { data_products: { get_queue_info: jest.fn().mockResolvedValue(over.dp) } },
      observe: { get_queue_metadata: jest.fn().mockResolvedValue(over.queue) },
    },
  });
};

describe('runQueueInfo with --instance', () => {
  beforeEach(() => {
    process.exitCode = 0;
  });
  afterEach(() => {
    process.exitCode = 0;
  });

  it('fails with no_queue when the data product has no queue binding', async () => {
    mockClient({ dp: { queue_name: '', checkpoints: [], readers: [], writers: [], stats: {} } });
    const out = captureCliOutput();
    await runQueueInfo('dp_orders', { instanceId: 'inst-1' });
    out.restore();
    expect(process.exitCode).toBe(1);
    expect(out.stdout).toBe('');
    expect(JSON.parse(out.stderr).code).toBe('no_queue');
  });

  it('fails when the queue is not visible on the instance', async () => {
    mockClient({ queue: { queue_name: 'q1', visibility: 'not_visible', instance_id: 'inst-1' } });
    const out = captureCliOutput();
    await runQueueInfo('q1', { instanceId: 'inst-1', queueName: true });
    out.restore();
    expect(process.exitCode).toBe(1);
    expect(out.stdout).toBe('');
    expect(JSON.parse(out.stderr).code).toBe('not_visible');
  });

  it('prints real queue info and exits 0', async () => {
    mockClient({ dp: { queue_name: 'q1', checkpoints: [], readers: [], writers: [], stats: {} } });
    const out = captureCliOutput();
    await runQueueInfo('dp_orders', { instanceId: 'inst-1' });
    out.restore();
    expect(process.exitCode).toBe(0);
    expect(JSON.parse(out.stdout).queue_name).toBe('q1');
  });
});
