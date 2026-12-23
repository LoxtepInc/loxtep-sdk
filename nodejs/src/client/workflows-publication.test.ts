import { createWorkflowsApi } from './workflows.js';
import type { LoxtepHttpClient } from '../http/client.js';

describe('publication client methods', () => {
  const plan = {
    declarations: [],
    skipped_files: [],
    plan_digest: 'digest-1',
  };

  function setup() {
    const post = jest.fn().mockResolvedValue({ data: plan });
    const http = {
      post,
      getDefaultHeader: jest.fn().mockReturnValue(undefined),
    } as unknown as LoxtepHttpClient;
    return { post, workflows: createWorkflowsApi(http) };
  }

  it('posts resolve with only the fields that were set', async () => {
    const { post, workflows } = setup();
    post.mockResolvedValueOnce({
      data: {
        matched: true,
        registry_schema_id: 'reg-1',
        latest_version: '1.0.0',
        latest_schema_version_id: 'ver-1',
        applied_pin: null,
        creation_authorized: false,
      },
    });
    const result = await workflows.resolve_publication_target('project', {
      name: 'Orders',
      domain_id: 'domain-1',
    });
    expect(post).toHaveBeenCalledWith(
      '/workflows/projects/project/publication-resolution',
      { name: 'Orders', domain_id: 'domain-1' }
    );
    expect(result.registry_schema_id).toBe('reg-1');
    expect(result.creation_authorized).toBe(false);
  });

  it('posts a strict publication plan and returns the plan', async () => {
    const { post, workflows } = setup();
    const files = { 'schemas/orders.json': { name: 'Orders' } };
    const result = await workflows.plan_publication('project', {
      files,
      publication_mode: 'strict',
    });
    expect(post).toHaveBeenCalledWith('/workflows/projects/project/publication-plan', {
      files,
      publication_mode: 'strict',
    });
    expect(result.plan_digest).toBe('digest-1');
  });

  it('sends the strict save precondition and omits it when unset', async () => {
    const { post, workflows } = setup();
    const files = { 'workflow.json': { workflow_id: 'watch' } };
    post.mockResolvedValue({
      data: { success: true, workflow_id: 'watch', created_entities: [] },
    });

    await workflows.save_workflow_bundle('project', {
      files,
      publication_mode: 'strict',
      expected_plan_digest: '',
      expected_content_hashes: { 'schemas/orders.json': 'hash-1' },
    });
    expect(post).toHaveBeenCalledWith('/workflows/projects/project/workflow-bundle', {
      files,
      dry_run: false,
      publication_mode: 'strict',
      expected_plan_digest: '',
      expected_content_hashes: { 'schemas/orders.json': 'hash-1' },
    });

    await workflows.save_workflow_bundle('project', { files, dry_run: true });
    expect(post).toHaveBeenLastCalledWith('/workflows/projects/project/workflow-bundle', {
      files,
      dry_run: true,
    });
  });

  it('posts named declarations and omits unset fields', async () => {
    const { post, workflows } = setup();
    const projectFiles = { 'schemas/orders.json': { name: 'Orders' } };
    post.mockResolvedValue({
      data: {
        dry_run: true,
        wrote: false,
        workflow_writes: 0,
        publication_plan: plan,
        affected: [],
      },
    });
    const result = await workflows.publish_declarations('project', {
      targets: ['schemas/orders.json'],
      project_files: projectFiles,
      dry_run: true,
      publication_mode: 'strict',
    });
    expect(post).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith('/workflows/projects/project/declarations', {
      targets: ['schemas/orders.json'],
      project_files: projectFiles,
      dry_run: true,
      publication_mode: 'strict',
    });
    expect(JSON.stringify(post.mock.calls[0][1])).not.toContain('workflow');
    expect(result.wrote).toBe(false);
    expect(result.workflow_writes).toBe(0);

    await workflows.publish_declarations('project', { targets: ['contracts/orders.json'] });
    expect(post).toHaveBeenLastCalledWith('/workflows/projects/project/declarations', {
      targets: ['contracts/orders.json'],
    });
  });

  it('sends a removal on one declarations post and does not follow it with a write', async () => {
    const { post, workflows } = setup();
    post.mockRejectedValueOnce(new Error('publication_removal_unsupported'));
    await expect(
      workflows.publish_declarations('project', {
        targets: ['schemas/orders.json'],
        project_files: { 'schemas/orders.json': { name: 'Orders' } },
        dry_run: false,
        remove_targets: ['schemas/orders.json'],
      })
    ).rejects.toThrow('publication_removal_unsupported');
    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0][0]).toBe('/workflows/projects/project/declarations');
    expect(post.mock.calls[0][1]).toMatchObject({
      remove_targets: ['schemas/orders.json'],
      dry_run: false,
    });
    expect(JSON.stringify(post.mock.calls[0][1])).not.toContain('workflow.json');
  });

  it('sends a rename on one declarations post', async () => {
    const { post, workflows } = setup();
    post.mockRejectedValueOnce(new Error('publication_rename_unsupported'));
    await expect(
      workflows.publish_declarations('project', {
        targets: ['schemas/orders.json'],
        project_files: { 'schemas/orders.json': { name: 'Orders' } },
        renames: [{ from: 'schemas/orders.json', to: 'schemas/purchases.json' }],
      })
    ).rejects.toThrow('publication_rename_unsupported');
    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0][1]).toMatchObject({
      renames: [{ from: 'schemas/orders.json', to: 'schemas/purchases.json' }],
    });
    expect(post.mock.calls[0][1]).not.toHaveProperty('dry_run');
    expect(post.mock.calls[0][1]).not.toHaveProperty('remove_targets');
  });
});
