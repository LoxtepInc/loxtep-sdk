import { createObserveApi, nodeCheckpointPath } from './observe.js';
import type { LoxtepHttpClient } from '../http/client.js';

const BOT = 'bot:w-1111-aaaa-2222-bot-xfm';

function http() {
  return {
    get: jest.fn().mockResolvedValue({ data: { kind: 'rstreams', paused: true, idle: true } }),
    post: jest.fn().mockResolvedValue({ success: true, data: { ok: 1 } }),
  };
}

describe('observe node API (#5774)', () => {
  it('pause and resume send only id and paused to /observe/cron/save', async () => {
    const h = http();
    const api = createObserveApi(h as unknown as LoxtepHttpClient);
    await api.pause_node(BOT);
    await api.resume_node(BOT);
    expect(h.post.mock.calls).toEqual([
      ['/observe/cron/save', { id: BOT, paused: true }],
      ['/observe/cron/save', { id: BOT, paused: false }],
    ]);
  });

  it('reads and writes the scoped node checkpoint route', async () => {
    const h = http();
    const api = createObserveApi(h as unknown as LoxtepHttpClient);
    expect((await api.get_node_checkpoint(BOT)).idle).toBe(true);
    await api.set_node_checkpoint(BOT, {
      position: { 'queue:a': 'z/2' },
      expected_checkpoint: { 'queue:a': 'z/1' },
      confirm: true,
    });
    expect(h.get).toHaveBeenCalledWith(`/observe/source-checkpoint/${encodeURIComponent(BOT)}`);
    expect(h.post.mock.calls[0][0]).toBe(nodeCheckpointPath(BOT));
  });

  it('refuses an empty bot id', () => {
    expect(() => nodeCheckpointPath('')).toThrow('bot_id is required');
  });
});
