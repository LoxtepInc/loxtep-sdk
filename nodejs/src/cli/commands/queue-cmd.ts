/**
 * CLI: loxtep queue info <data-product-id> | queue info --queue <queue-name> | queue checkpoint <id> --bot <bot-id>
 */

import { requireCliClient } from '../create-cli-client.js';

export interface QueueCmdOptions {
  configFilePath?: string;
  credentialsPath?: string;
  customerMcpPath?: string;
}

/**
 * Returns an error object when the queue info is a placeholder rather than real queue data
 * (no queue bound to the data product, or the queue is not visible on the instance).
 */
function emptyQueueInfoError(
  meta: { queue_name?: string; visibility?: string; instance_id?: string },
  target: string
): { code: string; message: string } | undefined {
  if (!meta.queue_name) {
    return {
      code: 'no_queue',
      message: `Data product ${target} has no deployment_bindings.queue_name; deploy the workflow first.`,
    };
  }
  if (meta.visibility === 'not_visible' || meta.visibility === 'empty_on_selected_instance') {
    return {
      code: meta.visibility,
      message: `Queue ${meta.queue_name} is not visible on the selected instance${meta.instance_id ? ` ${meta.instance_id}` : ''}.`,
    };
  }
  return undefined;
}

export async function runQueueInfo(
  dataProductIdOrQueueName: string,
  opts: { queueName?: boolean; instanceId?: string } & QueueCmdOptions
): Promise<void> {
  const { client } = await requireCliClient(opts);
  if (opts.instanceId) client.setInstanceId(opts.instanceId);
  if (!client.instance_id) {
    console.error(
      JSON.stringify({
        code: 'instance_required',
        message: 'Queue reads need --instance or an attached project instance_id. An empty list is not proof there is no data.',
      })
    );
    process.exitCode = 1;
    return;
  }
  if (opts.queueName) {
    const meta = await client.observe.get_queue_metadata(dataProductIdOrQueueName);
    const err = emptyQueueInfoError(meta, dataProductIdOrQueueName);
    if (err) {
      console.error(JSON.stringify(err));
      process.exitCode = 1;
      return;
    }
    console.log(JSON.stringify(meta, null, 2));
  } else {
    const meta = await client.build.data_products.get_queue_info(dataProductIdOrQueueName);
    const err = emptyQueueInfoError(meta, dataProductIdOrQueueName);
    if (err) {
      console.error(JSON.stringify(err));
      process.exitCode = 1;
      return;
    }
    console.log(JSON.stringify(meta, null, 2));
  }
}

export async function runQueueCheckpoint(
  dataProductId: string,
  botId: string,
  options: QueueCmdOptions & { instanceId?: string } = {}
): Promise<void> {
  const { client } = await requireCliClient(options);
  if (options.instanceId) client.setInstanceId(options.instanceId);
  if (!client.instance_id) {
    console.error(
      JSON.stringify({
        code: 'instance_required',
        message: 'Queue reads need --instance or an attached project instance_id.',
      })
    );
    process.exitCode = 1;
    return;
  }
  const checkpoint = await client.build.data_products.get_reader_checkpoint(dataProductId, botId);
  console.log(JSON.stringify(checkpoint, null, 2));
}
