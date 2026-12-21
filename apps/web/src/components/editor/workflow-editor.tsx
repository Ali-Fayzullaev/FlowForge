"use client";

import "@xyflow/react/dist/style.css";
import {
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type NodeTypes,
} from "@xyflow/react";
import { MaximizeIcon } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type DragEvent } from "react";
import { NODE_TYPES, type NodeType, type WorkflowGraph } from "@flowforge/contracts";
import { Button } from "@/components/ui/button";
import { EditorStoreContext, useEditor, useEditorStore } from "@/lib/editor/context";
import type { FlowEdge, FlowNode } from "@/lib/editor/convert";
import { createEditorStore } from "@/lib/editor/store";
import { useAutosave } from "@/lib/editor/use-autosave";
import { useContext, useMemo } from "react";
import { TestContext, TestProvider } from "./test-panel";
import { ConflictDialog } from "./conflict-dialog";
import { EditorToolbar, type EditorWorkflowMeta } from "./editor-toolbar";
import { FlowNodeComponent } from "./flow-node";
import { InspectorPanel } from "./inspector-panel";
import { IssuesPanel } from "./issues-panel";
import { LibraryPanel, NODE_DRAG_TYPE } from "./library-panel";

const NODE_TYPES_MAP: NodeTypes = { flow: FlowNodeComponent };
const FIT_OPTIONS = { padding: 32, maxZoom: 1 } as const;

type Props = {
  workflow: EditorWorkflowMeta & { name: string; revision: number; graph: WorkflowGraph };
};

/** Визуальный редактор процесса (ТЗ, раздел 4.1). */
export function WorkflowEditor({ workflow }: Props) {
  const [store] = useState(() =>
    createEditorStore({
      workflowId: workflow.id,
      name: workflow.name,
      graph: workflow.graph,
      revision: workflow.revision,
    }),
  );
  return (
    <EditorStoreContext value={store}>
      <ReactFlowProvider>
        <EditorLayout workflow={workflow} />
      </ReactFlowProvider>
    </EditorStoreContext>
  );
}

function isTyping(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
  );
}

function EditorLayout({ workflow }: Props) {
  const store = useEditorStore();
  const { flush } = useAutosave(store);
  const { screenToFlowPosition, setCenter, getNode, fitView } = useReactFlow<FlowNode, FlowEdge>();
  const canvasRef = useRef<HTMLDivElement>(null);
  const [issuesOpen, setIssuesOpen] = useState(false);

  const addAt = useCallback(
    (type: NodeType, position: { x: number; y: number }) => {
      const id = store.getState().addNode(type, position);
      return id;
    },
    [store],
  );

  /** Щелчок по блоку в библиотеке: блок встаёт в центр видимой области, без наложения на соседа. */
  const addToCenter = useCallback(
    (type: NodeType) => {
      const rect = canvasRef.current?.getBoundingClientRect();
      if (!rect) return;
      const center = screenToFlowPosition({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 });
      const position = { x: center.x - 120, y: center.y - 30 };
      const taken = store.getState().nodes;
      while (taken.some((n) => Math.abs(n.position.x - position.x) < 24 && Math.abs(n.position.y - position.y) < 24)) {
        position.x += 32;
        position.y += 32;
      }
      addAt(type, position);
    },
    [addAt, screenToFlowPosition, store],
  );

  const focusNode = useCallback(
    (nodeId: string) => {
      const node = getNode(nodeId);
      if (!node) return;
      store.getState().selectOnly(nodeId);
      const width = node.measured?.width ?? 240;
      const height = node.measured?.height ?? 64;
      void setCenter(node.position.x + width / 2, node.position.y + height / 2, { zoom: 1, duration: 300 });
    },
    [getNode, setCenter, store],
  );

  function onDragOver(event: DragEvent) {
    if (!event.dataTransfer.types.includes(NODE_DRAG_TYPE)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
  }

  function onDrop(event: DragEvent) {
    const type = event.dataTransfer.getData(NODE_DRAG_TYPE);
    if (!(NODE_TYPES as readonly string[]).includes(type)) return;
    event.preventDefault();
    const point = screenToFlowPosition({ x: event.clientX, y: event.clientY });
    addAt(type as NodeType, { x: point.x - 120, y: point.y - 30 });
  }

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (isTyping(event.target) || !(event.ctrlKey || event.metaKey)) return;
      const key = event.key.toLowerCase();
      const state = store.getState();
      if (key === "z" && !event.shiftKey) state.undo();
      else if ((key === "z" && event.shiftKey) || key === "y") state.redo();
      else if (key === "d") state.duplicateSelection();
      else if (key === "s") void flush();
      else return;
      event.preventDefault();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [flush, store]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <TestProvider flush={flush}>
        <EditorToolbar
          workflow={workflow}
          flush={flush}
          issuesOpen={issuesOpen}
          onToggleIssues={() => setIssuesOpen((open) => !open)}
          onShowIssues={() => setIssuesOpen(true)}
        />
        <div className="flex min-h-0 flex-1">
          <LibraryPanel onAdd={addToCenter} />
          <div ref={canvasRef} className="relative min-w-0 flex-1 bg-muted/30" onDragOver={onDragOver} onDrop={onDrop}>
            <Canvas />
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="absolute top-3 left-3 z-10 bg-background/90 backdrop-blur"
              onClick={() => void fitView({ ...FIT_OPTIONS, duration: 300 })}
            >
              <MaximizeIcon aria-hidden="true" />
              Вписать схему
            </Button>
            {issuesOpen ? <IssuesPanel onClose={() => setIssuesOpen(false)} onFocusNode={focusNode} /> : null}
          </div>
          <InspectorPanel />
        </div>
      </TestProvider>
      <ConflictDialog />
    </div>
  );
}

