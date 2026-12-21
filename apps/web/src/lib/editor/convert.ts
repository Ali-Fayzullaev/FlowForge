import type { Edge, Node } from "@xyflow/react";
import {
  GRAPH_SCHEMA_VERSION,
  type GraphEdge,
  type GraphNode,
  type NodeType,
  type WorkflowGraph,
} from "@flowforge/contracts";

/** Данные блока на холсте — те же поля, что в схеме процесса. */
export type FlowNodeData = {
  type: NodeType;
  version: number;
  name?: string;
  config: Record<string, unknown>;
};

export type FlowNode = Node<FlowNodeData, "flow">;
/** Связь холста: sourceHandle — имя выхода блока (port). */
export type FlowEdge = Edge<Record<string, never>, "smoothstep">;

export function toFlowNode(node: GraphNode, selected = false): FlowNode {
  return {
    id: node.id,
    type: "flow",
    position: { ...node.position },
    selected,
    data: {
      type: node.type,
      version: node.version,
      ...(node.name ? { name: node.name } : {}),
      config: node.config,
    },
  };
}

export function toFlowEdge(edge: GraphEdge, selected = false): FlowEdge {
  return {
    id: edge.id,
    type: "smoothstep",
    source: edge.from,
    sourceHandle: edge.port,
    target: edge.to,
    selected,
  };
}

export function graphToFlow(graph: WorkflowGraph): { nodes: FlowNode[]; edges: FlowEdge[] } {
  return { nodes: graph.nodes.map((n) => toFlowNode(n)), edges: graph.edges.map((e) => toFlowEdge(e)) };
}

export function fromFlowNode(node: FlowNode): GraphNode {
  return {
    id: node.id,
    type: node.data.type,
    version: node.data.version,
    ...(node.data.name ? { name: node.data.name } : {}),
    position: { x: Math.round(node.position.x), y: Math.round(node.position.y) },
    config: node.data.config,
  };
}

export function fromFlowEdge(edge: FlowEdge): GraphEdge {
  return { id: edge.id, from: edge.source, port: edge.sourceHandle ?? "next", to: edge.target };
}

export function flowToGraph(nodes: readonly FlowNode[], edges: readonly FlowEdge[], name?: string): WorkflowGraph {
  return {
    schemaVersion: GRAPH_SCHEMA_VERSION,
    ...(name ? { name } : {}),
    nodes: nodes.map(fromFlowNode),
    edges: edges.map(fromFlowEdge),
  };
}
