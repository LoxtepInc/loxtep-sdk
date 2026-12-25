import { CLI_HELP } from './help.js';

describe('CLI help', () => {
  it('groups commands under customer-facing section headers', () => {
    expect(CLI_HELP).toContain('Authentication');
    expect(CLI_HELP).toContain('Workspace');
    expect(CLI_HELP).toContain('Build & deploy');
    expect(CLI_HELP).toContain('Governance');
    expect(CLI_HELP).toContain('Review');
    expect(CLI_HELP).toContain('Analytics');
    expect(CLI_HELP).toContain('Observe');
    expect(CLI_HELP).toContain('Activity');
    expect(CLI_HELP).toContain('Configuration');
  });

  it('does not expose internal MCP facade names', () => {
    expect(CLI_HELP).not.toMatch(/loxtep_/);
    expect(CLI_HELP).not.toMatch(/client\.\w+/);
    expect(CLI_HELP).not.toContain('MCP');
    expect(CLI_HELP).not.toContain('facade');
  });

  it('lists core lifecycle commands under workspace and build', () => {
    expect(CLI_HELP).toContain('init [--template <slug>]');
    expect(CLI_HELP).toContain('attach [--instance <id>]');
    expect(CLI_HELP).toContain('status [--json]');
    expect(CLI_HELP).toContain(
      'projects list [--source local|remote|all] | get <id> | get --project-id <id> | link <id|name> [--path <dir>]'
    );
    expect(CLI_HELP).toContain(
      '| pull --instance-id <uuid> [--commit-sha] [--branch] | push'
    );
    expect(CLI_HELP).toContain('link <project_id|name> [--path <dir>]');
    expect(CLI_HELP).toContain('generate');
    expect(CLI_HELP).toContain('test <module> --event <file>');
    expect(CLI_HELP).toContain('deploy');
    expect(CLI_HELP).toContain('workflows list');
    expect(CLI_HELP).toContain('data-products list');
    expect(CLI_HELP).toContain('data-products iceberg rebuild <id>');
    expect(CLI_HELP).toContain('--backfill-from <z/|z/…eid>');
    expect(CLI_HELP).not.toContain('checkpoint|start_of_queue');
    expect(CLI_HELP).not.toContain('start_of_queue');
    expect(CLI_HELP).toContain('data-products export <id>');
    expect(CLI_HELP).toContain('quality-rules list|get <id>');
    expect(CLI_HELP).toContain('define apply-glossary <data_product_id>');
    expect(CLI_HELP).toContain('--receipt');
  });

  it('lists CDLC steward verbs under Review', () => {
    expect(CLI_HELP).toContain('cdlc transition <artifact_ref> --from <state> --to <state>');
    expect(CLI_HELP).toContain('cdlc review-queue');
  });

  it('lists mining candidates list/act verbs under Review', () => {
    expect(CLI_HELP).toContain('candidates list [--type');
    expect(CLI_HELP).toContain('candidates act <id> --action approve|reject');
  });

  it('uses pnpm in examples', () => {
    expect(CLI_HELP).toContain('pnpm exec loxtep login');
    expect(CLI_HELP).toContain('api-tokens create --name <name> --role <name|id>');
    expect(CLI_HELP).toContain('api-tokens list | revoke <api_token_id>');
    expect(CLI_HELP).toContain('deploy-tokens create --name <name>');
    expect(CLI_HELP).toContain('deploy-tokens list | revoke <deploy_token_id>');
  });
});
