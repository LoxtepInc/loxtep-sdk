import { createWorkflowsApi } from './workflows.js';
import type { LoxtepHttpClient } from '../http/client.js';

describe('get_graph instance scope', () => {
  it.each(['stage', 'production', undefined])('queries the attached instance %s', async instance => {
    const get = jest.fn().mockResolvedValue({ data: {} });
    const getDefaultHeader = jest.fn().mockReturnValue(instance);
    const workflows = createWorkflowsApi({ get, getDefaultHeader } as unknown as LoxtepHttpClient);

    await workflows.get_graph('workflow', 'project');

    expect(getDefaultHeader).toHaveBeenCalledWith('x-loxtep-instance-id');
    const scope = instance ? `&instance_id=${instance}` : '';
    expect(get).toHaveBeenCalledWith(`/workflows/workflows/workflow/graph?project_id=project${scope}`);
  });
});
