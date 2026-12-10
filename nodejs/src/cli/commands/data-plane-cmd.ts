/**
 * CLI for Iceberg control, read-only export, query receipts, and governance gaps.
 * Commands call the existing REST API. A queued rebuild is not completion.
 */

import { readFile } from 'fs/promises';
import type { LoxtepClient } from '../../client/loxtep-client.js';
import type { IcebergIndexesInput } from '../../client/data-products-types.js';
import { requireCliClient, type CreateCliClientOptions } from '../create-cli-client.js';

const ENABLE_WINDOWS = new Set(['now', '1h', '6h', '1d', '7d', '30d', 'all']);
const REJECTED_REBUILD_SCOPES = new Set([
  'start',
  'all',
  'now',
  'checkpoint',
  'start_of_queue',
  '1h',
  '6h',
  '1d',
  '7d',
  '30d',
]);

export interface CliIo {
  log: (line: string) => void;
  error: (line: string) => void;
}

const defaultIo: CliIo = {
  log: line => console.log(line),
  error: line => console.error(line),
};

function emit(io: CliIo, json: boolean, value: unknown): void {
  io.log(json ? JSON.stringify(value) : JSON.stringify(value, null, 2));
}

function fail(
  io: CliIo,
  json: boolean,
  code: string,
  message: string,
  extra: Record<string, unknown> = {},
  exitCode = 1
): number {
  const payload = { code, message, ...extra };
  const job = typeof extra.job_id === 'string' ? ` job_id=${extra.job_id}` : '';
  io.error(json ? JSON.stringify(payload) : `${code}: ${message}${job}`);
  return exitCode;
}

export function argValue(args: string[], name: string): string | undefined {
  const idx = args.indexOf(name);
  if (idx < 0) return undefined;
  const value = args[idx + 1];
  if (!value || value.startsWith('--')) return undefined;
  return value;
}

export function hasFlag(args: string[], name: string): boolean {
  return args.includes(name);
}

export function parseDurationMs(value: string): number | undefined {
  const match = /^(\d+)(ms|s|m|h)$/.exec(value.trim());
  if (!match) return undefined;
  const amount = Number(match[1]);
  if (!Number.isFinite(amount) || amount < 0) return undefined;
  const unit = match[2];
  if (unit === 'ms') return amount;
  if (unit === 's') return amount * 1000;
  if (unit === 'm') return amount * 60_000;
  return amount * 3_600_000;
}

function isQueueEid(value: string): boolean {
  return value.startsWith('z/');
}

export interface RebuildRequestBody {
  confirm: true;
  backfill_from: string;
  end_checkpoint?: string;
  dry_run: boolean;
}

export function validateRebuildArgs(
  args: string[]
): { ok: true; body: RebuildRequestBody; end_bound: 'evergreen' | 'checkpoint' } | { ok: false; code: string; message: string } {
  const mode = argValue(args, '--backfill-from');
  if (!mode) {
    return {
      ok: false,
      code: 'scope_required',
      message:
        'Rebuild requires --backfill-from <z/|z/…eid>. z/ is the start of the queue.',
    };
  }
  if (REJECTED_REBUILD_SCOPES.has(mode)) {
    return {
      ok: false,
      code: 'unsupported_scope',
      message: `Rebuild does not accept backfill_from ${mode}. Pass a z/ queue eid (z/ is the start of the queue).`,
    };
  }
  const dryRun = hasFlag(args, '--dry-run');
  if (!dryRun && !hasFlag(args, '--confirm')) {
    return {
      ok: false,
      code: 'confirm_required',
      message: 'A rebuild deletes and recreates the table. Pass --confirm. --dry-run does not require it.',
    };
  }
  const end = argValue(args, '--end-checkpoint');
  if (end && !isQueueEid(end)) {
    return { ok: false, code: 'invalid_end_checkpoint', message: '--end-checkpoint must be a z/ event id' };
  }
  const body: RebuildRequestBody = { confirm: true, backfill_from: mode, dry_run: dryRun };
  if (isQueueEid(mode)) {
    body.backfill_from = mode;
  } else {
    return {
      ok: false,
      code: 'unsupported_scope',
      message: `Unsupported --backfill-from ${mode}`,
    };
  }
  if (end) body.end_checkpoint = end;
  return { ok: true, body, end_bound: end ? 'checkpoint' : 'evergreen' };
}

