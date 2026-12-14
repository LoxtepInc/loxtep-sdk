/**
 * get_graph returns nodes keyed by entity_id and edges with from/to/type.
 * An array of nodes, or an edge that only has source_node_id and
 * target_node_id, is not assignable to these types.
 */
import type { WorkflowGraph, WorkflowGraphEdge, WorkflowGraphNode } from './workflows-types.js';

const returnedEntityId = '11111111-1111-4111-8111-111111111111';
const returnedUpstreamId = '22222222-2222-4222-8222-222222222222';

const returnedNode = {
  entity_id: returnedEntityId,
  entity_type: 'transformations',
  upstream_entity_id: returnedUpstreamId,
  deployment_status: 'deployed',
  container_id: 'c-filter',
  data: { name: 'filter' },
} satisfies WorkflowGraphNode;

const returnedEdge = {
  from: returnedUpstreamId,
  to: returnedEntityId,
  type: 'upstream',
} satisfies WorkflowGraphEdge;

const returnedNodes = {
  [returnedEntityId]: returnedNode,
} satisfies WorkflowGraph['nodes'];

const returnedGraph = {
  workflow_id: '33333333-3333-4333-8333-333333333333',
  organization_id: '44444444-4444-4444-8444-444444444444',
  project_id: '55555555-5555-4555-8555-555555555555',
  version: 1,
  built_at: '2026-12-14T00:00:00.000Z',
  applied_template_digest: null,
  workflow: { name: 'filter' },
  nodes: returnedNodes,
  edges: [returnedEdge],
  connectors: {},
  deployment: {
    deployment_id: null,
    deployed_at: null,
    version_id: null,
    microservice_id: null,
    runtime_mapping: { containers: [], all_bot_ids: [], all_queue_ids: [] },
  },
  metadata: {
    node_count: 1,
    entity_type_counts: { transformations: 1 },
    requires_redeployment: false,
  },
} satisfies WorkflowGraph;

type PropertyIsNotRequired<T, K extends string> = K extends keyof T
  ? undefined extends T[K]
    ? true
    : never
  : true;

type NodesAreKeyedObject = WorkflowGraph['nodes'] extends readonly unknown[] ? never : true;

type AssertNotAssignable<A, B> = [A] extends [B] ? never : true;

const nodeIdIsNotRequired: PropertyIsNotRequired<WorkflowGraphNode, 'node_id'> = true;
const sourceNodeIdIsNotRequired: PropertyIsNotRequired<WorkflowGraphEdge, 'source_node_id'> = true;
const targetNodeIdIsNotRequired: PropertyIsNotRequired<WorkflowGraphEdge, 'target_node_id'> = true;
const nodesAreKeyedObject: NodesAreKeyedObject = true;

const oldNodeArrayRejected: AssertNotAssignable<WorkflowGraphNode[], WorkflowGraph['nodes']> = true;
const oldEdgeRejected: AssertNotAssignable<
  { source_node_id: string; target_node_id: string },
  WorkflowGraphEdge
> = true;

function readReturnedIdentifiers(graph: WorkflowGraph): { entityId: string; from: string } {
  const entityId = graph.nodes[returnedEntityId].entity_id;
  const from = graph.edges[0].from;
  return { entityId, from };
}

describe('workflow graph declarations match get_graph', () => {
  it('accepts a keyed node and a from/to edge', () => {
    expect(Array.isArray(returnedNodes)).toBe(false);
    expect(nodeIdIsNotRequired).toBe(true);
    expect(sourceNodeIdIsNotRequired).toBe(true);
    expect(targetNodeIdIsNotRequired).toBe(true);
    expect(nodesAreKeyedObject).toBe(true);
    expect(oldNodeArrayRejected).toBe(true);
    expect(oldEdgeRejected).toBe(true);
    expect(readReturnedIdentifiers(returnedGraph)).toEqual({
      entityId: returnedEntityId,
      from: returnedUpstreamId,
    });
    expect(returnedGraph.nodes[returnedEntityId].entity_id).toBe(returnedEntityId);
    expect(returnedGraph.edges[0].from).toBe(returnedUpstreamId);
  });
});
