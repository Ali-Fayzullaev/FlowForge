import type { Connection, EdgeChangeset, NodeChangeset } from "@xyflow/react";
import { createStore } from "zustand/vanilla";
import {
  isTriggerType,
  type GraphEdge,
  type GraphIssue,
  type GraphNode,
  type NodeType,
  type WorkflowGraph,
} from "@flowforge/contracts";
import { duplicateNodes, freeEdgeId, freeNodeId, validateGraph } from "@flowforge/engine";
import { getNodeDescriptor } from "@flowforge/node-catalog";
import { flowToGraph, toFlowEdge, toFlowNode, type FlowEdge, type FlowNode } from "./convert";

export const HISTORY_LIMIT = 50;
/** Правки одного поля подряд объединяются в один шаг истории. */
const COALESCE_MS = 1500;

type Snapshot = { nodes: GraphNode[]; edges: GraphEdge[] };

export type SaveState = "saved" | "dirty" | "saving" | "error" | "conflict";

export type EditorState = {
  workflowId: string;
  name: string;
  nodes: FlowNode[];
  edges: FlowEdge[];
  past: Snapshot[];
  future: Snapshot[];
  /** Растёт при каждой правке схемы или названия — по нему срабатывает автосохранение. */
  version: number;
  /** Версия, сохранённая на сервере. */
  savedVersion: number;
  revision: number;
  saveState: SaveState;
  saveError: string | null;
  dragging: boolean;
  /** Замечания проверки в режиме публикации; пересчитываются после каждой правки. */
  issues: GraphIssue[];
  lastHistoryKey: string | null;
  lastHistoryAt: number;
};

export type EditorActions = {
  applyNodeChanges(changes: NodeChangeset<FlowNode>): void;
  applyEdgeChanges(changes: EdgeChangeset<FlowEdge>): void;
  beforeDelete(): void;
  canConnect(connection: Connection | FlowEdge): boolean;
  connect(connection: Connection): void;
  addNode(type: NodeType, position: { x: number; y: number }): string | null;
  updateNode(id: string, patch: { name?: string; config?: Record<string, unknown> }, historyKey: string): void;
  rename(name: string): void;
  duplicateSelection(): void;
  deleteSelection(): void;
  selectOnly(nodeId: string | null): void;
  undo(): void;
  redo(): void;
  graph(): WorkflowGraph;
  markSaving(version: number): void;
  markSaved(version: number, revision: number): void;
  markSaveFailed(message: string, conflict: boolean): void;
  /** Замечания с сервера (например, при публикации) показываются до следующей правки. */
  setIssues(issues: GraphIssue[]): void;
  resetFrom(graph: WorkflowGraph, revision: number, name: string): void;
};

export type EditorStore = ReturnType<typeof createEditorStore>;

function check(nodes: readonly FlowNode[], edges: readonly FlowEdge[]): GraphIssue[] {
  return validateGraph(flowToGraph(nodes, edges), "publish").issues;
}

function snapshot(nodes: readonly FlowNode[], edges: readonly FlowEdge[]): Snapshot {
  const graph = flowToGraph(nodes, edges);
  return { nodes: graph.nodes, edges: graph.edges };
}

/** Восстанавливает снимок, сохраняя измеренные размеры блоков, чтобы холст не мигал. */
function restore(snap: Snapshot, current: readonly FlowNode[]): FlowNode[] {
  const measured = new Map(current.map((n) => [n.id, n.measured]));
  return snap.nodes.map((n) => {
    const node = toFlowNode(n);
    const size = measured.get(n.id);
    return size ? { ...node, measured: size } : node;
  });
}

