import { isTriggerType, type GraphNode, type WorkflowGraph } from "@flowforge/contracts";

/** Блоки в порядке обхода от запуска; недостижимые — в конце, в исходном порядке. */
export function orderedNodes(graph: WorkflowGraph): GraphNode[] {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const trigger = graph.nodes.find((n) => isTriggerType(n.type));
  const result: GraphNode[] = [];
  const seen = new Set<string>();
  const queue = trigger ? [trigger.id] : [];

  while (queue.length > 0) {
    const id = queue.shift() as string;
    const node = byId.get(id);
    if (!node || seen.has(id)) continue;
    seen.add(id);
    result.push(node);
    for (const edge of graph.edges) if (edge.from === id) queue.push(edge.to);
  }
  for (const node of graph.nodes) if (!seen.has(node.id)) result.push(node);
  return result;
}

/** Пример входа для формы запуска: из настроек Manual или пустой объект. */
export function sampleInput(graph: WorkflowGraph): Record<string, unknown> {
  const trigger = graph.nodes.find((n) => n.type === "manual");
  const sample = trigger?.config.sample;
  return sample && typeof sample === "object" && !Array.isArray(sample) ? (sample as Record<string, unknown>) : {};
}
