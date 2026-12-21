import type { GraphIssueCode, WorkflowGraph } from "@flowforge/contracts";
import { describe, expect, it } from "vitest";
import { manualLogExample } from "./examples.ts";
import { validateGraph } from "./validate.ts";

function codes(graph: unknown, mode: "draft" | "test" | "publish" = "publish"): GraphIssueCode[] {
  return validateGraph(graph, mode).issues.map((i) => i.code);
}

function withChanges(change: (g: WorkflowGraph) => void): WorkflowGraph {
  const graph = manualLogExample();
  change(graph);
  return graph;
}

const logNode = (id: string, message = "ok") => ({
  id,
  type: "log" as const,
  version: 1,
  position: { x: 0, y: 0 },
  config: { message },
});

describe("validateGraph", () => {
  it("принимает пример Manual → Log", () => {
    const result = validateGraph(manualLogExample());
    expect(result.ok).toBe(true);
  });

  it("сообщает об ошибках формата с путём", () => {
    const result = validateGraph({ schemaVersion: 2, nodes: [], edges: [] });
    expect(result.ok).toBe(false);
    expect(result.issues[0]).toMatchObject({ code: "GRAPH_FORMAT", path: "schemaVersion" });
  });

  it("черновик может быть незаконченным", () => {
    const draft = { schemaVersion: 1, nodes: [logNode("a", "")], edges: [] };
    expect(codes(draft, "draft")).toEqual([]);
    expect(codes(draft)).toEqual(expect.arrayContaining(["NO_TRIGGER", "CONFIG_INVALID"]));
  });

  it("находит повторы ID и связей", () => {
    const graph = withChanges((g) => {
      g.nodes.push(logNode("log"));
      g.edges.push({ id: "e-start-log", from: "start", port: "next", to: "log" });
    });
    expect(codes(graph)).toEqual(expect.arrayContaining(["DUPLICATE_NODE_ID", "DUPLICATE_EDGE_ID"]));

    const dupEdge = withChanges((g) => g.edges.push({ id: "e2", from: "start", port: "next", to: "log" }));
    expect(codes(dupEdge)).toContain("DUPLICATE_EDGE");
  });

  it("проверяет связи", () => {
    expect(codes(withChanges((g) => g.edges.push({ id: "x", from: "log", port: "next", to: "ghost" })))).toContain(
      "EDGE_UNKNOWN_NODE",
    );
    expect(codes(withChanges((g) => g.edges.push({ id: "x", from: "log", port: "next", to: "log" })))).toContain(
      "SELF_LOOP",
    );
    expect(codes(withChanges((g) => g.edges.push({ id: "x", from: "log", port: "fail", to: "start" })))).toEqual(
      expect.arrayContaining(["PORT_UNKNOWN", "TRIGGER_HAS_INPUT"]),
    );
  });

  it("запрещает разветвление из одного выхода и несколько входов", () => {
    const fanOut = withChanges((g) => {
      g.nodes.push(logNode("b"));
      g.edges.push({ id: "e2", from: "start", port: "next", to: "b" });
    });
    expect(codes(fanOut)).toContain("PORT_MULTIPLE");

    const fanIn = withChanges((g) => {
      g.nodes.push(logNode("b"), logNode("c"));
      g.edges.push({ id: "e2", from: "log", port: "next", to: "c" }, { id: "e3", from: "b", port: "next", to: "c" });
    });
    expect(codes(fanIn)).toEqual(expect.arrayContaining(["INPUT_MULTIPLE", "UNREACHABLE"]));
  });

  it("находит цикл", () => {
    const graph = withChanges((g) => {
      g.nodes.push(logNode("b"), logNode("c"));
      g.edges.push({ id: "e2", from: "b", port: "next", to: "c" }, { id: "e3", from: "c", port: "next", to: "b" });
    });
    expect(codes(graph)).toEqual(expect.arrayContaining(["CYCLE", "UNREACHABLE"]));
  });

  it("требует ровно один запуск со следующим шагом", () => {
    expect(codes(withChanges((g) => (g.edges = [])))).toEqual(
      expect.arrayContaining(["TRIGGER_WITHOUT_NEXT", "UNREACHABLE"]),
    );
    const two = withChanges((g) =>
      g.nodes.push({ id: "start2", type: "manual", version: 1, position: { x: 0, y: 0 }, config: {} }),
    );
    expect(codes(two)).toContain("MULTIPLE_TRIGGERS");
  });

  it("сообщает о неподдерживаемой версии блока", () => {
    expect(codes(withChanges((g) => ((g.nodes[1] as { version: number }).version = 9)))).toContain("NODE_VERSION");
  });

  it("проверяет ссылки на предыдущие шаги", () => {
    const ok = withChanges((g) => {
      g.nodes.push(logNode("b", "{{steps.log.output.id}}"));
      g.edges.push({ id: "e2", from: "log", port: "next", to: "b" });
    });
    expect(validateGraph(ok).ok).toBe(true);

    const forward = withChanges((g) => {
      g.nodes[1] = { ...(g.nodes[1] as WorkflowGraph["nodes"][number]), config: { message: "{{steps.b.output}}" } };
      g.nodes.push(logNode("b"));
      g.edges.push({ id: "e2", from: "log", port: "next", to: "b" });
    });
    expect(validateGraph(forward).issues).toEqual([
      expect.objectContaining({ code: "REFERENCE_INVALID", nodeId: "log", path: "config.message" }),
    ]);

    const broken = withChanges((g) => {
      g.nodes[1] = { ...(g.nodes[1] as WorkflowGraph["nodes"][number]), config: { message: "{{input.__proto__}}" } };
    });
    expect(codes(broken)).toEqual(["REFERENCE_INVALID"]);
  });

  it("ограничивает размер схемы", () => {
    const huge = withChanges((g) => {
      (g.nodes[0] as { config: Record<string, unknown> }).config = { sample: { blob: "x".repeat(600 * 1024) } };
    });
    expect(codes(huge)).toEqual(["GRAPH_TOO_LARGE"]);
  });
});