function Canvas() {
  const nodes = useEditor((s) => s.nodes);
  const edges = useEditor((s) => s.edges);
  const { result } = useContext(TestContext);
  const decorated = useMemo(
    () =>
      edges.map((edge) => {
        const port = edge.sourceHandle;
        const used = result?.attempts.some((a) => a.nodeId === edge.source && a.port === port);
        const color =
          port === "true"
            ? "#10b981"
            : port === "false"
              ? "#f97316"
              : used
                ? "var(--success)"
                : "var(--muted-foreground)";
        return {
          ...edge,
          animated: !!used && result?.status === "running",
          style: { stroke: color, strokeWidth: used ? 3 : 2, opacity: result && !used ? 0.32 : 0.85 },
        };
      }),
    [edges, result],
  );
  const applyNodeChanges = useEditor((s) => s.applyNodeChanges);
  const applyEdgeChanges = useEditor((s) => s.applyEdgeChanges);
  const connect = useEditor((s) => s.connect);
  const canConnect = useEditor((s) => s.canConnect);
  const beforeDelete = useEditor((s) => s.beforeDelete);

  return (
    <ReactFlow<FlowNode, FlowEdge>
      nodes={nodes}
      edges={decorated}
      nodeTypes={NODE_TYPES_MAP}
      onNodesChange={applyNodeChanges}
      onEdgesChange={applyEdgeChanges}
      onConnect={connect}
      isValidConnection={canConnect}
      onBeforeDelete={async () => {
        beforeDelete();
        return true;
      }}
      fitView
      fitViewOptions={FIT_OPTIONS}
      snapToGrid
      snapGrid={[8, 8]}
      minZoom={0.25}
      maxZoom={2}
      deleteKeyCode={["Backspace", "Delete"]}
      defaultEdgeOptions={{ type: "smoothstep" }}
      aria-label="Холст процесса"
    >
      <Background variant={BackgroundVariant.Dots} gap={16} size={1} />
      <MiniMap
        style={{ width: 148, height: 100 }}
        pannable
        zoomable
        ariaLabel="Мини-карта"
        className="!rounded-lg !border"
      />
      <Controls showInteractive={false} position="bottom-left" />
    </ReactFlow>
  );
}
