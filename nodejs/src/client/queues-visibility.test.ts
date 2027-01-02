import { createQueuesApi } from './queues.js';
import type { LoxtepHttpClient } from '../http/client.js';
import type { RStreamsSdk } from 'leo-sdk';

function http(body: unknown, instanceId?: string): LoxtepHttpClient {
  return {
    get: jest.fn(async () => body),
    post: jest.fn(),
    put: jest.fn(),
    delete: jest.fn(),
    getDefaultHeader: () => instanceId,
  } as unknown as LoxtepHttpClient;
}

describe('queue visibility', () => {
  it('does not invent checkpoints when the selected instance list is empty', async () => {
    const api = createQueuesApi(http({ queues: [] }, 'instance-a'));
    const meta = await api.get_queue_metadata('q-events');
    expect(meta).toMatchObject({
      queue_name: 'q-events',
      visibility: 'empty_on_selected_instance',
      instance_id: 'instance-a',
    });
    expect(meta.checkpoints).toBeUndefined();
  });

  it('marks a name absent from a non-empty instance list as not_visible', async () => {
    const api = createQueuesApi(
      http({ queues: [{ queue_name: 'other', checkpoints: [{ bot_id: 'bot-1', checkpoint: 'z/9' }] }] }, 'instance-b')
    );
    const meta = await api.get_queue_metadata('q-events');
    expect(meta.visibility).toBe('not_visible');
    expect(meta.instance_id).toBe('instance-b');
    expect(meta.checkpoints).toBeUndefined();
  });

  it('returns the queue that is visible on the selected instance', async () => {
    const api = createQueuesApi(http({ queues: [{ queue_name: 'q-events' }] }, 'instance-a'));
    expect(await api.get_queue_metadata('q-events')).toEqual({ queue_name: 'q-events' });
  });
});

describe('get_reader_checkpoint', () => {
  const eid = 'z/2026/12/31/00/00/1798675200000-0000001';
  const node = (data: Record<string, unknown>) =>
    http({ success: true, data: { kind: 'rstreams', location: 'node', paused: false, idle: false, ...data } });

  it.each([
    ['q-events', 'bot-1'],
    ['queue:q-events', 'bot:bot-1'],
    ['Q-Events', 'bot-1'],
  ])('returns the saved position for %s and %s', async (queue, bot) => {
    const client = node({ position: { 'queue:other': 'z/9', 'queue:q-events': eid } });
    const result = await createQueuesApi(client).get_reader_checkpoint(queue, bot);
    expect(client.get).toHaveBeenCalledWith('/observe/source-checkpoint/bot-1');
    expect(result).toEqual({ bot_id: bot, queue_name: queue, checkpoint: eid, paused: false, idle: false });
  });

  it('returns null for a configured queue with no saved position', async () => {
    const api = createQueuesApi(node({ position: { 'queue:q-events': null } }));
    expect((await api.get_reader_checkpoint('q-events', 'bot-1')).checkpoint).toBeNull();
  });

  it('marks an archived reader', async () => {
    const api = createQueuesApi(node({ archived: true, position: { 'q-events': eid } }));
    expect(await api.get_reader_checkpoint('q-events', 'bot-1')).toMatchObject({ checkpoint: eid, archived: true });
  });

  it.each([
    ['a queue the bot does not read', { position: { 'queue:other': eid } }],
    ['a source node', { kind: 'native_source', checkpoint: null }],
  ])('throws not_a_reader for %s', async (_name, data) => {
    await expect(createQueuesApi(node(data)).get_reader_checkpoint('q-events', 'bot-1')).rejects.toMatchObject({
      code: 'not_a_reader',
    });
  });

  it('passes a failed read through', async () => {
    const client = http({});
    const failure = new Error('Source node is unavailable');
    (client.get as jest.Mock).mockRejectedValue(failure);
    await expect(createQueuesApi(client).get_reader_checkpoint('q-events', 'bot-1')).rejects.toBe(failure);
  });
});

describe('queue reader positions', () => {
  it('resumes after the last event EID when both pages use the same producer bot', async () => {
    const start = 'z/2026/12/01/00/00/1796083200000-0000000';
    const first = 'z/2026/12/01/00/00/1796083200000-0000001';
    const second = 'z/2026/12/01/00/00/1796083200000-0000002';
    const events = [
      { id: 'producer-bot', eid: first, payload: { sample: 1 } },
      { id: 'producer-bot', eid: second, payload: { sample: 2 } },
    ];
    const offloadEvents = jest.fn(async (options: {
      start: string;
      transform: (payload: unknown, event: (typeof events)[number]) => void;
    }) => {
      const event = events.find(event => event.eid > options.start);
      if (event) options.transform(event.payload, event);
    });
    const queues = createQueuesApi(http({}), { rsdk: { offloadEvents } as unknown as RStreamsSdk });
    const reader = await queues.open_reader({
      bot_id: 'audit-reader', queue_name: 'q-events', options: { start, batch_size: 1 },
    });
    const observed = [];
    for await (const event of reader.read()) observed.push(event);
    expect(observed).toMatchObject([
      { event_id: first, source_bot_id: 'producer-bot', payload: { sample: 1 } },
      { event_id: second, source_bot_id: 'producer-bot', payload: { sample: 2 } },
    ]);
    expect(offloadEvents.mock.calls.map(([options]) => options.start)).toEqual([start, first, second]);
  });
});
