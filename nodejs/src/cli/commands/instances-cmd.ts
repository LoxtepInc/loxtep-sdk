/**
 * CLI: loxtep instances list | get <id> | stream-config [<id>] | create | update | redeploy-runtimes | deployment-urls | register | registration
 *
 * Wraps the `client.workspace.instances` SDK namespace. Lifecycle: `list` and `get` are
 * read-only; `stream-config` prints bus resource names via JWT GET stream-config;
 * `deployment-urls` + `register` + `registration` drive the
 * self-hosted install flow alongside `create`.
 *
 *   loxtep instances list
 *   loxtep instances get <id>
 *   loxtep instances stream-config [<id>]
 *   loxtep instances create \
 *     --name <n> --region <region> --type <shared|managed|self-hosted> \
 *     [--plan-id <starter|pro|enterprise>] \
 *     [--payment-method-id <uuid>] \
 *     [--cross-account-role-arn <arn>] \
 *     [--rstreams-secret-arn <arn>] [--rstreams-auth-arn <arn>] \
 *     [--external-id <ext>]
 *
 * Self-hosted install:
 *   loxtep instances deployment-urls                       # step 1: get one-click URL / CLI / Terraform snippets + external ID
 *   loxtep instances register --cross-account-role-arn <arn> [--region <region>] \
 *     [--meter-role-arn <arn> --bus-lifecycle-role-arn <arn>] \
 *     [--workflow-deploy-role-arn <arn> --attach-control-plane]
 *                                                          # step 2: register the user's role ARN at the org level
 *   loxtep instances registration                          # optional check: read registered ARN + external ID
 */

import { parseInstancesListResponse } from "../../client/instances-list-response.js";
import { toInstanceListSummaries } from "../../client/instance-list-summary.js";
import { printCliListOutput } from "../cli-list-output.js";
import { createCliHttpClient, requireCliClient } from "../create-cli-client.js";
import type {
  ConnectorVpc,
  InstanceCreateInput,
  InstanceType,
  InstanceUpdateInput,
  RegisterInfrastructureInput,
} from "../../client/instances-types.js";

export interface InstancesCmdOptions {
  configFilePath?: string;
  credentialsPath?: string;
  customerMcpPath?: string;
  /** Print raw GET /organizations/instances JSON to stderr (also enabled with LOXTEP_DEBUG=1). */
  debug?: boolean;
  /** For tests: inject fetch to mock API. */
  fetch_fn?: typeof fetch;
}

export async function runInstancesList(
  options: InstancesCmdOptions = {},
): Promise<void> {
  try {
    const cli = await createCliHttpClient({
      configFilePath: options.configFilePath,
      credentialsPath: options.credentialsPath,
      customerMcpPath: options.customerMcpPath,
      fetch_fn: options.fetch_fn,
    });
    if (!cli) {
      console.error(
        "Missing api_url or access token. Run: pnpm exec loxtep login",
      );
      process.exitCode = 1;
      return;
    }

    const raw = await cli.http.get<unknown>("/organizations/instances");

    const { items } = parseInstancesListResponse(raw);
    printCliListOutput(toInstanceListSummaries(items), raw, {
      ...options,
      label: "instances list",
    });

    if (items.length === 0) {
      console.error(
        "No instances returned. Every org should have at least a default shared instance. Run `LOXTEP_DEBUG=1 loxtep instances list --debug` to inspect the API host and raw response, or `loxtep login` again if the API host is wrong.",
      );
      process.exitCode = 1;
    }
  } catch (err) {
    console.error((err as Error).message);
    process.exitCode = 1;
  }
}

export async function runInstancesGet(
  instanceId: string,
  options: InstancesCmdOptions = {},
): Promise<void> {
  const { client } = await requireCliClient(options);
  try {
    const instance = await client.workspace.instances.get(instanceId);
    console.log(JSON.stringify(instance, null, 2));
  } catch (err) {
    console.error((err as Error).message);
    process.exitCode = 1;
  }
}

