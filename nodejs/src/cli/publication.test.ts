import { AuthorizationError } from '../errors/auth.js';
import { ConflictError, NotFoundError } from '../errors/resource.js';
import { ValidationError } from '../errors/validation.js';
import {
  bundleShapeContractFiles,
  contentHashesFromPlan,
  decisionExitCode,
  httpPublicationExitCode,
  prefixWorkflowShapeFiles,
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
