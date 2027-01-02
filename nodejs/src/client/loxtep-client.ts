import { TableQuery } from './table-query.js';
import type { DeployTokenExchangeResponse } from '../auth/deploy-token.js';
import { createApiTokenSession } from '../auth/api-token-session.js';
import type { AwsCredentialIdentity } from '@smithy/types';

/**
 * Smithy marks credential fields readonly. An open writer keeps the object it
 * was given and reads the keys when it signs, so a refresh writes the new STS
 * values into that same object.
 */
type MutableAwsCredentials = {
  accessKeyId: string;
  secretAccessKey: string;
  sessionToken?: string;
  expiration?: Date;
  accountId?: string;
};

function asMutableAwsCredentials(credentials: AwsCredentialIdentity): MutableAwsCredentials {
  return credentials as MutableAwsCredentials;
}
import { ValidationError } from '../errors/validation.js';
import type { AwsCredentialsScope, LoxtepClientOptions } from './types.js';
import { LoxtepHttpClient, type RateLimitInfo } from '../http/client.js';
import { extendClientBaseUrl } from '../config/api-path.js';
import { createDataProductsApi } from './data-products.js';
import type { DataProductWriterOptions, DataProductReaderOptions } from './data-products.js';
import { createQueuesApi } from './queues.js';
import { createTriggersApi } from './triggers.js';
import { createQualityApi } from './quality.js';
import { createQualityRulesApi } from './quality-rules.js';
import { createApprovalsApi } from './approvals.js';
import { createCdlcApi } from './cdlc.js';
import { createEntitiesApi } from './entities.js';
import { createGovernanceApi } from './governance.js';
import { createMiningApi } from './mining.js';
import { createDeploymentsApi } from './deployments.js';

import { createCatalogApi } from './catalog.js';
import { createSchemasApi } from './schemas.js';
import { createShapesApi } from './shapes.js';
import { createDiscoveryApi } from './discovery.js';
import { createWorkflowsApi } from './workflows.js';
import { createProjectsApi } from './projects.js';
import { createTemplatesApi } from './templates.js';
import { createObserveApi } from './observe.js';
import { createThesaurusApi } from './thesaurus.js';
import { createOntologyApi } from './ontology.js';
import { createPacksApi } from './packs.js';
import { createSemanticLayerApi } from './semantic-layer.js';
import { createProposalsApi } from './proposals.js';
import { createBundlesApi } from './bundles.js';
import { createPackagesApi } from './packages.js';
import { createProcessIntelligenceApi } from './process-intelligence.js';
import { createTargetsApi } from './targets.js';
import { createConnectorsApi } from './connectors.js';
import { createInstancesApi } from './instances.js';
import { createCustomBotsApi } from './custom-bots.js';
import { createProceduresApi } from './procedures.js';
import { createAgentWorkspaceApi } from './agent-workspace.js';
import { createDomainsApi } from './domains.js';
import { createStandardsApi } from './standards.js';
import { createPromisesApi } from './promises.js';
import { createImprovementsApi } from './improvements.js';
import { createActivityApi } from './activity.js';
import { createSessionApi } from './session.js';
import { createMcpDiscoveryApi } from './mcp-discovery.js';
import { createTeamDirectoryApi } from './team-directory.js';
import { createConnectFacade } from './connect.js';
import { createWorkspaceFacade } from './workspace.js';
import { createBuildFacade } from './build.js';
import { createDefineFacade } from './define.js';
import { createProductDefinitionApi } from './product-definition.js';
import { createMeaningFacade } from './meaning.js';
import { createReviewFacade } from './review.js';
import { createQueryFacade, type SqlOptions } from './query.js';
import { createObserveFacade } from './observe-facade.js';
import { createContextFacade } from './context.js';
import { createTeamFacade } from './team.js';
import { resolveStreamsConfiguration } from '../rstreams/configuration.js';
import { createRStreamsSdk } from '../rstreams/leo-runtime.js';
import type { ConfigurationResources, RStreamsSdk } from '../rstreams/leo-runtime.js';
import { DataProductResolver } from './data-product-resolver.js';
import { requireAutoConfig, resolveAutoConfig, type ExplicitConfigFields } from '../config/workspace-config.js';
import type { FlowWriter } from './flow-types.js';
import type { StreamEvent } from './data-products-types.js';