const STREAM_CONFIG_USAGE =
  "Usage: loxtep instances stream-config [<instance_id>]\nPass an instance id, or run `loxtep attach` / set LOXTEP_INSTANCE_ID.";

export function resolveStreamConfigInstanceId(
  explicitId: string | undefined,
  attachedInstanceId: string | undefined,
): string {
  const id = explicitId?.trim() || attachedInstanceId?.trim();
  if (!id) {
    throw new Error(STREAM_CONFIG_USAGE);
  }
  return id;
}

export async function runInstancesStreamConfig(
  explicitInstanceId: string | undefined,
  options: InstancesCmdOptions = {},
): Promise<void> {
  const { client } = await requireCliClient(options);
  try {
    const instanceId = resolveStreamConfigInstanceId(
      explicitInstanceId,
      client.instance_id,
    );
    const result =
      await client.workspace.instances.get_stream_config(instanceId);
    console.log(
      JSON.stringify(
        {
          instance_id: instanceId,
          source: result.source,
          config: result.config,
        },
        null,
        2,
      ),
    );
  } catch (err) {
    console.error((err as Error).message);
    process.exitCode = 1;
  }
}

export async function runInstancesCreate(
  input: InstanceCreateInput,
  options: InstancesCmdOptions = {},
): Promise<void> {
  const { client } = await requireCliClient(options);
  try {
    const result = await client.workspace.instances.create(input);
    console.log(JSON.stringify(result, null, 2));
  } catch (err) {
    console.error((err as Error).message);
    process.exitCode = 1;
  }
}

export async function runInstancesUpdate(
  instanceId: string,
  input: InstanceUpdateInput,
  options: InstancesCmdOptions = {},
): Promise<void> {
  const { client } = await requireCliClient(options);
  try {
    const result = await client.workspace.instances.update(instanceId, input);
    console.log(JSON.stringify(result, null, 2));
  } catch (err) {
    console.error((err as Error).message);
    process.exitCode = 1;
  }
}

export async function runInstancesRedeployRuntimes(
  instanceId: string,
  options: InstancesCmdOptions = {},
): Promise<void> {
  const { client } = await requireCliClient(options);
  try {
    const result =
      await client.workspace.instances.redeploy_runtimes(instanceId);
    console.log(JSON.stringify(result, null, 2));
  } catch (err) {
    console.error((err as Error).message);
    process.exitCode = 1;
  }
}

export async function runInstancesDeploymentUrls(
  options: InstancesCmdOptions = {},
): Promise<void> {
  const { client } = await requireCliClient(options);
  try {
    // `client.workspace.instances.get_deployment_urls` resolves the org id from the
    // SDK client config (LOXTEP_ORGANIZATION_ID or ~/.loxtep/credentials.json
    // / workspace config). Throws when the org id is unset.
    const result = await client.workspace.instances.get_deployment_urls();
    console.log(JSON.stringify(result, null, 2));
  } catch (err) {
    console.error((err as Error).message);
    process.exitCode = 1;
  }
}

export async function runInstancesRegistration(
  options: InstancesCmdOptions = {},
): Promise<void> {
  const { client } = await requireCliClient(options);
  try {
    const result = await client.workspace.instances.get_infrastructure();
    console.log(JSON.stringify(result, null, 2));
  } catch (err) {
    console.error((err as Error).message);
    process.exitCode = 1;
  }
}

export type RegisterInfrastructureTiers = Pick<
  RegisterInfrastructureInput,
  | "meter_role_arn"
  | "bus_lifecycle_role_arn"
  | "workflow_deploy_role_arn"
  | "attach_control_plane"
>;