/** Failed dry-run checks the API returns in details.result.validations (422). */
function failedValidations(details: Record<string, unknown>): Array<Record<string, unknown>> {
  const result =
    details.result && typeof details.result === 'object'
      ? (details.result as Record<string, unknown>)
      : undefined;
  const validations = Array.isArray(result?.validations) ? result.validations : [];
  return validations.filter(
    (v): v is Record<string, unknown> =>
      !!v && typeof v === 'object' && (v as Record<string, unknown>).ok === false
  );
}

/**
 * The refusal reason must be in the printed message, not only in details:
 * append details.error / downstream_message and any failed dry-run checks
 * that the API's message does not already contain.
 */
export function errorFields(err: unknown): {
  message: string;
  code?: string;
  job_id?: string;
  validations?: Array<Record<string, unknown>>;
} {
  const record = err && typeof err === 'object' ? (err as Record<string, unknown>) : {};
  const details =
    record.details && typeof record.details === 'object'
      ? (record.details as Record<string, unknown>)
      : {};
  const code =
    typeof details.code === 'string'
      ? details.code
      : typeof record.code === 'string'
        ? record.code
        : undefined;
  const jobId =
    typeof details.job_id === 'string'
      ? details.job_id
      : typeof record.job_id === 'string'
        ? record.job_id
        : undefined;
  let message = err instanceof Error ? err.message : String(err);
  for (const key of ['error', 'downstream_message'] as const) {
    const extra = details[key];
    if (typeof extra === 'string' && extra.trim() && !message.includes(extra.trim())) {
      message = `${message}: ${extra.trim()}`;
    }
  }
  const failed = failedValidations(details);
  for (const v of failed) {
    const line = `${String(v.check ?? 'check')}: ${String(v.detail ?? 'failed')}`;
    if (!message.includes(line)) message = `${message}; ${line}`;
  }
  return {
    message,
    code,
    job_id: jobId,
    ...(failed.length > 0 ? { validations: failed } : {}),
  };
}

function applyInstance(client: LoxtepClient, args: string[], io: CliIo, json: boolean): number | undefined {
  const instance = argValue(args, '--instance');
  if (instance) client.setInstanceId(instance);
  return undefined;
}

function requireInstance(client: LoxtepClient, io: CliIo, json: boolean): number | undefined {
  if (client.instance_id) return undefined;
  return fail(
    io,
    json,
    'instance_required',
    'Select an instance with --instance or attach a project that has instance_id'
  );
}

type WriterLag = {
  status: 'caught_up' | 'lag';
  checkpoint_eid: string;
  queue_head_eid: string | null;
  lag_events: number | null;
};

/**
 * Reads `data_sync.queue_lag` from the Iceberg health response (loxtep#3196:
 * status caught_up | lag | unknown, checkpoint_eid, queue_head_eid, lag_events,
 * reason). Returns an error body instead of guessing when the fields are absent.
 */
function readWriterLag(
  health: Record<string, unknown>
): { lag: WriterLag } | { error: Record<string, unknown> } {
  const dataSync =
    health.data_sync && typeof health.data_sync === 'object'
      ? (health.data_sync as Record<string, unknown>)
      : undefined;
  const raw =
    dataSync?.queue_lag && typeof dataSync.queue_lag === 'object'
      ? (dataSync.queue_lag as Record<string, unknown>)
      : undefined;
  if (!raw || typeof raw.status !== 'string') {
    return {
      error: {
        code: 'writer_lag_missing',
        message:
          'Iceberg health has no data_sync.queue_lag with a status, so writer progress cannot be checked. Not treated as caught up.',
      },
    };
  }
  if (raw.status === 'unknown') {
    return {
      error: {
        code: 'writer_lag_unknown',
        message: `Iceberg health reports writer lag as unknown (${
          typeof raw.reason === 'string' && raw.reason ? raw.reason : 'no reason given'
        }). Not treated as caught up.`,
        checkpoint_eid: raw.checkpoint_eid ?? null,
        queue_head_eid: raw.queue_head_eid ?? null,
      },
    };
  }
  if (
    (raw.status !== 'caught_up' && raw.status !== 'lag') ||
    typeof raw.checkpoint_eid !== 'string' ||
    raw.checkpoint_eid.length === 0
  ) {
    return {
      error: {
        code: 'writer_lag_missing',
        message: `Iceberg health data_sync.queue_lag is not usable (status=${String(raw.status)}, checkpoint_eid ${
          typeof raw.checkpoint_eid === 'string' && raw.checkpoint_eid ? 'present' : 'missing'
        }). Not treated as caught up.`,
      },
    };
  }
  return {
    lag: {
      status: raw.status,
      checkpoint_eid: raw.checkpoint_eid,
      queue_head_eid: typeof raw.queue_head_eid === 'string' ? raw.queue_head_eid : null,
      lag_events: typeof raw.lag_events === 'number' ? raw.lag_events : null,
    },
  };
}