/** Metrics surface: log and get_reporter (optional Loxtep metrics integration). */
export interface MetricsSurface {
  log: (metric: {
    id: string;
    value: number;
    tags?: Record<string, string>;
  }) => void | Promise<void>;
  get_reporter: () => unknown | null;
}

/**
 * Options for `LoxtepClient.fromWorkspace()`.
 * Explicit fields take precedence over workspace-resolved values (R13.3).
 */
export interface FromWorkspaceOptions {
  /** Override the working directory for resolving `.loxtep/project.json`. Defaults to `process.cwd()`. */
  cwd?: string;
  /** Explicit api_url override (takes precedence over workspace files, but env takes precedence over this). */
  api_url?: string;
  /** Explicit project_id override. */
  project_id?: string;
  /** Explicit instance_id override. */
  instance_id?: string;
  /** Explicit auth token override. */
  token?: string;
  /** Optional organization_id. */
  organization_id?: string;
  /** Optional fetch implementation (for tests or custom HTTP). */
  fetch_fn?: typeof fetch;
  /** Optional AWS region. */
  region?: string;
  /** Optional custom debug logger. Defaults to `console.debug`. */
  debug?: (message: string) => void;
}

/**
 * Main SDK client. Ten namespaces mirror hosted MCP tool facades:
 * session, connect, workspace, build, define, meaning, review, query, observe, context.
 * `governance` and `entities` are extra HTTP namespaces (policies, access
 * requests, projection inference). Standards stay on `define.standards`.
 * Top-level `get_writer` / `get_reader` resolve data products for stream I/O.
 */
export class LoxtepClient {
  readonly api_url: string;
  readonly auth: LoxtepClientOptions['auth'];
  readonly organization_id?: string;
  readonly project_id?: string;
  instance_id?: string;

  private readonly _http: LoxtepHttpClient;
  private readonly _resolver: DataProductResolver;
  private readonly _dataProductsApi: ReturnType<typeof createDataProductsApi>;
  private readonly _workflowsApi: ReturnType<typeof createWorkflowsApi>;
  private _rsdk?: RStreamsSdk;
  /** Constructor `streams` config — materialize leo-sdk only on first stream I/O. */
  private _pendingStreamResources?: ConfigurationResources;
  private _rsdkResolutionAttempted = false;
  /** Login STS (BusWriter) — must be passed into leo-sdk or writes use the wrong account. */
  private _awsCredentials?: MutableAwsCredentials;
  private readonly _awsCredentialsScope: AwsCredentialsScope;

  /** Session & org context (MCP: loxtep_session). */
  readonly session: ReturnType<typeof createSessionApi>;

  /** Connectors + templates (MCP: loxtep_connect). */
  readonly connect: ReturnType<typeof createConnectFacade>;

  /** Projects, instances, versions (MCP: loxtep_workspace). */
  readonly workspace: ReturnType<typeof createWorkspaceFacade>;

  /** Workflows, triggers, data products, targets, deploy (MCP: loxtep_build). */
  readonly build: ReturnType<typeof createBuildFacade>;

  /** Schemas (DP), shapes (domain), quality, standards, contracts, domains (MCP: loxtep_define). */
  readonly define: ReturnType<typeof createDefineFacade>;

  /** Thesaurus + ontology + packs + semantic + proposals + bundles + packages (MCP: loxtep_meaning). */
  readonly meaning: ReturnType<typeof createMeaningFacade>;

  /** Approvals + improvements + CDLC + mining (MCP: loxtep_review). */
  readonly review: ReturnType<typeof createReviewFacade>;

