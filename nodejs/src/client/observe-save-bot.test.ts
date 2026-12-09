import { createObserveApi } from './observe.js';
import type { LoxtepHttpClient } from '../http/client.js';

const BOT = 'bot:w-1111-aaaa-2222-bot-xfm';

describe('client.observe.save_bot (#5774)', () => {
  it('posts exactly { id, paused } to /observe/cron/save', async () => {
    const http = { get: jest.fn(), post: jest.fn().mockResolvedValue({ success: true, data: { id: BOT } }) };
    const api = createObserveApi(http as unknown as LoxtepHttpClient);
    expect(await api.save_bot(BOT, true)).toEqual({ id: BOT });
    await api.save_bot(BOT, false);
    expect(http.post.mock.calls).toEqual([
      ['/observe/cron/save', { id: BOT, paused: true }],
      ['/observe/cron/save', { id: BOT, paused: false }],
    ]);
  });

  it('refuses an empty bot id or non-boolean paused without a request', async () => {
    const http = { get: jest.fn(), post: jest.fn() };
    const api = createObserveApi(http as unknown as LoxtepHttpClient);
    await expect(api.save_bot('', true)).rejects.toThrow('bot_id is required');
    await expect(api.save_bot(BOT, 'true' as unknown as boolean)).rejects.toThrow('paused must be');
    expect(http.post).not.toHaveBeenCalled();
  });
});
