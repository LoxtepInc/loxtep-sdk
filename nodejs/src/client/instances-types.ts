/**
 * Instances API types.
 * Backend: organizations microservice /organizations/instances.
 */

export interface Instance {
  instance_id: string;
  organization_id: string;
  name: string;
  api_url: string;
  region: string;
  stack_id: string;
  status: string;
  connection_details: Record<string, unknown>;
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

/** Stream bus resource names resolved from an instance (PascalCase). */
export interface InstanceStreamConfig {
  Region: string;
  LeoEvent: string;
  LeoStream: string;
  LeoCron: string;
  LeoS3: string;
  LeoKinesisStream: string;
  LeoFirehoseStream: string;
  LeoSettings: string;
}

export interface InstancesListResponse {
  success: true;
  data: {
    items: Instance[];
    pagination: {
      page: number;
      page_size: number;
      total: number;
      total_pages: number;
      has_next: boolean;
      has_prev: boolean;
    };
  };
}

export interface InstanceDetailResponse {
  success: true;
  /** Production returns the instance directly; mocks may wrap `{ instance, organization_id?, deployment_events? }`. */
  data:
    | Instance
    | {
        instance: Instance;
        organization_id?: string;
        deployment_events?: unknown[];
      };
}

// ---------------------------------------------------------------------------
// Self-hosted install onboarding types — mirror the platform API responses.
// Backend: GET /organizations/{id}/deployment-urls, GET/PUT /organizations/{id}/infrastructure.
// ---------------------------------------------------------------------------

export type InstanceType = "shared" | "managed" | "self-hosted";

/** Two private subnets + SG for connectors-private-512. */
export interface ConnectorVpc {
  subnet_ids: [string, string];
  security_group_id: string;
}

/** POST /organizations/instances flat body — matches MCP `create_instance` flat input. */
export interface InstanceCreateInput {
  name: string;
  region: string;
  instance_type: InstanceType;
  plan_id?: string;
  payment_method_id?: string;
  connection_details?: {
    observe_api?: {
      cross_account_role_arn?: string;
      rstreams_secret_arn?: string;
      rstreams_auth_arn?: string;
      external_id?: string;
      // No `namespace`: POST /instances refuses connection_details.observe_api.namespace
      // (LoxtepInc/loxtep#2956); the platform assigns it.
    };
    connector_vpc?: ConnectorVpc;
  };
}

/** PUT /organizations/instances/:id — matches MCP `update_instance`. */
export interface InstanceUpdateInput {
  name?: string;
  connection_details?: {
    connector_vpc?: ConnectorVpc | null;
  };
  force_runtimes_redeploy?: boolean;
  /**
   * Open segregation key written to `metadata.environment_key`.
   * Trim+lowercase; empty or null clears (env missing). Not a closed
   * stage/prod/dev enum — franchise/location slugs are allowed.
   * Aliases: staging→stage, production→prod.
   */
  environment_key?: string | null;
  /**
   * Merged into instance metadata. Prefer top-level `environment_key` for that
   * field; `metadata.environment_key` is also accepted and normalized the same way.
   */
  metadata?: Record<string, unknown>;
}

/** POST /organizations/instances response (async queued). */
export interface InstanceCreateResponse {
  success?: boolean;
  data?: {
    instance_id?: string;
    correlation_id?: string;
    message?: string;
    instance?: { instance_id?: string };
  };
}

/** GET /organizations/{id}/deployment-urls response. */
export interface DeploymentUrlsResponse {
  success?: boolean;
  data?: OnboardingPackage | { success?: boolean };
}

export interface OnboardingPackage {
  organizationId?: string;
  externalId?: string;
  region?: string;
  loxtepAccountId?: string;
  deploymentOptions?: {
    oneClickUrl?: string;
    templateDownloadUrl?: string;
    cliCommand?: string;
    terraformCode?: string;
  };
  instructions?: {
    quickStart?: string;
    cli?: string;
    terraform?: string;
    manual?: string;
  };
  nextSteps?: string[];
  // snake_case variants emitted by the API (camelCase via axios interceptor in
  // the frontend; the SDK uses the raw snake_case response).
  organization_id?: string;
  external_id?: string;
  loxtep_account_id?: string;
  deployment_options?: {
    one_click_url?: string;
    template_download_url?: string;
    cli_command?: string;
    terraform_code?: string;
  };
}

/** PUT /organizations/{id}/infrastructure body. */
export interface RegisterInfrastructureInput {
  cross_account_role_arn: string;
  region?: string;
  /** Meter tier role ARN. Requires `bus_lifecycle_role_arn`. */
  meter_role_arn?: string;
  /** Bus lifecycle tier role ARN. Requires `meter_role_arn`. */
  bus_lifecycle_role_arn?: string;
  /** Workflow deploy tier role ARN. Required when `attach_control_plane` is true. */
  workflow_deploy_role_arn?: string;
  /** Explicit consent to record `workflow_deploy_role_arn` (control-plane attach). */
  attach_control_plane?: boolean;
}

/** PUT /organizations/{id}/infrastructure response. */
export interface RegisterInfrastructureResponse {
  success?: boolean;
  data?: {
    organization_id?: string;
    cross_account_role_arn?: string;
    meter_role_arn?: string;
    bus_lifecycle_role_arn?: string;
    workflow_deploy_role_arn?: string;
    control_plane_attached?: boolean;
    external_id?: string;
    region?: string;
    registered_at?: string;
  };
}

/** GET /organizations/{id}/infrastructure response. */
export interface GetInfrastructureResponse {
  success?: boolean;
  data?: {
    organization_id?: string;
    cross_account_role_arn?: string | null;
    external_id?: string | null;
    preferred_region?: string | null;
    infrastructure_registered_at?: string | null;
  };
}
