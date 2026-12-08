/**
 * Instances API. list, get, get_stream_config, plus the self-hosted install
 * onboarding operations: create, get_deployment_urls, register_infrastructure,
 * get_infrastructure.
 * Backend: organizations microservice /organizations/instances +
 *   /organizations/{id}/deployment-urls + /organizations/{id}/infrastructure.
 */

import type { LoxtepHttpClient } from "../http/client.js";
import { parseInstanceDetailResponse } from "./instance-detail-response.js";
import { buildInstanceUpdateBody } from "./instance-update-body.js";
import { parseInstancesListResponse } from "./instances-list-response.js";
import type {
  Instance,
  InstanceStreamConfig,
  InstancesListResponse,
  InstanceCreateInput,
  InstanceCreateResponse,
  InstanceUpdateInput,
  DeploymentUrlsResponse,
  OnboardingPackage,
  RegisterInfrastructureInput,
  RegisterInfrastructureResponse,
  GetInfrastructureResponse,
} from "./instances-types.js";
import {
  fetchInstanceStreamConfig,
  type InstanceStreamConfigSource,
} from "../lib/instance-stream-config.js";

const INSTANCES_BASE = "/organizations/instances";

export type { InstanceStreamConfig } from "./instances-types.js";

/**
 * Normalizes a `/organizations/{id}/deployment-urls` or
 * `/organizations/{id}/infrastructure` response into the inner `data`
 * object (handles both wrapped-success `{ success, data }` and bare shapes).
 */
function unwrap<T>(res: unknown): T {
  const r = res as { success?: boolean; data?: T } | T;
  if (r && typeof r === "object" && "data" in (r as Record<string, unknown>)) {
    return (r as { data: T }).data ?? (r as T);
  }
  return r as T;
}

/**
 * Create the instances API surface.
 */
