import {
  GRAPH_SCHEMA_VERSION,
  type GraphEdge,
  type GraphIssue,
  type GraphNode,
  type NodeType,
  type WorkflowGraph,
} from "@flowforge/contracts";
import { validateGraph } from "./validate.ts";

/** Глубокая копия JSON-значения: настройки блоков всегда сериализуемы. */
function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/**
 * Свободный ID блока на основе типа: log, log_2, log_3…
 * Соответствует nodeIdSchema: начинается с буквы, до 40 символов.
 */
export function freeNodeId(type: NodeType | string, taken: Iterable<string>): string {
  const used = new Set(taken);
  const base = type.replace(/[^A-Za-z0-9_-]/g, "").replace(/^[^A-Za-z]+/, "") || "node";
  if (!used.has(base)) return base;
  for (let n = 2; ; n += 1) {
    const candidate = `${base.slice(0, 34)}_${n}`;
    if (!used.has(candidate)) return candidate;
  }
}

export function freeEdgeId(from: string, port: string, to: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  const base = `e-${from}-${port}-${to}`.slice(0, 60);
  if (!used.has(base)) return base;
  for (let n = 2; ; n += 1) {
    const candidate = `${base.slice(0, 58)}-${n}`;
    if (!used.has(candidate)) return candidate;
  }
}

export type DuplicateResult = {
  nodes: GraphNode[];
  edges: GraphEdge[];
  /** Старый ID → новый ID. */
  idMap: Map<string, string>;
};

/**
 * Копии выбранных блоков с новыми ID. Связи между выбранными блоками
 * сохраняются, связи с остальной схемой — нет (ТЗ, раздел 4.1).
 */
export function duplicateNodes(
  graph: WorkflowGraph,
  nodeIds: readonly string[],
  offset: { x: number; y: number } = { x: 40, y: 40 },
): DuplicateResult {
  const selected = new Set(nodeIds);
  const takenNodes = new Set(graph.nodes.map((n) => n.id));
  const takenEdges = new Set(graph.edges.map((e) => e.id));
  const idMap = new Map<string, string>();
  const nodes: GraphNode[] = [];

  for (const node of graph.nodes) {
    if (!selected.has(node.id)) continue;
    const id = freeNodeId(node.type, takenNodes);
    takenNodes.add(id);
    idMap.set(node.id, id);
    nodes.push({
      ...cloneJson(node),
      id,
      position: { x: node.position.x + offset.x, y: node.position.y + offset.y },
    });
  }

  const edges: GraphEdge[] = [];
  for (const edge of graph.edges) {
    const from = idMap.get(edge.from);
    const to = idMap.get(edge.to);
    if (!from || !to) continue;
    const id = freeEdgeId(from, edge.port, to, takenEdges);
    takenEdges.add(id);
    edges.push({ id, from, port: edge.port, to });
  }
  return { nodes, edges, idMap };
}

/**
 * Файл экспорта: только структура, позиции, названия и настройки блоков.
 * Неизвестные поля отбрасываются проверкой формата, поэтому служебные данные
 * (ID подключений, адрес webhook, история) в файл не попадают.
 */
export function exportGraph(graph: WorkflowGraph, name: string): WorkflowGraph {
  return {
    schemaVersion: GRAPH_SCHEMA_VERSION,
    name,
    nodes: graph.nodes.map((n) => ({
      id: n.id,
      type: n.type,
      version: n.version,
      ...(n.name ? { name: n.name } : {}),
      position: { x: Math.round(n.position.x), y: Math.round(n.position.y) },
      config: JSON.parse(
        JSON.stringify(n.config, (key, value) =>
          /^(credentialId|authorization|token|secret|password|cookie|api[_-]?key|webhookUrl)$/i.test(key)
            ? undefined
            : value,
        ),
      ) as Record<string, unknown>,
    })),
    edges: graph.edges.map((e) => ({ id: e.id, from: e.from, port: e.port, to: e.to })),
  };
}

export type ImportResult =
  { ok: true; graph: WorkflowGraph; name: string | undefined } | { ok: false; message: string; issues: GraphIssue[] };

/** Разбор файла импорта: JSON, затем проверка формата черновика. */
export function parseImportedGraph(text: string): ImportResult {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, message: "Файл не является корректным JSON.", issues: [] };
  }
  const checked = validateGraph(raw, "draft");
  if (!checked.ok || !checked.graph) {
    return {
      ok: false,
      message: checked.issues[0]?.message ?? "Файл не похож на схему FlowForge.",
      issues: checked.issues,
    };
  }
  return { ok: true, graph: checked.graph, name: checked.graph.name };
}
