/**
 * CLI: loxtep observe status | observe save-bot <bot-id> --paused true|false --instance <uuid>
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

export async function runObserveStatus(options: ObserveCmdOptions = {}): Promise<void> {
  const { client } = await requireCliClient(options);
  const result = await client.observe.status(options.range);
  console.log(JSON.stringify(result, null, 2));
}

export interface ObserveSaveBotOptions extends ObserveCmdOptions {
  instanceId?: string;
  /** Raw `--paused` value: `true` or `false`. */
  paused?: string;
}

function fail(code: string, message: string, extra: Record<string, unknown> = {}): void {
  console.error(JSON.stringify({ code, message, ...extra }));
  process.exitCode = 1;
}

/** Distinct CLI code for a failed save. A downstream `error_code` is kept as-is. */
export function observeSaveErrorCode(err: unknown): {
  code: string;
  message: string;
  extra: Record<string, unknown>;
} {
  const message = err instanceof Error ? err.message : String(err);
  if (!(err instanceof LoxtepError)) return { code: 'request_failed', message, extra: {} };
  const extra: Record<string, unknown> =
    err.status_code !== undefined ? { http_status: err.status_code } : {};
  const downstream = err.details?.error_code;
  if (typeof downstream === 'string' && downstream) return { code: downstream, message, extra };
  if (err instanceof AuthenticationError) return { code: 'session_expired', message, extra };
  if (err instanceof AuthorizationError) {
    return { code: 'permission_denied', message, extra: { ...extra, required_grant: 'instances:update' } };
  }
  return { code: err.code || 'request_failed', message, extra };
}

/**
 * loxtep observe save-bot <bot-id> --paused true|false --instance <uuid>
 * Saves the bot with `{ id, paused }` (POST /observe/cron/save; instances:update).
 */
export async function runObserveSaveBot(
  botId: string | undefined,
  options: ObserveSaveBotOptions = {}
): Promise<void> {
  if (!botId) {
    fail('bot_id_required', 'Pass the bot id (for example bot:w-...).');
    return;
  }
  if (options.paused !== 'true' && options.paused !== 'false') {
    fail('paused_required', 'Pass --paused true to pause or --paused false to unpause.');
    return;
  }
  const paused = options.paused === 'true';
  const { client } = await requireCliClient(options);
  if (options.instanceId) client.setInstanceId(options.instanceId);
  if (!client.instance_id) {
    fail('instance_required', 'save-bot needs --instance <uuid> or an attached project instance_id.');
    return;
  }
  try {
    const result = await client.observe.save_bot(botId, paused);
    console.log(
      JSON.stringify({ bot_id: botId, instance_id: client.instance_id, paused, result }, null, 2)
    );
  } catch (err) {
    const { code, message, extra } = observeSaveErrorCode(err);
    fail(code, message, { bot_id: botId, instance_id: client.instance_id, ...extra });
  }
}