/** Parses `--meter-role-arn`, `--bus-lifecycle-role-arn`, `--workflow-deploy-role-arn`, `--attach-control-plane`. */
export function parseRegisterTierArgs(args: string[]): RegisterInfrastructureTiers {
  const getFlag = (name: string): string | undefined => {
    const idx = args.indexOf(name);
    if (idx < 0) return undefined;
    const v = args[idx + 1];
    if (!v || v.startsWith("--")) throw new Error(`${name} requires a value`);
    return v;
  };
  const meter = getFlag("--meter-role-arn");
  const bus = getFlag("--bus-lifecycle-role-arn");
  const workflow = getFlag("--workflow-deploy-role-arn");
  const attach = args.includes("--attach-control-plane");
  if ((meter || bus) && !(meter && bus)) {
    throw new Error(
      "--meter-role-arn and --bus-lifecycle-role-arn must be given together",
    );
  }
  if (workflow && !meter) {
    throw new Error(
      "--workflow-deploy-role-arn requires --meter-role-arn and --bus-lifecycle-role-arn",
    );
  }
  if (attach && !workflow) {
    throw new Error("--attach-control-plane requires --workflow-deploy-role-arn");
  }
  return {
    ...(meter ? { meter_role_arn: meter } : {}),
    ...(bus ? { bus_lifecycle_role_arn: bus } : {}),
    ...(workflow ? { workflow_deploy_role_arn: workflow } : {}),
    ...(attach ? { attach_control_plane: true } : {}),
  };
}

export async function runInstancesRegister(
  crossAccountRoleArn: string,
  region: string | undefined,
  options: InstancesCmdOptions = {},
  tiers: RegisterInfrastructureTiers = {},
): Promise<void> {
  const { client } = await requireCliClient(options);
  try {
    const result = await client.workspace.instances.register_infrastructure({
      cross_account_role_arn: crossAccountRoleArn,
      ...(region ? { region } : {}),
      ...tiers,
    });
    console.log(JSON.stringify(result, null, 2));
  } catch (err) {
    console.error((err as Error).message);
    process.exitCode = 1;
  }
}

function parseConnectorVpcFlags(args: string[]): ConnectorVpc | undefined {
  const getFlag = (name: string): string | undefined => {
    const idx = args.indexOf(name);
    return idx >= 0 ? args[idx + 1] : undefined;
  };
  const subnetId1 = getFlag("--subnet-id");
  const subnetId2 = getFlag("--subnet-id-2");
  const securityGroupId = getFlag("--security-group-id");
  const filled = [subnetId1, subnetId2, securityGroupId].filter(
    (v) => v && v.trim(),
  );
  if (filled.length === 0) return undefined;
  if (filled.length < 3) {
    throw new Error(
      "Private connector networking needs --subnet-id, --subnet-id-2, and --security-group-id",
    );
  }
  return {
    subnet_ids: [subnetId1!.trim(), subnetId2!.trim()] as [string, string],
    security_group_id: securityGroupId!.trim(),
  };
}