export function createInstancesApi(
  http: LoxtepHttpClient,
  organization_id?: string,
): {
  list: () => Promise<{
    items: Instance[];
    pagination: InstancesListResponse["data"]["pagination"];
  }>;
  get: (instance_id: string) => Promise<Instance>;
  get_stream_config: (
    instance_id: string,
    options?: { instance?: Instance },
  ) => Promise<{
    config: InstanceStreamConfig;
    source: InstanceStreamConfigSource;
  }>;
  create: (input: InstanceCreateInput) => Promise<{
    instance_id: string | undefined;
    correlation_id: string | undefined;
    message: string;
  }>;
  update: (
    instance_id: string,
    input: InstanceUpdateInput,
  ) => Promise<Instance>;
  redeploy_runtimes: (instance_id: string) => Promise<Instance>;
  get_deployment_urls: (orgId?: string) => Promise<OnboardingPackage>;
  get_infrastructure: (orgId?: string) => Promise<{
    cross_account_role_arn: string | null;
    external_id: string | null;
    preferred_region: string | null;
    infrastructure_registered_at: string | null;
  }>;
  register_infrastructure: (
    body: RegisterInfrastructureInput,
    orgId?: string,
  ) => Promise<{
    organization_id: string | undefined;
    cross_account_role_arn: string;
    external_id: string;
    region: string;
    registered_at: string;
  }>;
} {
  // Resolve the path org id once: explicit arg overrides the client config.
  const resolveOrgId = (arg?: string): string => {
    const id = arg ?? organization_id;
    if (!id) {
      throw new Error(
        "Self-hosted onboarding operations need an organization_id. Pass --org-id, set LOXTEP_ORGANIZATION_ID, or run `loxtep whoami` and copy from the output.",
      );
    }
    return id;
  };

  return {
    async list() {
      const res = await http.get<unknown>(INSTANCES_BASE);
      return parseInstancesListResponse(res);
    },

    async get(instance_id: string): Promise<Instance> {
      const res = await http.get<unknown>(
        `${INSTANCES_BASE}/${encodeURIComponent(instance_id)}`,
      );
      return parseInstanceDetailResponse(res);
    },

    /**
     * Resolve stream bus configuration for an instance.
     * Resolve stream bus configuration for an instance via
     * GET /organizations/instances/{id}/stream-config.
     */
    async get_stream_config(
      instance_id: string,
      options?: { instance?: Instance },
    ): Promise<{
      config: InstanceStreamConfig;
      source: InstanceStreamConfigSource;
    }> {
      return fetchInstanceStreamConfig(http, instance_id, options);
    },

    /**
     * Create a new Loxtep instance (POST /organizations/instances).
     * `input` matches the MCP `create_instance` flat shape; the platform maps
     * it internally to { instance_config, payment_method_id }.
     * Returns the instance_id + correlation_id immediately; provisioning runs
     * asynchronously (poll `list()` or `get()` for `status: active`).
     */
    async create(input: InstanceCreateInput) {
      const { payment_method_id, ...instance_config } = input;
      const body = {
        instance_config,
        ...(payment_method_id ? { payment_method_id } : {}),
      };
      const res = await http.post<InstanceCreateResponse>(INSTANCES_BASE, body);
      const result =
        res?.data ?? (res as unknown as InstanceCreateResponse["data"]);
      return {
        instance_id: result?.instance_id ?? result?.instance?.instance_id,
        correlation_id: result?.correlation_id,
        message:
          result?.message ??
          "Instance creation queued. Provisioning runs asynchronously.",
      };
    },

    /**
     * PUT /organizations/instances/{id}. Set connection_details.connector_vpc
     * (two subnet IDs + security group), force_runtimes_redeploy to reapply
     * connectors-private-512, and/or environment_key (open slug →
     * metadata.environment_key; empty/null clears).
     */
    async update(
      instance_id: string,
      input: InstanceUpdateInput,
    ): Promise<Instance> {
      const res = await http.put<unknown>(
        `${INSTANCES_BASE}/${encodeURIComponent(instance_id)}`,
        buildInstanceUpdateBody(input),
      );
      return parseInstanceDetailResponse(res);
    },

    /** Reapply the per-instance runtimes stack without changing VPC. */
    async redeploy_runtimes(instance_id: string): Promise<Instance> {
      const res = await http.put<unknown>(
        `${INSTANCES_BASE}/${encodeURIComponent(instance_id)}`,
        { force_runtimes_redeploy: true },
      );
      return parseInstanceDetailResponse(res);
    },

    /**
     * Step 1 of the self-hosted install flow:
     * GET /organizations/{id}/deployment-urls → returns the one-click
     * CloudFormation URL, CLI command, Terraform code, template download URL,
     * the external ID, and the Loxtep AWS account ID. The platform also
     * materializes `external_id` into Secrets Manager — required by
     * `SelfHostedInstanceProvisioner.getExternalId()` at deploy time.
     */
    async get_deployment_urls(orgIdArg?: string) {
      const orgId = resolveOrgId(orgIdArg);
      const res = await http.get<DeploymentUrlsResponse>(
        `/organizations/organizations/${encodeURIComponent(orgId)}/deployment-urls`,
      );
      // Handle both snake_case (raw platform response) and camelCase (frontend
      // axios interceptors) variants.
      const data = unwrap<OnboardingPackage>(res);
      return data;
    },

    /**
     * Optional check for the self-hosted install flow:
     * GET /organizations/{id}/infrastructure → returns the registered
     * cross-account role ARN + external ID, or null fields when the org has
     * not registered infrastructure yet.
     */
    async get_infrastructure(orgIdArg?: string) {
      const orgId = resolveOrgId(orgIdArg);
      const res = await http.get<GetInfrastructureResponse>(
        `/organizations/organizations/${encodeURIComponent(orgId)}/infrastructure`,
      );
      const data = unwrap<{
        cross_account_role_arn?: string | null;
        external_id?: string | null;
        preferred_region?: string | null;
        infrastructure_registered_at?: string | null;
      }>(res);
      return {
        cross_account_role_arn: data?.cross_account_role_arn ?? null,
        external_id: data?.external_id ?? null,
        preferred_region: data?.preferred_region ?? null,
        infrastructure_registered_at:
          data?.infrastructure_registered_at ?? null,
      };
    },

    /**
     * Step 3 of the self-hosted install flow:
     * PUT /organizations/{id}/infrastructure → registers the cross-account
     * IAM role ARN at the organization level so the self-hosted provisioner
     * can find it via `SelfHostedInstanceProvisioner.getCustomerRoleArn()`.
     * Required before `create({ instance_type: 'self-hosted', ... })`.
     */
    async register_infrastructure(
      body: RegisterInfrastructureInput,
      orgIdArg?: string,
    ) {
      const orgId = resolveOrgId(orgIdArg);
      const hasTier =
        body.meter_role_arn !== undefined ||
        body.bus_lifecycle_role_arn !== undefined ||
        body.workflow_deploy_role_arn !== undefined;
      if (hasTier && (!body.meter_role_arn || !body.bus_lifecycle_role_arn)) {
        throw new Error(
          "register_infrastructure: meter_role_arn and bus_lifecycle_role_arn must be sent together",
        );
      }
      if (body.attach_control_plane && !body.workflow_deploy_role_arn) {
        throw new Error(
          "register_infrastructure: attach_control_plane requires workflow_deploy_role_arn",
        );
      }
      const res = await http.put<RegisterInfrastructureResponse>(
        `/organizations/organizations/${encodeURIComponent(orgId)}/infrastructure`,
        body,
      );
      const data = unwrap<{
        organization_id?: string;
        cross_account_role_arn?: string;
        meter_role_arn?: string;
        bus_lifecycle_role_arn?: string;
        workflow_deploy_role_arn?: string;
        control_plane_attached?: boolean;
        external_id?: string;
        region?: string;
        registered_at?: string;
      }>(res);
      return {
        organization_id: data?.organization_id,
        cross_account_role_arn:
          data?.cross_account_role_arn ?? body.cross_account_role_arn,
        meter_role_arn: data?.meter_role_arn,
        bus_lifecycle_role_arn: data?.bus_lifecycle_role_arn,
        workflow_deploy_role_arn: data?.workflow_deploy_role_arn,
        control_plane_attached: data?.control_plane_attached,
        external_id: data?.external_id ?? "",
        region: data?.region ?? body.region ?? "",
        registered_at: data?.registered_at ?? new Date().toISOString(),
      };
    },
  };
}