/**
 * Waits for the Iceberg writer's LeoCron checkpoint to reach the queue head seen
 * on the first poll. Rebuild/backfill job status and ids are labels and are
 * never consulted. If the checkpoint does not move for `waitMs`, exits 2 with
 * the last checkpoint.
 */
export async function pollIcebergWriterLag(input: {
  readHealth: () => Promise<Record<string, unknown>>;
  waitMs: number;
  intervalMs: number;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}): Promise<{ exitCode: number; body: Record<string, unknown> }> {
  const sleep = input.sleep ?? (ms => new Promise(resolve => setTimeout(resolve, ms)));
  const now = input.now ?? (() => Date.now());
  let target: string | null = null;
  let lastCheckpoint: string | undefined;
  let lastProgressAt = now();
  while (true) {
    const health = await input.readHealth();
    const read = readWriterLag(health);
    if ('error' in read) {
      return { exitCode: 1, body: { ...read.error, completed: false, health } };
    }
    const { lag } = read;
    if (target === null) target = lag.queue_head_eid ?? lag.checkpoint_eid;
    if (lag.checkpoint_eid !== lastCheckpoint) {
      lastCheckpoint = lag.checkpoint_eid;
      lastProgressAt = now();
    }
    if (lag.status === 'caught_up' || lag.checkpoint_eid >= target) {
      return {
        exitCode: 0,
        body: {
          status: 'caught_up',
          completed: true,
          checkpoint_eid: lag.checkpoint_eid,
          queue_head_eid: lag.queue_head_eid,
          target_eid: target,
          health,
        },
      };
    }
    if (now() - lastProgressAt >= input.waitMs) {
      return {
        exitCode: 2,
        body: {
          code: 'wait_timeout',
          message:
            'Writer checkpoint did not advance before the timeout. Nothing was resubmitted or cancelled.',
          status: 'lag',
          completed: false,
          checkpoint_eid: lag.checkpoint_eid,
          queue_head_eid: lag.queue_head_eid,
          target_eid: target,
          lag_events: lag.lag_events,
          health,
        },
      };
    }
    await sleep(input.intervalMs);
  }
}

function inspectionOf(health: Record<string, unknown>): string {
  if (health.not_applicable === true) return 'not_applicable';
  const assessment =
    health.assessment && typeof health.assessment === 'object'
      ? (health.assessment as Record<string, unknown>)
      : undefined;
  const status = typeof assessment?.status === 'string' ? assessment.status : undefined;
  if (!assessment) return 'unreadable';
  if (status === 'empty_ok') return 'empty_ok';
  if (status === 'unknown' || status === 'managed_s3_tables') return 'unknown';
  if (status === 'unreadable') return 'unreadable';
  return 'ok';
}

