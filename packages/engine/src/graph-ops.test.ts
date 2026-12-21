import { describe, expect, it } from "vitest";
import { manualLogExample } from "./examples.ts";
import { duplicateNodes, exportGraph, freeEdgeId, freeNodeId, parseImportedGraph } from "./graph-ops.ts";

describe("freeNodeId", () => {
  it("берёт тип блока и добавляет номер при занятости", () => {
    expect(freeNodeId("log", [])).toBe("log");
    expect(freeNodeId("log", ["log", "log_2"])).toBe("log_3");
    expect(freeEdgeId("a", "next", "b", ["e-a-next-b"])).toBe("e-a-next-b-2");
  });
});

describe("duplicateNodes", () => {
  it("копирует блоки с новыми ID и сохраняет внутренние связи", () => {
    const graph = manualLogExample();
    const copy = duplicateNodes(graph, ["start", "log"]);
    expect(copy.nodes.map((n) => n.id)).toEqual(["manual", "log_2"]);
    expect(copy.edges).toEqual([{ id: "e-manual-next-log_2", from: "manual", port: "next", to: "log_2" }]);
    expect(copy.nodes[1]?.position).toEqual({ x: 320, y: 40 });
    expect(copy.nodes[1]?.config).not.toBe(graph.nodes[1]?.config);
  });

  it("не копирует связи с невыбранными блоками", () => {
    const copy = duplicateNodes(manualLogExample(), ["log"]);
    expect(copy.nodes).toHaveLength(1);
    expect(copy.edges).toEqual([]);
  });
});

describe("экспорт и импорт", () => {
  it("экспорт отбрасывает лишние поля и проходит импорт", () => {
    const graph = manualLogExample();
    (graph.nodes[1] as Record<string, unknown>).secret = "credential-id";
    const exported = exportGraph(graph, "Заявки");
    expect(JSON.stringify(exported)).not.toContain("credential-id");
    const imported = parseImportedGraph(JSON.stringify(exported));
    expect(imported).toMatchObject({ ok: true, name: "Заявки" });
  });

  it("импорт сообщает о битом файле и чужом формате", () => {
    expect(parseImportedGraph("{oops")).toMatchObject({ ok: false, message: "Файл не является корректным JSON." });
    const foreign = parseImportedGraph(JSON.stringify({ nodes: "x" }));
    expect(foreign.ok).toBe(false);
  });

  it("импорт принимает незаконченный черновик", () => {
    const draft = { schemaVersion: 1, nodes: [], edges: [] };
    expect(parseImportedGraph(JSON.stringify(draft)).ok).toBe(true);
  });
});
