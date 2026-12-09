/**
 * CLI: loxtep observe status | pause | resume | checkpoint | set-checkpoint
 *
 * Node commands act on one existing workflow-managed bot on one instance.
 * Recovery flow (one queue):
 *   loxtep observe pause <bot-id> --instance <uuid>
 *   loxtep observe checkpoint <bot-id> --instance <uuid>        # repeat until idle: true
 *   loxtep observe set-checkpoint <bot-id> --instance <uuid> \
 *     --queue queue:<id> --expected <current-eid> --position <new-eid> --confirm
 *   loxtep observe resume <bot-id> --instance <uuid>
 *
 * Failures print one JSON object on stderr with a distinct `code` and exit 1.
 */

import { requireCliClient } from '../create-cli-client.js';
import { LoxtepError } from '../../errors/base.js';
import { AuthenticationError, AuthorizationError } from '../../errors/auth.js';

export interface ObserveCmdOptions {
  configFilePath?: string;
  credentialsPath?: string;
  customerMcpPath?: string;
  /** Catalog interval. Omitted means last 15 minutes. */
  range?: string;
}

export interface ObserveNodeCmdOptions extends ObserveCmdOptions {
  instanceId?: string;
}

export interface ObserveSetCheckpointOptions extends ObserveNodeCmdOptions {
  queue?: string;
  /** Current EID from `observe checkpoint`, or the literal `null` before the first read. */
  expected?: string;
  position?: string;
  confirm?: boolean;
}

export async function runObserveStatus(options: ObserveCmdOptions = {}): Promise<void> {
  const { client } = await requireCliClient(options);
  const result = await client.observe.status(options.range);
  console.log(JSON.stringify(result, null, 2));
}

function fail(code: string, message: string, extra: Record<string, unknown> = {}): void {
  console.error(JSON.stringify({ code, message, ...extra }));
  process.exitCode = 1;
}

/**
 * Map a thrown error to a distinct CLI code. A downstream `error_code`
 * (for example `node_not_idle`) is kept as the code.
 */
export function observeNodeErrorCode(
  err: unknown,
  grant: string
): { code: string; message: string; extra: Record<string, unknown> } {
  const message = err instanceof Error ? err.message : String(err);
  if (err instanceof LoxtepError) {
    const downstream = err.details?.error_code;
    const extra: Record<string, unknown> = {
      ...(err.status_code !== undefined ? { http_status: err.status_code } : {}),
    };
    if (typeof downstream === 'string' && downstream) {
      return { code: downstream, message, extra };
    }
    if (err instanceof AuthenticationError) return { code: 'session_expired', message, extra };
    if (err instanceof AuthorizationError) {
      return { code: 'permission_denied', message, extra: { ...extra, required_grant: grant } };
    }
    return { code: err.code || 'request_failed', message, extra };
  }
  return { code: 'request_failed', message, extra: {} };
}

async function nodeClient(botId: string, options: ObserveNodeCmdOptions) {
  if (!botId) {
    fail('bot_id_required', 'Pass the workflow-managed bot id (for example bot:w-...).');
    return undefined;
  }
  const { client } = await requireCliClient(options);
  if (options.instanceId) client.setInstanceId(options.instanceId);
  if (!client.instance_id) {
    fail('instance_required', 'Node commands need --instance <uuid> or an attached project instance_id.');
    return undefined;
  }
  return client;
}

async function runNode(
  botId: string,
  options: ObserveNodeCmdOptions,
  grant: string,
  call: (client: NonNullable<Awaited<ReturnType<typeof nodeClient>>>) => Promise<unknown>
): Promise<void> {
  const client = await nodeClient(botId, options);
  if (!client) return;
  try {
    const result = await call(client);
    console.log(JSON.stringify(result, null, 2));
  } catch (err) {
    const { code, message, extra } = observeNodeErrorCode(err, grant);
    fail(code, message, { bot_id: botId, instance_id: client.instance_id, ...extra });
  }
}

/** loxtep observe pause <bot-id> --instance <uuid> (instances:update). */
export async function runObservePause(botId: string, options: ObserveNodeCmdOptions = {}): Promise<void> {
  await runNode(botId, options, 'instances:update', async client => ({
    bot_id: botId,
    instance_id: client.instance_id,
    paused: true,
    result: await client.observe.pause_node(botId),
    next: 'Run loxtep observe checkpoint until idle is true',
  }));
}

/** loxtep observe resume <bot-id> --instance <uuid> (instances:update). */
export async function runObserveResume(botId: string, options: ObserveNodeCmdOptions = {}): Promise<void> {
  await runNode(botId, options, 'instances:update', async client => ({
    bot_id: botId,
    instance_id: client.instance_id,
    paused: false,
    result: await client.observe.resume_node(botId),
  }));
}

/** loxtep observe checkpoint <bot-id> --instance <uuid> (instances:read). Shows paused and idle. */
export async function runObserveCheckpoint(
  botId: string,
  options: ObserveNodeCmdOptions = {}
): Promise<void> {
  await runNode(botId, options, 'instances:read', client => client.observe.get_node_checkpoint(botId));
}

/**
 * loxtep observe set-checkpoint <bot-id> --instance <uuid> --queue queue:<id>
 *   --expected <current-eid|null> --position <new-eid> --confirm   (instances:update)
 *
 * Compare-and-set of one queue. The server refuses unless the node is paused
 * and idle (`node_not_idle`) and the current EID still equals --expected
 * (`checkpoint_conflict`). The node stays paused.
 */
export async function runObserveSetCheckpoint(
  botId: string,
  options: ObserveSetCheckpointOptions = {}
): Promise<void> {
  if (!options.queue || !options.position || options.expected === undefined) {
    fail(
      'checkpoint_guard_required',
      'Pass --queue queue:<id>, --expected <current-eid from observe checkpoint>, and --position <new-eid>.'
    );
    return;
  }
  if (!options.confirm) {
    fail('confirmation_required', 'Pass --confirm to write the checkpoint.');
    return;
  }
  const queue = options.queue;
  const expected = options.expected === 'null' ? null : options.expected;
  await runNode(botId, options, 'instances:update', client =>
    client.observe.set_node_checkpoint(botId, {
      position: { [queue]: options.position },
      expected_checkpoint: { [queue]: expected },
      confirm: true,
    })
  );
}
