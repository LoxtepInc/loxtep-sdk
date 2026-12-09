/**
 * Observe API: status (bots list / observability summary).
 * Backend: app microservice GET /observe/bots, GET /observe/stream-config.
 */

import type { LoxtepHttpClient } from '../http/client.js';
import type { ObserveStatusResponse, ObserveStreamConfigResponse } from './observe-types.js';

const OBSERVE_BOTS = '/observe/bots';
const OBSERVE_STREAM_CONFIG = '/observe/stream-config';

const OBSERVE_RANGES = new Set(['minute_15', 'hour', 'hour_6', 'day', 'week']);

/** GET /observe/bots path. Omitted range is the API default, last 15 minutes. */
export function observeBotsPath(range?: string | null): string {
  if (range == null || range === '') return OBSERVE_BOTS;
  if (!OBSERVE_RANGES.has(range)) {
    throw new Error(
      `Unknown observe range "${range}". Use minute_15, hour, hour_6, day, or week.`
    );
  }
  return `${OBSERVE_BOTS}?range=${encodeURIComponent(range)}`;
}

const OBSERVE_CRON_SAVE = '/observe/cron/save';

/** GET/POST /observe/source-checkpoint/{bot_id} path. */
export function nodeCheckpointPath(botId: string): string {
  if (!botId) throw new Error('bot_id is required');
  return `/observe/source-checkpoint/${encodeURIComponent(botId)}`;
}

/** Node checkpoint view returned by GET /observe/source-checkpoint/{bot_id}. */
export interface NodeCheckpoint {
  kind: 'rstreams' | 'mongodb_cdc' | string;
  position: Record<string, unknown> | unknown;
  revision?: number;
  paused: boolean;
  idle: boolean;
  [key: string]: unknown;
}

/** Compare-and-set body for POST /observe/source-checkpoint/{bot_id}. */
export interface SetNodeCheckpointInput {
  position: Record<string, unknown>;
  expected_checkpoint?: Record<string, string | null>;
  expected_revision?: number;
  confirm: true;
}

/**
 * Create the observe API surface: status, node pause/resume, node checkpoint read/write.
 * Node calls need the instance header (`client.setInstanceId`).
 */
export function createObserveApi(http: LoxtepHttpClient): {
  status: (range?: string) => Promise<ObserveStatusResponse['data']>;
  /** Proxied bus resource names for `LoxtepClient({ streams })` (requires instances:read + observe proxy). */
  stream_config: () => Promise<ObserveStreamConfigResponse['data']>;
  /** Pause one workflow-managed bot. Sends only `{ id, paused: true }` (instances:update). */
  pause_node: (botId: string) => Promise<unknown>;
  /** Resume one workflow-managed bot. Sends only `{ id, paused: false }` (instances:update). */
  resume_node: (botId: string) => Promise<unknown>;
  /** Read the node checkpoint with `paused` and `idle` (instances:read). */
  get_node_checkpoint: (botId: string) => Promise<NodeCheckpoint>;
  /** Compare-and-set the node checkpoint; the node must be paused and idle (instances:update). */
  set_node_checkpoint: (botId: string, input: SetNodeCheckpointInput) => Promise<unknown>;
} {
  return {
    async status(range?: string): Promise<ObserveStatusResponse['data']> {
      const res = await http.get<ObserveStatusResponse>(observeBotsPath(range));
      return res.data;
    },

    async stream_config(): Promise<ObserveStreamConfigResponse['data']> {
      const res = await http.get<ObserveStreamConfigResponse>(OBSERVE_STREAM_CONFIG);
      return res.data;
    },

    async pause_node(botId: string): Promise<unknown> {
      const res = await http.post<{ data?: unknown }>(OBSERVE_CRON_SAVE, { id: botId, paused: true });
      return res?.data ?? res;
    },

    async resume_node(botId: string): Promise<unknown> {
      const res = await http.post<{ data?: unknown }>(OBSERVE_CRON_SAVE, { id: botId, paused: false });
      return res?.data ?? res;
    },

    async get_node_checkpoint(botId: string): Promise<NodeCheckpoint> {
      const res = await http.get<{ data: NodeCheckpoint }>(nodeCheckpointPath(botId));
      return res.data;
    },

    async set_node_checkpoint(botId: string, input: SetNodeCheckpointInput): Promise<unknown> {
      const res = await http.post<{ data?: unknown }>(nodeCheckpointPath(botId), input);
      return res?.data ?? res;
    },
  };
}