// Helper exported for index.ts arg parsing — converts the flat CLI flags into
// the SDK's InstanceCreateInput shape. Throws on invalid combinations.
export function parseCreateInstanceArgs(args: string[]): InstanceCreateInput {
  const getFlag = (name: string): string | undefined => {
    const idx = args.indexOf(name);
    return idx >= 0 ? args[idx + 1] : undefined;
  };

  const name = getFlag("--name");
  const region = getFlag("--region");
  const type = getFlag("--type") as InstanceType | undefined;
  const planId = getFlag("--plan-id");
  const paymentMethodId = getFlag("--payment-method-id");
  const roleArn = getFlag("--cross-account-role-arn");
  const secretArn = getFlag("--rstreams-secret-arn");
  const authArn = getFlag("--rstreams-auth-arn");
  const externalId = getFlag("--external-id");

  if (!name || !region || !type) {
    throw new Error(
      "Usage: loxtep instances create --name <n> --region <region> --type <shared|managed|self-hosted> [--plan-id <id>] [--payment-method-id <uuid>] [--cross-account-role-arn <arn> --rstreams-secret-arn <arn> --rstreams-auth-arn <arn>] [--external-id <ext>]",
    );
  }
  if (!["shared", "managed", "self-hosted"].includes(type)) {
    throw new Error(
      `--type must be one of shared | managed | self-hosted (got "${type}")`,
    );
  }
  if (type === "managed" && !planId) {
    throw new Error(
      "--plan-id is required for managed instances (starter | pro | enterprise)",
    );
  }
  if ((type === "managed" || type === "self-hosted") && !paymentMethodId) {
    throw new Error(
      "--payment-method-id is required for managed and self-hosted instances",
    );
  }
  if (type === "self-hosted") {
    if (!roleArn || !secretArn || !authArn) {
      throw new Error(
        "self-hosted requires --cross-account-role-arn, --rstreams-secret-arn, and --rstreams-auth-arn",
      );
    }
  }

  const connectorVpc = parseConnectorVpcFlags(args);
  const observeApi =
    roleArn || secretArn || authArn
      ? {
          ...(roleArn ? { cross_account_role_arn: roleArn } : {}),
          ...(secretArn ? { rstreams_secret_arn: secretArn } : {}),
          ...(authArn ? { rstreams_auth_arn: authArn } : {}),
          ...(externalId ? { external_id: externalId } : {}),
        }
      : undefined;

  return {
    name,
    region,
    instance_type: type,
    ...(planId ? { plan_id: planId } : {}),
    ...(paymentMethodId ? { payment_method_id: paymentMethodId } : {}),
    ...(observeApi || connectorVpc
      ? {
          connection_details: {
            ...(observeApi ? { observe_api: observeApi } : {}),
            ...(connectorVpc ? { connector_vpc: connectorVpc } : {}),
          },
        }
      : {}),
  };
}

export function parseUpdateInstanceArgs(args: string[]): {
  instanceId: string;
  input: InstanceUpdateInput;
} {
  const instanceId = args[0] && !args[0].startsWith("-") ? args[0] : undefined;
  if (!instanceId) {
    throw new Error(
      "Usage: loxtep instances update <instance_id> [--name <n>] [--environment-key <slug>] [--subnet-id <id> --subnet-id-2 <id> --security-group-id <id>] [--clear-connector-vpc] [--redeploy-runtimes]\n" +
        "--environment-key is an open slug (not stage/prod/dev enum); empty value clears (env missing).",
    );
  }
  const rest = args.slice(1);
  const getFlag = (name: string): string | undefined => {
    const idx = rest.indexOf(name);
    return idx >= 0 ? rest[idx + 1] : undefined;
  };
  const name = getFlag("--name");
  const clearVpc = rest.includes("--clear-connector-vpc");
  const forceRedeploy = rest.includes("--redeploy-runtimes");
  const connectorVpc = parseConnectorVpcFlags(rest);
  if (clearVpc && connectorVpc) {
    throw new Error(
      "Use either --clear-connector-vpc or subnet/SG flags, not both",
    );
  }

  // --environment-key present: next token is the slug, or empty/missing/next-flag clears.
  const envIdx = rest.indexOf("--environment-key");
  let environmentKey: string | null | undefined;
  if (envIdx >= 0) {
    const next = rest[envIdx + 1];
    if (next === undefined || next.startsWith("--") || next.trim() === "") {
      environmentKey = null;
    } else {
      environmentKey = next;
    }
  }

  const input: InstanceUpdateInput = {
    ...(name ? { name } : {}),
    ...(connectorVpc
      ? { connection_details: { connector_vpc: connectorVpc } }
      : clearVpc
        ? { connection_details: { connector_vpc: null } }
        : {}),
    ...(forceRedeploy ? { force_runtimes_redeploy: true } : {}),
    ...(environmentKey !== undefined ? { environment_key: environmentKey } : {}),
  };
  if (
    input.name === undefined &&
    input.connection_details === undefined &&
    input.force_runtimes_redeploy !== true &&
    input.environment_key === undefined
  ) {
    throw new Error(
      "Provide --name, --environment-key, subnet/SG flags, --clear-connector-vpc, and/or --redeploy-runtimes",
    );
  }
  return { instanceId, input };
}