export function createEditorStore(init: { workflowId: string; name: string; graph: WorkflowGraph; revision: number }) {
  return createStore<EditorState & EditorActions>()((set, get) => {
    /** Запоминает состояние до правки. key объединяет серию правок одного поля. */
    const checkpoint = (key: string | null = null) => {
      const { nodes, edges, past, lastHistoryKey, lastHistoryAt } = get();
      const now = Date.now();
      if (key !== null && key === lastHistoryKey && now - lastHistoryAt < COALESCE_MS) {
        set({ lastHistoryAt: now });
        return;
      }
      set({
        past: [...past, snapshot(nodes, edges)].slice(-HISTORY_LIMIT),
        future: [],
        lastHistoryKey: key,
        lastHistoryAt: now,
      });
    };

    const touch = () =>
      set((s) => ({
        version: s.version + 1,
        saveState: s.saveState === "conflict" ? "conflict" : "dirty",
        issues: check(s.nodes, s.edges),
      }));
    const nodes = init.graph.nodes.map((n) => toFlowNode(n));
    const edges = init.graph.edges.map((e) => toFlowEdge(e));

    return {
      workflowId: init.workflowId,
      name: init.name,
      nodes,
      edges,
      past: [],
      future: [],
      version: 0,
      savedVersion: 0,
      revision: init.revision,
      saveState: "saved",
      saveError: null,
      dragging: false,
      issues: check(nodes, edges),
      lastHistoryKey: null,
      lastHistoryAt: 0,

      applyNodeChanges(changes) {
        const positions = changes.getByType("position");
        const wasDragging = get().dragging;
        const dragNow = positions.some((c) => c.dragging === true);
        // Сдвиг стрелками приходит без dragging: true. Серия сдвигов — один шаг истории.
        const keyboardMove = !wasDragging && !dragNow && positions.some((c) => c.position);
        if (dragNow && !wasDragging) checkpoint();
        if (keyboardMove) checkpoint("keyboard-move");

        set({ nodes: changes.applyTo(get().nodes), dragging: dragNow });

        const endsDrag = wasDragging && !dragNow && positions.length > 0;
        if (endsDrag || keyboardMove || changes.getByType("remove").length > 0) touch();
      },

      applyEdgeChanges(changes) {
        set({ edges: changes.applyTo(get().edges) });
        if (changes.getByType("remove").length > 0) touch();
      },

      beforeDelete() {
        checkpoint();
      },

      canConnect(connection) {
        const { nodes, edges } = get();
        const { source, target } = connection;
        if (!source || !target || source === target) return false;
        const targetNode = nodes.find((n) => n.id === target);
        if (!targetNode || isTriggerType(targetNode.data.type)) return false;
        // У блока один вход (ТЗ 4.2): занятый вход не принимает вторую связь.
        if (
          edges.some((e) => e.target === target && !(e.source === source && e.sourceHandle === connection.sourceHandle))
        ) {
          return false;
        }
        // Цикл: цель уже ведёт к источнику.
        const outgoing = new Map<string, string[]>();
        for (const e of edges) outgoing.set(e.source, [...(outgoing.get(e.source) ?? []), e.target]);
        const stack = [target];
        const seen = new Set<string>();
        while (stack.length > 0) {
          const id = stack.pop() as string;
          if (id === source) return false;
          if (seen.has(id)) continue;
          seen.add(id);
          stack.push(...(outgoing.get(id) ?? []));
        }
        return true;
      },

      connect(connection) {
        if (!get().canConnect(connection)) return;
        const port = connection.sourceHandle ?? "next";
        checkpoint();
        // Из одного выхода — одна связь: новая заменяет прежнюю.
        const kept = get().edges.filter(
          (e) => !(e.source === connection.source && (e.sourceHandle ?? "next") === port),
        );
        const id = freeEdgeId(
          connection.source,
          port,
          connection.target,
          kept.map((e) => e.id),
        );
        set({ edges: [...kept, toFlowEdge({ id, from: connection.source, port, to: connection.target })] });
        touch();
      },

      addNode(type, position) {
        const descriptor = getNodeDescriptor(type);
        if (!descriptor) return null;
        checkpoint();
        const { nodes } = get();
        const id = freeNodeId(
          type,
          nodes.map((n) => n.id),
        );
        const node = toFlowNode(
          {
            id,
            type,
            version: descriptor.version,
            position: { x: Math.round(position.x), y: Math.round(position.y) },
            config: JSON.parse(JSON.stringify(descriptor.defaultConfig)) as Record<string, unknown>,
          },
          true,
        );
        set({
          nodes: [...nodes.map((n) => (n.selected ? { ...n, selected: false } : n)), node],
          edges: get().edges.map((e) => (e.selected ? { ...e, selected: false } : e)),
        });
        touch();
        return id;
      },

      updateNode(id, patch, historyKey) {
        checkpoint(`${id}:${historyKey}`);
        set({
          nodes: get().nodes.map((n) => {
            if (n.id !== id) return n;
            const data = { ...n.data };
            if (patch.config) data.config = patch.config;
            if (patch.name !== undefined) {
              const name = patch.name.trim();
              if (name) data.name = patch.name.slice(0, 80);
              else delete data.name;
            }
            return { ...n, data };
          }),
        });
        touch();
      },

      rename(name) {
        if (name === get().name) return;
        set({ name });
        touch();
      },

      duplicateSelection() {
        const { nodes, edges } = get();
        // Запуск в процессе один (ТЗ 4.2), поэтому блоки запуска не копируются.
        const ids = nodes.filter((n) => n.selected && !isTriggerType(n.data.type)).map((n) => n.id);
        if (ids.length === 0) return;
        checkpoint();
        const copy = duplicateNodes(flowToGraph(nodes, edges), ids);
        set({
          nodes: [...nodes.map((n) => ({ ...n, selected: false })), ...copy.nodes.map((n) => toFlowNode(n, true))],
          edges: [...edges.map((e) => ({ ...e, selected: false })), ...copy.edges.map((e) => toFlowEdge(e))],
        });
        touch();
      },

      deleteSelection() {
        const { nodes, edges } = get();
        const removed = new Set(nodes.filter((n) => n.selected).map((n) => n.id));
        const edgeSelected = edges.some((e) => e.selected);
        if (removed.size === 0 && !edgeSelected) return;
        checkpoint();
        set({
          nodes: nodes.filter((n) => !removed.has(n.id)),
          edges: edges.filter((e) => !e.selected && !removed.has(e.source) && !removed.has(e.target)),
        });
        touch();
      },

      selectOnly(nodeId) {
        set({
          nodes: get().nodes.map((n) => (n.selected === (n.id === nodeId) ? n : { ...n, selected: n.id === nodeId })),
          edges: get().edges.map((e) => (e.selected ? { ...e, selected: false } : e)),
        });
      },

      undo() {
        const { past, future, nodes, edges } = get();
        const prev = past.at(-1);
        if (!prev) return;
        set({
          past: past.slice(0, -1),
          future: [snapshot(nodes, edges), ...future].slice(0, HISTORY_LIMIT),
          nodes: restore(prev, nodes),
          edges: prev.edges.map((e) => toFlowEdge(e)),
          lastHistoryKey: null,
        });
        touch();
      },

      redo() {
        const { past, future, nodes, edges } = get();
        const next = future[0];
        if (!next) return;
        set({
          past: [...past, snapshot(nodes, edges)].slice(-HISTORY_LIMIT),
          future: future.slice(1),
          nodes: restore(next, nodes),
          edges: next.edges.map((e) => toFlowEdge(e)),
          lastHistoryKey: null,
        });
        touch();
      },

      graph() {
        const { nodes, edges, name } = get();
        return flowToGraph(nodes, edges, name);
      },

      markSaving() {
        set({ saveState: "saving", saveError: null });
      },

      markSaved(version, revision) {
        set((s) => ({
          savedVersion: version,
          revision,
          saveError: null,
          saveState: s.version === version ? "saved" : "dirty",
        }));
      },

      markSaveFailed(message, conflict) {
        set({ saveState: conflict ? "conflict" : "error", saveError: message });
      },

      setIssues(issues) {
        set({ issues });
      },

      resetFrom(graph, revision, name) {
        const nodes = graph.nodes.map((n) => toFlowNode(n));
        const edges = graph.edges.map((e) => toFlowEdge(e));
        set((s) => ({
          name,
          nodes,
          edges,
          issues: check(nodes, edges),
          past: [],
          future: [],
          revision,
          version: s.version + 1,
          savedVersion: s.version + 1,
          saveState: "saved",
          saveError: null,
        }));
      },
    };
  });
}
