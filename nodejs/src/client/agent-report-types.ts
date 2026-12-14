/**
 * Product report submitted by an agent.
 * Canonical API: POST /ai/agent-reports (MCP: loxtep_session → submit_agent_report).
 * snake_case per backend conventions.
 */

export const AGENT_REPORT_SURFACES = [
  'mcp',
  'cli',
  'sdk',
  'studio',
  'api',
  'runtime',
  'docs',
  'other',
] as const;

export type AgentReportSurface = (typeof AGENT_REPORT_SURFACES)[number];

export const AGENT_REPORT_CLIENT_SURFACES = ['mcp', 'cli', 'sdk', 'api'] as const;

export type AgentReportClientSurface = (typeof AGENT_REPORT_CLIENT_SURFACES)[number];

export const AGENT_REPORT_ENVIRONMENTS = ['dev', 'prod', 'self_hosted', 'unknown'] as const;

export type AgentReportEnvironment = (typeof AGENT_REPORT_ENVIRONMENTS)[number];

export interface AgentReportInstallation {
  environment?: AgentReportEnvironment;
  sdk_version?: string;
  cli_version?: string;
  node_version?: string;
  mcp_server_url?: string;
  instance_id?: string;
  project_id?: string;
}

export interface AgentReportEvidence {
  request_ids?: string[];
  happened_at?: string;
  log_excerpt?: string;
}

/** Body for POST /ai/agent-reports. The server assigns submission_id. */
export interface SubmitAgentReportInput {
  title: string;
  summary: string;
  what_happened: string;
  expected?: string;
  steps?: string[];
  surface: AgentReportSurface;
  command_or_operation: string;
  error_text?: string;
  installation?: AgentReportInstallation;
  evidence?: AgentReportEvidence;
  /** CLI sets `cli`. The SDK method sets `sdk` when this is omitted. */
  client_surface?: AgentReportClientSurface;
  agent_name?: string;
  skill_name?: string;
}

export interface AgentReportAccepted {
  submission_id: string;
  status: 'submitted';
  message: string;
}