export interface IcebergClock {
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

export async function executeIceberg(
  client: LoxtepClient,
  args: string[],
  io: CliIo,
  clock?: IcebergClock
): Promise<number> {
  const json = hasFlag(args, '--json');
  const action = args[0];
  const productId = args[1];
  applyInstance(client, args, io, json);
  if (!action || !productId || productId.startsWith('--')) {
    return fail(
      io,
      json,
      'usage',
      'loxtep data-products iceberg rebuild|status|cancel|enable|config|health|files|snapshots|schema|history|indexes|trace <product-id>'
    );
  }

  try {
    if (action === 'rebuild') {
      const validated = validateRebuildArgs(args);
      if (!validated.ok) return fail(io, json, validated.code, validated.message);
      const accepted = await client.build.data_products.iceberg.rebuild(productId, validated.body);
      const jobId = typeof accepted.job_id === 'string' ? accepted.job_id : undefined;
      const receipt: Record<string, unknown> = {
        ...accepted,
        job_id: jobId,
        data_product_id: accepted.data_product_id ?? productId,
        accepted_status: accepted.status ?? null,
        status: validated.body.dry_run ? 'dry_run' : accepted.status ?? 'queued',
        completed: false,
        backfill_from: validated.body.backfill_from,
        end_checkpoint: validated.body.end_checkpoint ?? null,
        end_bound: validated.end_bound,
        dry_run: validated.body.dry_run,
        confirm_sent_for_api_gate: true,
        destructive: validated.body.dry_run ? false : true,
      };
      const waitArg = argValue(args, '--wait');
      if (!waitArg) {
        emit(io, json, receipt);
        return 0;
      }
      const waitMs = parseDurationMs(waitArg);
      if (waitMs == null) {
        return fail(io, json, 'invalid_wait', '--wait expects a duration such as 30s');
      }
      const intervalArg = argValue(args, '--interval') ?? '5s';
      const intervalMs = parseDurationMs(intervalArg);
      if (intervalMs == null) {
        return fail(io, json, 'invalid_interval', '--interval expects a duration such as 5s');
      }
      const polled = await pollIcebergWriterLag({
        waitMs,
        intervalMs,
        now: clock?.now,
        sleep: clock?.sleep,
        readHealth: async () => client.build.data_products.iceberg.health(productId),
      });
      emit(io, json, { ...receipt, ...polled.body, requested: receipt });
      return polled.exitCode;
    }

    if (action === 'status') {
      const waitArg = argValue(args, '--wait');
      if (waitArg) {
        const waitMs = parseDurationMs(waitArg);
        const intervalMs = parseDurationMs(argValue(args, '--interval') ?? '5s');
        if (waitMs == null || intervalMs == null) {
          return fail(io, json, 'invalid_wait', '--wait and --interval expect durations such as 30s');
        }
        const polled = await pollIcebergWriterLag({
          waitMs,
          intervalMs,
          now: clock?.now,
          sleep: clock?.sleep,
          readHealth: async () => client.build.data_products.iceberg.health(productId),
        });
        emit(io, json, polled.body);
        return polled.exitCode;
      }
      const health = await client.build.data_products.iceberg.health(productId);
      const rebuild =
        health.rebuild_status && typeof health.rebuild_status === 'object'
          ? (health.rebuild_status as Record<string, unknown>)
          : undefined;
      emit(io, json, {
        job_id: rebuild?.job_id,
        status: rebuild?.status,
        health,
      });
      return 0;
    }

    if (action === 'cancel') {
      const result = await client.build.data_products.iceberg.cancel(productId);
      emit(io, json, { ...result, completed: false });
      return 0;
    }

    if (action === 'enable') {
      const configText = argValue(args, '--config') ?? (argValue(args, '--file') ? await readFile(argValue(args, '--file') as string, 'utf8') : undefined);
      if (!configText) {
        return fail(io, json, 'config_required', 'enable requires --config <json> or --file <path>. No partition is invented.');
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(configText);
      } catch {
        return fail(io, json, 'invalid_config', 'Iceberg config must be JSON');
      }
      const record = parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
      const icebergConfig = record.iceberg_config ?? record;
      const window = argValue(args, '--backfill-from');
      if (window && !ENABLE_WINDOWS.has(window)) {
        return fail(
          io,
          json,
          'unsupported_scope',
          'enable --backfill-from accepts now, 1h, 6h, 1d, 7d, 30d, or all. Omit it to load no history. z/ event ids are not accepted here.'
        );
      }
      const body: Record<string, unknown> = { iceberg_config: icebergConfig };
      if (window) body.backfill_from = window;
      const result = await client.build.data_products.iceberg.enable(productId, body);
      emit(io, json, result);
      return 0;
    }

    if (action === 'config') {
      if (hasFlag(args, '--put')) {
        const file = argValue(args, '--file');
        if (!file) return fail(io, json, 'file_required', 'config --put requires --file <json>');
        const parsed = JSON.parse(await readFile(file, 'utf8')) as Record<string, unknown>;
        const result = await client.build.data_products.iceberg.put_config(productId, parsed);
        emit(io, json, result);
        return 0;
      }
      const status = await client.build.data_products.iceberg.status(productId);
      emit(io, json, {
        source: 'GET /dataproducts/{id}/iceberg',
        iceberg_config: status.iceberg_config ?? null,
        status,
      });
      return 0;
    }

    if (action === 'health') {
      emit(io, json, await client.build.data_products.iceberg.health(productId));
      return 0;
    }
    if (action === 'files') {
      emit(io, json, await client.build.data_products.iceberg.files(productId));
      return 0;
    }
    if (action === 'snapshots') {
      emit(io, json, await client.build.data_products.iceberg.snapshots(productId));
      return 0;
    }
    if (action === 'schema') {
      const [product, health, icebergStatus] = await Promise.all([
        client.build.data_products.get(productId, { include_schema: true }),
        client.build.data_products.iceberg.health(productId),
        client.build.data_products.iceberg.status(productId),
      ]);
      const assessment =
        health.assessment && typeof health.assessment === 'object'
          ? (health.assessment as Record<string, unknown>)
          : null;
      const configured =
        icebergStatus.iceberg_config && typeof icebergStatus.iceberg_config === 'object'
          ? (icebergStatus.iceberg_config as Record<string, unknown>)
          : null;
      emit(io, json, {
        catalog: (product as { schema?: unknown }).schema ?? null,
        physical: assessment
          ? {
              metadata_fields: assessment.metadata_fields ?? [],
              partition: assessment.metadata_partition_summary ?? assessment.registered_partition_summary ?? null,
              total_data_files: assessment.total_data_files ?? null,
              snapshot_count: assessment.snapshot_count ?? null,
              configured_partition: configured?.partition ?? configured?.partition_spec ?? null,
            }
          : {
              metadata_fields: null,
              partition: null,
              total_data_files: null,
              snapshot_count: null,
              configured_partition: configured?.partition ?? configured?.partition_spec ?? null,
            },
        materialization: {
          status: assessment?.status ?? null,
          needs_rebuild: assessment?.needs_rebuild ?? null,
          rebuild_status: health.rebuild_status ?? null,
          backfill_status: health.backfill_status ?? null,
          writer_sync: health.writer_sync ?? icebergStatus.writer_sync ?? null,
        },
        inspection: inspectionOf(health),
      });
      return 0;
    }
    if (action === 'history') {
      const mode = args[2];
      if (mode === undefined || mode.startsWith('--')) {
        const health = await client.build.data_products.iceberg.health(productId);
        emit(io, json, health.history ?? { status: 'not_applicable' });
        return 0;
      }
      if (mode !== 'on' && mode !== 'off') {
        return fail(io, json, 'usage', 'loxtep data-products iceberg history <product-id> [on|off] [--confirm]');
      }
      if (mode === 'off' && !hasFlag(args, '--confirm')) {
        return fail(
          io,
          json,
          'confirm_required',
          'Turning history off stops appends; events while off are never recorded. Rows already written stay. Re-run with --confirm.'
        );
      }
      const result = await client.build.data_products.iceberg.set_history(productId, mode === 'on', {
        confirm: mode === 'off',
      });
      emit(io, json, result);
      return 0;
    }

    if (action === 'indexes') {
      const patch: IcebergIndexesInput = {};
      const analytics = argValue(args, '--analytics');
      if (args.includes('--analytics')) {
        if (analytics !== 'on' && analytics !== 'off') {
          return fail(io, json, 'invalid_analytics', '--analytics expects on or off');
        }
        patch.analytics_indexes_enabled = analytics === 'on';
      }
      if (args.includes('--bloom')) {
        const bloom = argValue(args, '--bloom');
        if (!bloom) return fail(io, json, 'invalid_bloom', '--bloom expects col1,col2 or none');
        patch.bloom_filter_columns =
          bloom === 'none' ? [] : bloom.split(',').map(c => c.trim()).filter(Boolean);
      }
      const embeddingFields = argValue(args, '--embeddings-fields');
      if (hasFlag(args, '--embeddings-off')) {
        if (embeddingFields) {
          return fail(io, json, 'usage', 'Use --embeddings-off or --embeddings-fields, not both');
        }
        patch.row_embeddings = null;
      } else if (args.includes('--embeddings-fields')) {
        const fields = (embeddingFields ?? '').split(',').map(f => f.trim()).filter(Boolean);
        if (fields.length === 0) {
          return fail(io, json, 'invalid_embeddings', '--embeddings-fields expects field1,field2');
        }
        const dims = argValue(args, '--embeddings-dimensions');
        if (dims !== undefined && !['256', '512', '1024'].includes(dims)) {
          return fail(io, json, 'invalid_embeddings', '--embeddings-dimensions expects 256, 512 or 1024');
        }
        const mode = argValue(args, '--embeddings-mode');
        if (mode !== undefined && !['live', 'batch', 'hybrid'].includes(mode)) {
          return fail(io, json, 'invalid_embeddings', '--embeddings-mode expects live, batch or hybrid');
        }
        patch.row_embeddings = {
          fields,
          ...(dims ? { dimensions: Number(dims) as 256 | 512 | 1024 } : {}),
          ...(mode ? { mode: mode as 'live' | 'batch' | 'hybrid' } : {}),
        };
      }
      if (Object.keys(patch).length === 0) {
        const product = (await client.build.data_products.get(productId)) as {
          metadata?: Record<string, unknown>;
        };
        const prefs = (product.metadata?.storage_indexing_preferences ??
          product.metadata?.storageIndexingPreferences ??
          {}) as Record<string, unknown>;
        emit(io, json, {
          data_product_id: productId,
          analytics_indexes_enabled:
            prefs.analytics_indexes_enabled ?? prefs.analyticsIndexesEnabled ?? false,
          bloom_filter_columns: prefs.bloom_filter_columns ?? prefs.bloomFilterColumns ?? [],
          row_embeddings: prefs.row_embeddings ?? prefs.rowEmbeddings ?? null,
          history_enabled: prefs.history_enabled ?? prefs.historyEnabled ?? false,
        });
        return 0;
      }
      emit(io, json, await client.build.data_products.iceberg.set_indexes(productId, patch));
      return 0;
    }

    if (action === 'trace') {
      const eid = argValue(args, '--eid');
      if (!eid) return fail(io, json, 'eid_required', 'trace requires --eid <z/… queue eid>');
      const bounds: { max_hops?: number; max_rows?: number } = {};
      for (const [flag, key, max] of [
        ['--max-hops', 'max_hops', 10],
        ['--max-rows', 'max_rows', 200],
      ] as const) {
        if (!args.includes(flag)) continue;
        const raw = argValue(args, flag);
        const n = raw === undefined ? Number.NaN : Number(raw);
        if (!Number.isInteger(n) || n < 1 || n > max) {
          return fail(io, json, 'invalid_bound', `${flag} must be an integer from 1 to ${max}`);
        }
        bounds[key] = n;
      }
      emit(io, json, await client.build.data_products.iceberg.trace(productId, eid, bounds));
      return 0;
    }
    return fail(io, json, 'usage', `Unknown iceberg action ${action}`);
  } catch (err) {
    const fields = errorFields(err);
    return fail(io, json, fields.code || 'request_failed', fields.message, {
      job_id: fields.job_id,
      ...(fields.validations ? { validations: fields.validations } : {}),
    });
  }
}

export async function executeExport(
  client: LoxtepClient,
  args: string[],
  io: CliIo = defaultIo
): Promise<number> {
  const json = hasFlag(args, '--json');
  applyInstance(client, args, io, json);
  const missing = requireInstance(client, io, json);
  if (missing) return missing;
  const productId = args[0];
  if (!productId || productId.startsWith('--')) {
    return fail(io, json, 'usage', 'loxtep data-products export <product-id> --start <eid> | --from-beginning');
  }
  if (!hasFlag(args, '--from-beginning') && !argValue(args, '--start')) {
    return fail(io, json, 'start_required', 'export requires --start <eid> or --from-beginning');
  }
  const limitText = argValue(args, '--limit');
  const pagesText = argValue(args, '--max-pages');
  try {
    const result = await client.build.data_products.export_events(productId, {
      start: argValue(args, '--start'),
      end: argValue(args, '--end'),
      from_beginning: hasFlag(args, '--from-beginning'),
      limit: limitText ? Number(limitText) : undefined,
      max_pages: pagesText ? Number(pagesText) : undefined,
    });
    emit(io, json, result);
    return 0;
  } catch (err) {
    const fields = errorFields(err);
    return fail(io, json, fields.code || 'request_failed', fields.message);
  }
}

export async function executePrimaryEntity(
  client: LoxtepClient,
  productId: string,
  io: CliIo = defaultIo,
  json = false
): Promise<number> {
  try {
    const product = await client.build.data_products.get(productId, { include_schema: true });
    const schema = (product as { schema?: { entities?: unknown; fields?: unknown } }).schema;
    emit(io, json, {
      data_product_id: productId,
      entities: schema?.entities ?? [],
      writable: false,
      message:
        'Primary entity is read from schema.entities. Change it with define submit-shape, then approve and apply. This command does not invent a key.',
    });
    return 0;
  } catch (err) {
    const fields = errorFields(err);
    return fail(io, json, fields.code || 'request_failed', fields.message);
  }
}

export async function executeGlossary(
  client: LoxtepClient,
  args: string[],
  io: CliIo = defaultIo
): Promise<number> {
  const json = hasFlag(args, '--json');
  const action = args[0];
  const productId = args[1];
  if (!productId) return fail(io, json, 'usage', 'loxtep define glossary|apply-glossary <product-id>');
  try {
    if (action === 'glossary') {
      emit(io, json, await client.build.data_products.get_lexicon(productId));
      return 0;
    }
    if (action === 'apply-glossary') {
      const revisionText = argValue(args, '--mapping-revision');
      const result = await client.meaning.semantic.apply_glossary_bindings({
        data_product_id: productId,
        ...(revisionText ? { mapping_revision: Number(revisionText) } : {}),
      });
      emit(io, json, result);
      return 0;
    }
    return fail(io, json, 'usage', `Unknown define action ${action}`);
  } catch (err) {
    const fields = errorFields(err);
    return fail(io, json, fields.code || 'request_failed', fields.message);
  }
}

export async function executeContractUpdate(
  client: LoxtepClient,
  args: string[],
  io: CliIo = defaultIo
): Promise<number> {
  const json = hasFlag(args, '--json');
  const contractId = args[0];
  const schemaVersionId = argValue(args, '--schema-version-id');
  if (!contractId || !schemaVersionId) {
    return fail(
      io,
      json,
      'usage',
      'loxtep data-contracts update <id> --schema-version-id <uuid>'
    );
  }
  try {
    const updated = await client.define.data_contracts.update(contractId, {
      schema_version_id: schemaVersionId,
    });
    emit(io, json, updated);
    return 0;
  } catch (err) {
    const fields = errorFields(err);
    return fail(io, json, fields.code || 'request_failed', fields.message);
  }
}

const QUALITY_SUGGESTION_DECIDE_USAGE =
  'loxtep quality-rules accept|dismiss <data-product-id> --run-id <id> --key <suggestion_key> [--file <overrides.json>]';

const QUALITY_RULES_USAGE =
  'loxtep quality-rules list|get <id>|create --file <json>|update <id> --file <json>|delete <id>' +
  ' | suggest <data-product-id> | suggestions <data-product-id> | accept|dismiss <data-product-id> --run-id <id> --key <suggestion_key> [--file <overrides.json>]';

export async function executeQualityRules(
  client: LoxtepClient,
  args: string[],
  io: CliIo = defaultIo
): Promise<number> {
  const json = hasFlag(args, '--json');
  const action = args[0];
  try {
    if (action === 'list') {
      emit(
        io,
        json,
        await client.define.quality_rules.list({
          data_product_id: argValue(args, '--data-product-id'),
          rule_type: argValue(args, '--rule-type'),
          severity: argValue(args, '--severity'),
        })
      );
      return 0;
    }
    if (action === 'get' && args[1]) {
      emit(
        io,
        json,
        await client.define.quality_rules.get(args[1], {
          data_product_id: argValue(args, '--data-product-id'),
        })
      );
      return 0;
    }
    if (action === 'create' || action === 'update') {
      const file = argValue(args, '--file');
      if (!file) return fail(io, json, 'file_required', `quality-rules ${action} requires --file <json>`);
      const body = JSON.parse(await readFile(file, 'utf8'));
      const result =
        action === 'create'
          ? await client.define.quality_rules.create(body)
          : await client.define.quality_rules.update(args[1], body);
      emit(io, json, result);
      return 0;
    }
    if (action === 'delete' && args[1]) {
      emit(io, json, await client.define.quality_rules.delete(args[1]));
      return 0;
    }
    if (action === 'suggest' && args[1]) {
      emit(io, json, await client.define.quality_rules.suggestions.request(args[1]));
      return 0;
    }
    if (action === 'suggestions' && args[1]) {
      emit(io, json, await client.define.quality_rules.suggestions.get(args[1]));
      return 0;
    }
    if ((action === 'accept' || action === 'dismiss') && args[1]) {
      const runId = argValue(args, '--run-id');
      const key = argValue(args, '--key');
      if (!runId || !key) {
        return fail(io, json, 'usage', QUALITY_SUGGESTION_DECIDE_USAGE);
      }
      const file = argValue(args, '--file');
      if (file && action === 'dismiss') {
        return fail(io, json, 'usage', '--file (overrides) is only allowed with accept');
      }
      const overrides = file ? JSON.parse(await readFile(file, 'utf8')) : undefined;
      emit(
        io,
        json,
        await client.define.quality_rules.suggestions.decide(args[1], {
          run_id: runId,
          suggestion_key: key,
          action,
          ...(overrides ? { overrides } : {}),
        })
      );
      return 0;
    }
    return fail(io, json, 'usage', QUALITY_RULES_USAGE);
  } catch (err) {
    const fields = errorFields(err);
    return fail(io, json, fields.code || 'request_failed', fields.message);
  }
}

const DELIVERY_SUGGESTIONS_USAGE =
  'loxtep delivery suggest <data-product-id> | suggestions <data-product-id> | accept|dismiss <data-product-id> --run-id <id> --method <sql|api_endpoint|webhook|export|bi_connect>';

const SUGGESTABLE_METHODS = ['sql', 'api_endpoint', 'webhook', 'export', 'bi_connect'] as const;

/** `loxtep delivery suggest|suggestions|accept|dismiss` — suggested consumption methods. */
export async function executeDeliverySuggestions(
  client: LoxtepClient,
  args: string[],
  io: CliIo = defaultIo
): Promise<number> {
  const json = hasFlag(args, '--json');
  const [action, dataProductId] = args;
  const api = client.build.data_products.consumption_suggestions;
  try {
    if (action === 'suggest' && dataProductId) {
      emit(io, json, await api.request(dataProductId));
      return 0;
    }
    if (action === 'suggestions' && dataProductId) {
      emit(io, json, await api.get(dataProductId));
      return 0;
    }
    if ((action === 'accept' || action === 'dismiss') && dataProductId) {
      const runId = argValue(args, '--run-id');
      const method = argValue(args, '--method');
      if (!runId || !method) return fail(io, json, 'usage', DELIVERY_SUGGESTIONS_USAGE);
      if (!(SUGGESTABLE_METHODS as readonly string[]).includes(method)) {
        return fail(
          io,
          json,
          'invalid_method',
          `--method must be one of ${SUGGESTABLE_METHODS.join(', ')}`
        );
      }
      emit(
        io,
        json,
        await api.decide(dataProductId, {
          run_id: runId,
          suggestion_key: method as (typeof SUGGESTABLE_METHODS)[number],
          action,
        })
      );
      return 0;
    }
    return fail(io, json, 'usage', DELIVERY_SUGGESTIONS_USAGE);
  } catch (err) {
    const fields = errorFields(err);
    return fail(io, json, fields.code || 'request_failed', fields.message);
  }
}

export async function runDeliverySuggestions(
  args: string[],
  options: CreateCliClientOptions = {}
): Promise<void> {
  await runWithClient(options, client => executeDeliverySuggestions(client, args));
}

async function runWithClient(
  options: CreateCliClientOptions,
  exec: (client: LoxtepClient) => Promise<number>
): Promise<void> {
  const { client } = await requireCliClient(options);
  const code = await exec(client);
  if (code !== 0) process.exitCode = code;
}

export async function runDataPlaneIceberg(
  args: string[],
  options: CreateCliClientOptions = {}
): Promise<void> {
  await runWithClient(options, client => executeIceberg(client, args, defaultIo));
}

export async function runDataPlaneExport(
  args: string[],
  options: CreateCliClientOptions = {}
): Promise<void> {
  await runWithClient(options, client => executeExport(client, args));
}

export async function runPrimaryEntity(
  productId: string,
  options: CreateCliClientOptions & { json?: boolean } = {}
): Promise<void> {
  await runWithClient(options, client => executePrimaryEntity(client, productId, defaultIo, Boolean(options.json)));
}

export async function runDefineGlossary(
  args: string[],
  options: CreateCliClientOptions = {}
): Promise<void> {
  await runWithClient(options, client => executeGlossary(client, args));
}

export async function runDataContractsUpdate(
  args: string[],
  options: CreateCliClientOptions = {}
): Promise<void> {
  await runWithClient(options, client => executeContractUpdate(client, args));
}

export async function runQualityRules(
  args: string[],
  options: CreateCliClientOptions = {}
): Promise<void> {
  await runWithClient(options, client => executeQualityRules(client, args));
}
