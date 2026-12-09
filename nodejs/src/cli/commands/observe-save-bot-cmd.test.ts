/**
 * loxtep observe save-bot (LoxtepInc/loxtep#5774). Stage-shaped fixtures; no live bot.
 */

import { runObserveSaveBot } from './observe-cmd.js';
import { captureCliOutput } from '../__tests__/cli-test-harness.js';
import { requireCliClient } from '../create-cli-client.js';
import { parseHttpError } from '../../errors/parse-http.js';

jest.mock('../create-cli-client.js', () => ({ requireCliClient: jest.fn() }));

const BOT = 'bot:w-1111-aaaa-2222-bot-transformers-xfm-stage0001';
const INSTANCE = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

function mockClient(save_bot: jest.Mock, instance: string | null = INSTANCE) {
  const client = {
    instance_id: instance ?? undefined,
    setInstanceId: jest.fn((id: string) => {
      client.instance_id = id;
    }),
    observe: { save_bot },
  };
  (requireCliClient as jest.Mock).mockResolvedValue({ client });
  return client;
}

async function run(botId: string | undefined, opts: Parameters<typeof runObserveSaveBot>[1]) {
  const out = captureCliOutput();
  await runObserveSaveBot(botId, opts);
  out.restore();
  return { out, err: out.stderr ? JSON.parse(out.stderr) : undefined };
}

beforeEach(() => {
  process.exitCode = 0;
  jest.clearAllMocks();
});
afterEach(() => {
  process.exitCode = 0;
});

describe('loxtep observe save-bot', () => {
  it.each([
    ['true', true],
    ['false', false],
  ])('--paused %s saves paused=%s on the given instance', async (flag, paused) => {
    const save = jest.fn().mockResolvedValue({ id: BOT });
    const client = mockClient(save, null);
    const { out } = await run(BOT, { instanceId: INSTANCE, paused: flag });
    expect(process.exitCode).toBe(0);
    expect(client.setInstanceId).toHaveBeenCalledWith(INSTANCE);
    expect(save).toHaveBeenCalledWith(BOT, paused);
    expect(JSON.parse(out.stdout)).toMatchObject({ bot_id: BOT, instance_id: INSTANCE, paused });
  });

  it('refuses a missing or malformed --paused, bot id or instance before any call', async () => {
    const save = jest.fn();
    mockClient(save);
    expect((await run(BOT, {})).err.code).toBe('paused_required');
    expect((await run(BOT, { paused: 'yes' })).err.code).toBe('paused_required');
    expect((await run(undefined, { paused: 'true' })).err.code).toBe('bot_id_required');
    mockClient(save, null);
    expect((await run(BOT, { paused: 'true' })).err.code).toBe('instance_required');
    expect(save).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
  });

  it('names expired session, missing grant and runtime authorization separately', async () => {
    const reject = (status: number, body: unknown) =>
      mockClient(jest.fn().mockRejectedValue(parseHttpError(status, body)));
    reject(401, { message: 'Unauthorized' });
    const expired = (await run(BOT, { paused: 'true' })).err;
    reject(403, { message: 'Forbidden' });
    const denied = (await run(BOT, { paused: 'true' })).err;
    reject(403, {
      error: { message: 'Observe runtime refused', details: { error_code: 'runtime_authorization_failed' } },
    });
    const runtime = (await run(BOT, { paused: 'true' })).err;
    reject(502, { error: { message: 'down', details: { error_code: 'observe_upstream_error' } } });
    const upstream = (await run(BOT, { paused: 'true' })).err;

    expect(expired.code).toBe('session_expired');
    expect(denied).toMatchObject({ code: 'permission_denied', required_grant: 'instances:update' });
    expect(runtime).toMatchObject({ code: 'runtime_authorization_failed', http_status: 403, bot_id: BOT });
    expect(upstream.code).toBe('observe_upstream_error');
    expect(process.exitCode).toBe(1);
  });
});
