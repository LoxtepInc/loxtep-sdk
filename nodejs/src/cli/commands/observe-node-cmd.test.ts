/**
 * loxtep observe pause / checkpoint / set-checkpoint / resume (LoxtepInc/loxtep#5774).
 * Fixtures are Stage-shaped; nothing here touches a live bot.
 */

import {
  runObservePause,
  runObserveResume,
  runObserveCheckpoint,
  runObserveSetCheckpoint,
} from './observe-cmd.js';
import { captureCliOutput } from '../__tests__/cli-test-harness.js';
import { requireCliClient } from '../create-cli-client.js';
import { parseHttpError } from '../../errors/parse-http.js';

jest.mock('../create-cli-client.js', () => ({ requireCliClient: jest.fn() }));

const BOT = 'bot:w-1111-aaaa-2222-bot-transformers-xfm-stage0001';
const INSTANCE = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

function mockClient(observe: Record<string, jest.Mock>, instance: string | null = INSTANCE) {
  const client = {
    instance_id: instance ?? undefined,
    setInstanceId: jest.fn((id: string) => {
      client.instance_id = id;
    }),
    observe,
  };
  (requireCliClient as jest.Mock).mockResolvedValue({ client });
  return client;
}

beforeEach(() => {
  process.exitCode = 0;
  jest.clearAllMocks();
});
afterEach(() => {
  process.exitCode = 0;
});

describe('observe node recovery flow', () => {
  it('pauses, reads idle, compare-and-sets one queue, resumes', async () => {
    const observe = {
      pause_node: jest.fn().mockResolvedValue({ id: BOT }),
      get_node_checkpoint: jest.fn().mockResolvedValue({
        kind: 'rstreams',
        position: { 'queue:in': 'z/1' },
        paused: true,
        idle: true,
      }),
      set_node_checkpoint: jest.fn().mockResolvedValue({ kind: 'rstreams' }),
      resume_node: jest.fn().mockResolvedValue({ id: BOT }),
    };
    const client = mockClient(observe, null);
    const out = captureCliOutput();
    await runObservePause(BOT, { instanceId: INSTANCE });
    await runObserveCheckpoint(BOT, { instanceId: INSTANCE });
    await runObserveSetCheckpoint(BOT, {
      instanceId: INSTANCE,
      queue: 'queue:in',
      expected: 'z/1',
      position: 'z/2',
      confirm: true,
    });
    await runObserveResume(BOT, { instanceId: INSTANCE });
    out.restore();

    expect(process.exitCode).toBe(0);
    expect(out.stderr).toBe('');
    expect(client.setInstanceId).toHaveBeenCalledWith(INSTANCE);
    expect(observe.pause_node).toHaveBeenCalledWith(BOT);
    expect(observe.set_node_checkpoint).toHaveBeenCalledWith(BOT, {
      position: { 'queue:in': 'z/2' },
      expected_checkpoint: { 'queue:in': 'z/1' },
      confirm: true,
    });
    expect(observe.resume_node).toHaveBeenCalledWith(BOT);
    expect(out.stdout).toContain('"idle": true');
  });

  it('passes --expected null as JSON null for a queue never read', async () => {
    const observe = { set_node_checkpoint: jest.fn().mockResolvedValue({}) };
    mockClient(observe);
    const out = captureCliOutput();
    await runObserveSetCheckpoint(BOT, {
      queue: 'queue:in',
      expected: 'null',
      position: 'z/2',
      confirm: true,
    });
    out.restore();
    expect(observe.set_node_checkpoint.mock.calls[0][1].expected_checkpoint).toEqual({
      'queue:in': null,
    });
  });
});

describe('observe node guards and failure codes', () => {
  const run = async (fn: () => Promise<void>) => {
    const out = captureCliOutput();
    await fn();
    out.restore();
    return { out, err: out.stderr ? JSON.parse(out.stderr) : undefined };
  };

  it('refuses set-checkpoint without guard or --confirm before any call', async () => {
    const observe = { set_node_checkpoint: jest.fn() };
    mockClient(observe);
    const a = await run(() => runObserveSetCheckpoint(BOT, { queue: 'queue:in', position: 'z/2' }));
    expect(a.err.code).toBe('checkpoint_guard_required');
    const b = await run(() =>
      runObserveSetCheckpoint(BOT, { queue: 'queue:in', expected: 'z/1', position: 'z/2' })
    );
    expect(b.err.code).toBe('confirmation_required');
    expect(observe.set_node_checkpoint).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
  });

  it('needs an instance', async () => {
    const observe = { pause_node: jest.fn() };
    mockClient(observe, null);
    const { err } = await run(() => runObservePause(BOT));
    expect(err.code).toBe('instance_required');
    expect(observe.pause_node).not.toHaveBeenCalled();
  });

  it('keeps node_not_idle for a bot that must be paused first', async () => {
    mockClient({
      set_node_checkpoint: jest.fn().mockRejectedValue(
        parseHttpError(409, {
          error: {
            message: 'Pause the node and wait for its invocation to complete',
            details: { error_code: 'node_not_idle' },
          },
        })
      ),
    });
    const { err } = await run(() =>
      runObserveSetCheckpoint(BOT, { queue: 'queue:in', expected: 'z/1', position: 'z/2', confirm: true })
    );
    expect(err).toMatchObject({ code: 'node_not_idle', http_status: 409, bot_id: BOT });
    expect(err.message).toContain('Pause the node');
    expect(process.exitCode).toBe(1);
  });

  it('names expired session, missing grant and runtime authorization separately', async () => {
    const reject = (status: number, body: unknown) =>
      mockClient({ pause_node: jest.fn().mockRejectedValue(parseHttpError(status, body)) });

    reject(401, { message: 'Unauthorized' });
    const expired = (await run(() => runObservePause(BOT))).err;
    reject(403, { message: 'Forbidden' });
    const denied = (await run(() => runObservePause(BOT))).err;
    reject(403, {
      error: { message: 'Observe runtime refused', details: { error_code: 'runtime_authorization_failed' } },
    });
    const runtime = (await run(() => runObservePause(BOT))).err;
    reject(502, {
      error: { message: 'down', details: { error_code: 'observe_upstream_error' } },
    });
    const upstream = (await run(() => runObservePause(BOT))).err;

    expect(expired.code).toBe('session_expired');
    expect(denied).toMatchObject({ code: 'permission_denied', required_grant: 'instances:update' });
    expect(runtime.code).toBe('runtime_authorization_failed');
    expect(upstream.code).toBe('observe_upstream_error');
  });

  it('checkpoint read reports instances:read as the missing grant', async () => {
    mockClient({
      get_node_checkpoint: jest.fn().mockRejectedValue(parseHttpError(403, { message: 'Forbidden' })),
    });
    const { err } = await run(() => runObserveCheckpoint(BOT));
    expect(err).toMatchObject({ code: 'permission_denied', required_grant: 'instances:read' });
  });
});
