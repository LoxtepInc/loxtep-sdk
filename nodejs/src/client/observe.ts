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

/**
 * Create the observe API surface: status.
 */
export function createObserveApi(http: LoxtepHttpClient): {
  status: (range?: string) => Promise<ObserveStatusResponse['data']>;
  /** Proxied bus resource names for `LoxtepClient({ streams })` (requires instances:read + observe proxy). */
  stream_config: () => Promise<ObserveStreamConfigResponse['data']>;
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
  };
}