  /** Build a read-only query with bound equality filters. */
  table(name: string, options: Omit<SqlOptions, 'parameters'> = {}): TableQuery {
    return new TableQuery(this.query, name, options);
  }

  /** Catalog, discovery, analytics query (MCP: loxtep_query). */
  readonly query: ReturnType<typeof createQueryFacade>;

  /** Observe status + queue I/O (MCP: loxtep_observe). */
  readonly observe: ReturnType<typeof createObserveFacade>;

  /** Process intelligence, procedures, activity (MCP: loxtep_context). */
  readonly context: ReturnType<typeof createContextFacade>;

  /**
   * Team / org membership helpers (directory invite discovery — loxtep#4807).
   * Gate is always human_pick; inviteFromDirectory never auto-invites all.
   */
  readonly team: ReturnType<typeof createTeamFacade>;

  /** Metrics: log, get_reporter (stub until metrics wiring is added). */
  readonly metrics: MetricsSurface;

  /** Policies and access requests. Standards stay on `define.standards`. */
  readonly governance: ReturnType<typeof createGovernanceApi>;

  /** Entity definition projection inference. */
  readonly entities: ReturnType<typeof createEntitiesApi>;

  constructor(options: LoxtepClientOptions) {
    const useLegacy = options.url_resolution === 'legacy';
    if (useLegacy) {
      this.api_url = extendClientBaseUrl(options.api_url, options.api_path_prefix);
    } else {
      const raw = options.api_url?.trim() ?? '';
      if (!raw) {
        this.api_url = '';
      } else {
        try {
          this.api_url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`).origin;
        } catch {
          this.api_url = raw.replace(/\/$/, '');
        }
      }
    }
    this.auth = options.auth;
    this.organization_id = options.organization_id;
    this.project_id = options.project_id;
    this.instance_id = options.instance_id;
    this._awsCredentialsScope = options.aws_credentials_scope ?? 'all';

    const auth = options.auth;
    const apiTokenSession =
      !options.get_token && auth.type === 'api_token'
        ? createApiTokenSession({
            apiUrl: this.api_url,
            apiToken: auth.token,
            instanceId: options.instance_id,
            fetchFn: options.fetch_fn,
            onCredentials: credentials => {
              this.set_aws_credentials(credentials);
            },
          })
        : null;
    const getToken =
      options.get_token ??
      apiTokenSession?.get_token ??
      (auth.type === 'jwt' ? async () => auth.token : async () => null);
    this._http = new LoxtepHttpClient({
      base_url: this.api_url.replace(/\/$/, ''),
      use_platform_path_resolution: !useLegacy,
      get_token: getToken,
      region: options.region,
      fetch_fn: options.fetch_fn,
      credentials: options.credentials,
      refresh_auth: options.refresh_auth ?? apiTokenSession?.refresh_auth,
      default_headers: {
        ...(options.client_surface
          ? { 'x-loxtep-client': options.client_surface }
          : {}),
        ...(options.instance_id
          ? { 'x-loxtep-instance-id': options.instance_id }
          : {}),
      },
    });
    this._resolver = new DataProductResolver(this._http, options.instance_id);
    const busPartial = options.streams ?? options.rstreams;
    const prebuiltSdk = options.streams_sdk ?? options.rstreams_sdk;
    // Do not call createRStreamsSdk here: leo-sdk's module load triggers DEP0187
    // (fs.existsSync({})) and is unnecessary for REST-only CLI/SDK use. Keep the
    // resolved bus config and materialize on first resolve_stream_sdk() call.
    this._rsdk = prebuiltSdk;
    this._awsCredentials =
      options.credentials && this._awsCredentialsScope === 'all'
        ? asMutableAwsCredentials(options.credentials)
        : undefined;
    this._pendingStreamResources = prebuiltSdk
      ? undefined
      : resolveStreamsConfiguration(busPartial);

    const queuesApi = createQueuesApi(this._http, {
      rsdk: this._rsdk,
      get_rsdk: () => this.resolve_stream_sdk(),
    });
    const triggersApi = createTriggersApi(this._http, {
      project_id: options.project_id,
      instance_id: options.instance_id,
    });
    this._workflowsApi = createWorkflowsApi(this._http, {
      rsdk: this._rsdk,
      get_rsdk: () => this.resolve_stream_sdk(),
      project_id: options.project_id,
    });
    const projectsApi = createProjectsApi(this._http);
    const templatesApi = createTemplatesApi(this._http);
    const observeApi = createObserveApi(this._http);
    const deploymentsApi = createDeploymentsApi(this._http, {
      project_id: options.project_id,
    });
    this._dataProductsApi = createDataProductsApi(this._http, {
      get_queue_metadata: name => queuesApi.get_queue_metadata(name),
      get_reader_checkpoint: (name, bot_id) => queuesApi.get_reader_checkpoint(name, bot_id),
      rsdk: this._rsdk,
      get_rsdk: () => this.resolve_stream_sdk(),
      resolver: this._resolver,
    });
    const qualityApi = createQualityApi(this._http);
    const qualityRulesApi = createQualityRulesApi(this._http);
    const approvalsApi = createApprovalsApi(this._http, {
      organization_id: options.organization_id,
    });
    const cdlcApi = createCdlcApi(this._http, {
      organization_id: options.organization_id,
    });
    const miningApi = createMiningApi(this._http, {
      organization_id: options.organization_id,
    });
    const catalogApi = createCatalogApi(this._http);
    const discoveryApi = createDiscoveryApi(this._http);
    const schemasApi = createSchemasApi(this._http);
    const shapesApi = createShapesApi(this._http, {
      project_id: options.deploy_read_project_id,
    });
    const thesaurusApi = createThesaurusApi(this._http, options.organization_id);
    const ontologyApi = createOntologyApi(this._http, {
      organization_id: options.organization_id,
    });
    const packsApi = createPacksApi(this._http, {
      organization_id: options.organization_id,
    });
    const semanticApi = createSemanticLayerApi(this._http);
    const proposalsApi = createProposalsApi(this._http);
    const bundlesApi = createBundlesApi(this._http);
    const packagesApi = createPackagesApi(this._http);
    const processIntelligenceApi = createProcessIntelligenceApi(this._http);
    const targetsApi = createTargetsApi(this._http);
    const connectorsApi = createConnectorsApi(this._http);
    const instancesApi = createInstancesApi(this._http, options.organization_id);
    const customBotsApi = createCustomBotsApi(this._http);
    const proceduresApi = createProceduresApi(this._http, {
      organization_id: options.organization_id,
    });
    const agentWorkspaceApi = createAgentWorkspaceApi(this._http, {
      organization_id: options.organization_id,
    });
    const improvementsApi = createImprovementsApi(this._http);
    const activityApi = createActivityApi(this._http);
    const domainsApi = createDomainsApi(this._http);
    const standardsApi = createStandardsApi(this._http);
    const dataContractsApi = createPromisesApi(this._http, {
      project_id: options.deploy_read_project_id,
    });

    this.session = createSessionApi(this._http);
    const mcpDiscoveryApi = createMcpDiscoveryApi({
      connectors: connectorsApi,
      issues: agentWorkspaceApi.issues,
      organization_id: options.organization_id,
      resolve_human_user_id: async () => {
        try {
          const user = await this.session.get_current_user();
          return user.user_id;
        } catch {
          return undefined;
        }
      },
    });
    this.connect = createConnectFacade({
      connectors: connectorsApi,
      templates: templatesApi,
      discovery: mcpDiscoveryApi,
    });
    this.workspace = createWorkspaceFacade({
      projects: projectsApi,
      instances: instancesApi,
      deployments: deploymentsApi,
      custom_bots: customBotsApi,
    });
    this.build = createBuildFacade({
      workflows: this._workflowsApi,
      triggers: triggersApi,
      data_products: this._dataProductsApi,
      targets: targetsApi,
    });
    this.define = createDefineFacade({
      schemas: schemasApi,
      shapes: shapesApi,
      quality: qualityApi,
      quality_rules: qualityRulesApi,
      standards: standardsApi,
      data_contracts: dataContractsApi,
      domains: domainsApi,
      product_definition: createProductDefinitionApi(this._http),
    });
    this.meaning = createMeaningFacade({
      thesaurus: thesaurusApi,
      ontology: ontologyApi,
      packs: packsApi,
      semantic: semanticApi,
      proposals: proposalsApi,
      bundles: bundlesApi,
      packages: packagesApi,
    });
    this.review = createReviewFacade({
      approvals: approvalsApi,
      improvements: improvementsApi,
      cdlc: cdlcApi,
      mining: miningApi,
    });
    this.query = createQueryFacade({
      http: this._http,
      catalog: catalogApi,
      discovery: discoveryApi,
      data_products: this._dataProductsApi,
    });
    this.observe = createObserveFacade({
      observe: observeApi,
      queues: queuesApi,
      deployments: deploymentsApi,
    });
    this.context = createContextFacade({
      http: this._http,
      process_intelligence: processIntelligenceApi,
      procedures: proceduresApi,
      activity: activityApi,
      issues: agentWorkspaceApi.issues,
      goals: agentWorkspaceApi.goals,
      workstreams: agentWorkspaceApi.workstreams,
    });
    const teamDirectoryApi = createTeamDirectoryApi({
      http: this._http,
      organization_id: options.organization_id,
    });
    this.team = createTeamFacade({
      directory: teamDirectoryApi,
    });
    this.metrics = this.createMetricsSurface(options.metrics);
    this.governance = createGovernanceApi(this._http, {
      organization_id: options.organization_id,
    });
    this.entities = createEntitiesApi(this._http);
  }

  /** Select the instance sent as x-loxtep-instance-id on later requests. */
  setInstanceId(instanceId: string | undefined): void {
    this.instance_id = instanceId;
    this._http.setDefaultHeader('x-loxtep-instance-id', instanceId ?? null);
  }

  /** Resolve a data product writer by name or id (delegates to data-products stream logic). */
  async get_writer(
    name_or_id: string,
    options?: DataProductWriterOptions
  ): Promise<FlowWriter> {
    return this._dataProductsApi.get_writer(name_or_id, options);
  }

  /** Resolve a data product reader by name or id (delegates to data-products stream logic). */
  async get_reader(
    name_or_id: string,
    options?: DataProductReaderOptions
  ): Promise<AsyncIterable<StreamEvent>> {
    return this._dataProductsApi.get_reader(name_or_id, options);
  }

  /**
   * Update SigV4 and bus credentials (CLI refresh, or an API-token re-exchange).
   * An open writer holds the same credentials object the AWS clients sign with,
   * so a later session copies new keys into that object instead of replacing it.
   */
  set_aws_credentials(credentials: AwsCredentialIdentity | null): void {
    if (!credentials) {
      this._http.setAwsCredentials(null);
      this._awsCredentials = undefined;
      this._dropStreamSdk();
      return;
    }
    if (this._awsCredentialsScope === 'control_plane') {
      this._http.setAwsCredentials(credentials);
      this._dropStreamSdk();
      return;
    }
    const current = this._awsCredentials;
    if (current) {
      current.accessKeyId = credentials.accessKeyId;
      current.secretAccessKey = credentials.secretAccessKey;
      if (credentials.sessionToken) current.sessionToken = credentials.sessionToken;
      else delete current.sessionToken;
      if (credentials.expiration) current.expiration = credentials.expiration;
      else delete current.expiration;
      this._http.setAwsCredentials(current);
      return;
    }
    const stored = asMutableAwsCredentials(credentials);
    this._awsCredentials = stored;
    this._http.setAwsCredentials(stored);
    // The runtime was built on the default chain before STS arrived.
    if (this._rsdk) this._dropStreamSdk();
  }

  private _dropStreamSdk(): void {
    if (!this._pendingStreamResources && this._rsdk) {
      const cfg = this._rsdk.configuration?.resources;
      if (cfg) {
        this._pendingStreamResources = cfg as ConfigurationResources;
      }
    }
    this._rsdk = undefined;
    this._rsdkResolutionAttempted = false;
  }

  private _createStreamSdk(resources: ConfigurationResources): RStreamsSdk {
    return createRStreamsSdk(resources, {
      credentials: this._awsCredentials,
    });
  }

  /**
   * Construct a `LoxtepClient` from workspace context files (R13.1, R13.4).
   *
   * Resolution precedence: env vars > explicit options > `.loxtep/project.json` + `~/.loxtep/credentials.json`.
   *
   * Checks for required workspace files only when called. If a required file is
   * missing, throws a `ValidationError` naming the missing file (R13.4).
   *
   * Emits a debug log naming which configuration files were resolved (R13.2).
   *
   * @param options - Optional overrides and configuration.
   * @returns A configured `LoxtepClient` instance.
   * @throws {ValidationError} when a required workspace file is absent.
   */
  static fromWorkspace(options: FromWorkspaceOptions = {}): LoxtepClient {
    const debugLog = options.debug ?? console.debug;
    const explicit: ExplicitConfigFields = {
      api_url: options.api_url,
      project_id: options.project_id,
      instance_id: options.instance_id,
      token: options.token,
    };

    const resolved = requireAutoConfig(resolveAutoConfig(explicit, options.cwd));

    if (resolved.resolvedFiles.length > 0) {
      debugLog(
        `[loxtep] Auto-config resolved from: ${resolved.resolvedFiles.join(', ')}`
      );
    } else {
      debugLog('[loxtep] Auto-config: no workspace configuration files found');
    }

    return new LoxtepClient({
      api_url: resolved.api_url!,
      auth: { type: 'jwt', token: resolved.token! },
      project_id: resolved.project_id,
      instance_id: resolved.instance_id,
      organization_id: options.organization_id ?? resolved.organization_id,
      region: options.region ?? resolved.region,
      streams: resolved.streams,
      fetch_fn: options.fetch_fn,
      credentials: resolved.aws_credentials,
    });
  }

  /**
   * Build a fully SigV4-signed client from a deploy-token exchange response.
   *
   * `exchangeDeployToken()` returns an `access_token` plus STS `aws_credentials`. The
   * data plane is IAM-gated, so a JWT-only client gets 403s. This helper wires both.
   *
   * @throws {ValidationError} when the exchange carries no `aws_credentials`.
   */
  static fromDeployTokenExchange(
    exchange: DeployTokenExchangeResponse,
    options: {
      api_url: string;
      project_id: string;
      organization_id?: string;
      instance_id?: string;
      region?: string;
      fetch_fn?: typeof fetch;
    }
  ): LoxtepClient {
    const creds = exchange.aws_credentials;
    if (!creds) {
      throw new ValidationError(
        'Deploy-token exchange response has no aws_credentials; cannot SigV4-sign data-plane calls.'
      );
    }
    const expiration = new Date(creds.expiration);
    return new LoxtepClient({
      api_url: options.api_url,
      auth: { type: 'jwt', token: exchange.access_token },
      project_id: options.project_id,
      deploy_read_project_id: options.project_id,
      organization_id: options.organization_id,
      instance_id: options.instance_id,
      region: options.region,
      fetch_fn: options.fetch_fn,
      credentials: {
        accessKeyId: creds.access_key_id,
        secretAccessKey: creds.secret_access_key,
        sessionToken: creds.session_token,
        ...(Number.isNaN(expiration.getTime()) ? {} : { expiration }),
      },
    });
  }

  /**
   * Lazily resolve the stream bus SDK. Resolution priority:
   * 1. Already-constructed runtime (`streams_sdk` or prior resolve) → return it
   * 2. Constructor `streams` / `rstreams` config → createRStreamsSdk on first use
   * 3. If a data product resolution has cached stream config → use that
   * 4. Fall back to GET /instances/{id}/stream-config using the client's instance_id
   * 5. observe.stream_config() remains available as a last-resort fallback
   *
   * Caches the result (or the failure) so subsequent calls are instant.
   * REST-only callers never pay leo-sdk's module-load DEP0187 side effect.
   */
  async resolve_stream_sdk(): Promise<RStreamsSdk | undefined> {
    if (this._rsdk) return this._rsdk;
    if (this._pendingStreamResources) {
      this._rsdk = this._createStreamSdk(this._pendingStreamResources);
      this._pendingStreamResources = undefined;
      return this._rsdk;
    }
    if (this._rsdkResolutionAttempted) return undefined;
    this._rsdkResolutionAttempted = true;

    const cachedConfig = this._resolver.getCachedStreamConfig();
    if (cachedConfig) {
      const resolved = resolveStreamsConfiguration(cachedConfig);
      if (resolved) {
        this._rsdk = this._createStreamSdk(resolved);
        return this._rsdk;
      }
    }

    if (this.instance_id) {
      try {
        const streamConfigRes = await this._http.get<{ success: true; data: Record<string, string> }>(
          `/organizations/instances/${encodeURIComponent(this.instance_id)}/stream-config`
        );
        if (streamConfigRes?.data && typeof streamConfigRes.data === 'object') {
          const resolved = resolveStreamsConfiguration(
            streamConfigRes.data as Partial<Parameters<typeof resolveStreamsConfiguration>[0] & object>
          );
          if (resolved) {
            this._rsdk = this._createStreamSdk(resolved);
            return this._rsdk;
          }
        }
      } catch {
        // Instance stream-config endpoint may not be available; fall through to observe
      }
    }

    try {
      const remoteConfig = await this.observe.stream_config();
      if (remoteConfig && typeof remoteConfig === 'object') {
        const resolved = resolveStreamsConfiguration(
          remoteConfig as Partial<Parameters<typeof resolveStreamsConfiguration>[0] & object>
        );
        if (resolved) {
          this._rsdk = this._createStreamSdk(resolved);
          return this._rsdk;
        }
      }
    } catch {
      // observe.stream_config() may not be available (permissions, no instance, etc.)
    }
    return undefined;
  }

  /** Rate limit info from last response headers or from GET /rate-limits if available. */
  async get_rate_limits(): Promise<RateLimitInfo | null> {
    try {
      const res = await this._http.get<{
        limit?: number;
        remaining?: number;
        reset_at?: string;
        retry_after_seconds?: number;
      }>('/rate-limits');
      if (res && typeof res === 'object' && ('limit' in res || 'remaining' in res)) {
        const r = res as Record<string, unknown>;
        return {
          limit: typeof r.limit === 'number' ? r.limit : 0,
          remaining: typeof r.remaining === 'number' ? r.remaining : 0,
          reset_at: typeof r.reset_at === 'string' ? r.reset_at : new Date().toISOString(),
          retry_after_seconds:
            typeof r.retry_after_seconds === 'number' ? r.retry_after_seconds : undefined,
        };
      }
    } catch {
      // No dedicated /rate-limits endpoint; use last headers
    }
    return this._http.getLastRateLimit();
  }

  private createMetricsSurface(metricsOpts?: LoxtepClientOptions['metrics']): MetricsSurface {
    if (!metricsOpts?.enabled) {
      return {
        log: () => {
          /* no-op when metrics disabled */
        },
        get_reporter: () => null,
      };
    }
    return {
      log: (_metric: { id: string; value: number; tags?: Record<string, string> }) => {
        /* stub */
      },
      get_reporter: () => null,
    };
  }
}
