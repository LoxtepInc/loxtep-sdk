/**
 * CLI: loxtep observe status
 */

import { requireCliClient } from '../create-cli-client.js';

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
