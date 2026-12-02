import { formatWorkspaceScopePinLines } from './workspace-scope-pin.js';

describe('formatWorkspaceScopePinLines', () => {
  it('prints attached Instance scope and MCP URI', () => {
    const lines = formatWorkspaceScopePinLines({
      project_id: 'proj-1',
      organization_id: 'org-1',
      instance_id: 'inst-1',
      instance_name: 'Stage',
      environment_key: 'stage',
      attached: true,
    });
    expect(lines.join('\n')).toContain('Project id: proj-1');
    expect(lines.join('\n')).toContain('Instance id: inst-1');
    expect(lines.join('\n')).toContain('Instance environment_key: stage');
    expect(lines.join('\n')).toContain(
      'loxtep://workspace_context?project_id=proj-1&instance_id=inst-1'
    );
    expect(lines.join('\n')).toContain('Instance name: Stage');
    expect(lines.join('\n')).toContain(
      "Push, pull and deploy use this Instance's copy of the project. Studio shows the same copy when you select Stage."
    );
    expect(lines.join('\n')).not.toContain('must pin the same Instance');
  });

  it('prints unattached guidance', () => {
    const lines = formatWorkspaceScopePinLines({
      project_id: 'proj-1',
      organization_id: null,
      instance_id: null,
      instance_name: null,
      environment_key: null,
      attached: false,
    });
    expect(lines.join('\n')).toContain('not attached');
    expect(lines.join('\n')).toContain('loxtep attach --instance');
  });
});