import { createWorkflowsApi } from './workflows.js';
import { createProjectsApi } from './projects.js';
import type { LoxtepHttpClient } from '../http/client.js';

describe('Instance-scoped workflow saves', () => {
  const stage = 'a9da8b2d-5ef0-44ba-80c9-9039f5b9a8f0';
  const prod = '28e817e8-5dc8-4f2e-ab8b-82683cd363fd';
  const files = { 'workflow.json': { workflow_id: 'watch' } };

  function setup(attached?: string) {
    const post = jest.fn().mockResolvedValue({ data: { success: true } });
    const http = { post, getDefaultHeader: jest.fn().mockReturnValue(attached) } as unknown as LoxtepHttpClient;
    return { post, workflows: createWorkflowsApi(http), projects: createProjectsApi(http) };
  }

  it('writes to explicit Prod even when the client is attached to Stage', async () => {
    const { post, workflows } = setup(stage);
    await workflows.save_workflow_bundle('project', { files, instance_id: prod });
    expect(post).toHaveBeenCalledWith(
      `/workflows/projects/project/workflow-bundle?instance_id=${prod}`,
      { files, dry_run: false },
    );
  });

  it('uses the attached instance for a dry run without a per-call override', async () => {
    const { post, workflows } = setup(stage);
    await workflows.save_workflow_bundle('project', { files, dry_run: true });
    expect(post).toHaveBeenCalledWith(
      `/workflows/projects/project/workflow-bundle?instance_id=${stage}`,
      { files, dry_run: true },
    );
  });

  it('keeps omitted selection subject to the server workspace resolver', async () => {
    const { post, workflows } = setup();
    await workflows.save_workflow_bundle('project', { files });
    expect(post.mock.calls[0][0]).toBe('/workflows/projects/project/workflow-bundle');
  });

  it('reindexes the explicit instance rather than the attached instance', async () => {
    const { post, projects } = setup(stage);
    await projects.reindex('project', { instance_id: prod });
    expect(post).toHaveBeenCalledWith('/workflows/projects/project/reindex', { instance_id: prod });
  });
});
