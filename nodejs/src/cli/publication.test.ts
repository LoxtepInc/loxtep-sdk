import { AuthorizationError } from '../errors/auth.js';
import { ConflictError, NotFoundError } from '../errors/resource.js';
import { ValidationError } from '../errors/validation.js';
import { parseHttpError } from '../errors/parse-http.js';
import {
  bundleShapeContractFiles,
  contentHashesFromPlan,
  decisionExitCode,
  declarationTargetRefused,
  httpPublicationExitCode,
  prefixWorkflowShapeFiles,
  publicationErrorCode,
} from './publication.js';
import type { PublicationPlan } from '../client/workflows-types.js';

describe('publication plan helpers', () => {
  it('keeps schemas before contracts and drops other bundle files', () => {
    const files = bundleShapeContractFiles({
      'workflow.json': { workflow_id: 'w' },
      'contracts/c.json': { name: 'c' },
      'connections/a.json': { name: 'a' },
      'schemas/b.json': { name: 'b' },
      'schemas/a.json': { name: 'a' },
    });
    expect(Object.keys(files)).toEqual(['schemas/b.json', 'schemas/a.json', 'contracts/c.json']);
  });

  it('prefixes a multi-workflow preview and does not use bare bundle keys', () => {
    const files = prefixWorkflowShapeFiles('wf-1', {
      'schemas/orders.json': { name: 'Orders' },
      'contracts/orders.json': { name: 'Orders contract' },
    });
    expect(Object.keys(files)).toEqual([
      'workflows/wf-1/schemas/orders.json',
      'workflows/wf-1/contracts/orders.json',
    ]);
  });

  it('maps decisions to CI exit codes, with conflict ahead of the others', () => {
    expect(decisionExitCode(['no_op', 'create', 'revise_same_version', 'new_version'])).toBe(0);
    expect(decisionExitCode(['invalid', 'forbidden'])).toBe(4);
    expect(decisionExitCode(['forbidden', 'conflict'])).toBe(2);
    expect(decisionExitCode(['new_version', 'invalid'])).toBe(3);
  });

  it('maps publication HTTP errors, and leaves an ordinary 404 at exit 1', () => {
    expect(
      httpPublicationExitCode(
        new ConflictError('stale', { details: { error_code: 'publication_precondition_failed' } })
      )
    ).toBe(2);
    expect(
      httpPublicationExitCode(
        new ConflictError('conflict', { details: { error_code: 'publication_version_conflict' } })
      )
    ).toBe(2);
    expect(
      httpPublicationExitCode(
        new ValidationError('bad', [], { details: { error_code: 'publication_invalid_raw_json' } })
      )
    ).toBe(3);
    expect(
      httpPublicationExitCode(
        new AuthorizationError('denied', { error_code: 'publication_forbidden' })
      )
    ).toBe(4);
    expect(
      httpPublicationExitCode(
        new NotFoundError('missing', 'resource', '', {
          details: { error_code: 'publication_target_unavailable' },
        })
      )
    ).toBe(4);
    expect(httpPublicationExitCode(new NotFoundError('missing', 'resource', ''))).toBe(1);
    expect(httpPublicationExitCode(new ConflictError('conflict', { details: {} }))).toBe(2);
  });

  it('maps declaration failure envelopes onto the same exit codes', () => {
    const removal = parseHttpError(409, {
      success: false,
      error: {
        message: 'Removing a Shape or contract is not supported. Nothing was written.',
        details: {
          error_code: 'publication_removal_unsupported',
          workflow_writes: 0,
        },
      },
    });
    expect(publicationErrorCode(removal)).toBe('publication_removal_unsupported');
    expect(httpPublicationExitCode(removal)).toBe(2);

    const rename = parseHttpError(409, {
      success: false,
      error: {
        message: 'Renaming a Shape or contract is not supported. Nothing was written.',
        details: { error_code: 'publication_rename_unsupported', workflow_writes: 0 },
      },
    });
    expect(publicationErrorCode(rename)).toBe('publication_rename_unsupported');
    expect(httpPublicationExitCode(rename)).toBe(2);

    const workflow = parseHttpError(400, {
      success: false,
      error: {
        message: 'Only project-root Shape and contract files can be published. Nothing was written.',
        details: { error_code: 'publication_workflow_not_allowed', workflow_writes: 0 },
      },
    });
    expect(httpPublicationExitCode(workflow)).toBe(3);

    const missing = parseHttpError(400, {
      success: false,
      error: {
        message: 'An explicit declaration target is required. Nothing was written.',
        details: { error_code: 'publication_target_required', workflow_writes: 0 },
      },
    });
    expect(httpPublicationExitCode(missing)).toBe(3);

    const forbidden = parseHttpError(403, {
      success: false,
      error: {
        message: 'Publication is forbidden.',
        details: { error_code: 'publication_forbidden', workflow_writes: 0 },
      },
    });
    expect(publicationErrorCode(forbidden)).toBe('publication_forbidden');
    expect(httpPublicationExitCode(forbidden)).toBe(4);
  });

  it('refuses workflow and non-root declaration targets', () => {
    expect(declarationTargetRefused('schemas/orders.json')).toBe(false);
    expect(declarationTargetRefused('contracts/orders.json')).toBe(false);
    expect(declarationTargetRefused('workflows/wf/workflow.json')).toBe(true);
    expect(declarationTargetRefused('workflow.json')).toBe(true);
    expect(declarationTargetRefused('schemas/nested/orders.json')).toBe(true);
    expect(declarationTargetRefused('connections/a.json')).toBe(true);
  });

  it('copies content hashes by target', () => {
    const plan = {
      declarations: [
        { target: 'schemas/orders.json', content_hash: 'h1' },
        { target: 'contracts/orders.json', content_hash: 'h2' },
      ],
    } as PublicationPlan;
    expect(contentHashesFromPlan(plan)).toEqual({
      'schemas/orders.json': 'h1',
      'contracts/orders.json': 'h2',
    });
  });
});
