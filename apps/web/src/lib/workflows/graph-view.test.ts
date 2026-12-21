import { manualLogExample } from "@flowforge/engine";
import { describe, expect, it } from "vitest";
import { orderedNodes, sampleInput } from "./graph-view";

describe("orderedNodes", () => {
  it("идёт от запуска по связям", () => {
    const graph = manualLogExample();
    graph.nodes.reverse();
    expect(orderedNodes(graph).map((n) => n.id)).toEqual(["start", "log"]);
  });

  it("добавляет несвязанные блоки в конец", () => {
    const graph = manualLogExample();
    graph.nodes.push({ id: "orphan", type: "log", version: 1, position: { x: 0, y: 0 }, config: {} });
    expect(orderedNodes(graph).map((n) => n.id)).toEqual(["start", "log", "orphan"]);
  });
});

describe("sampleInput", () => {
  it("берёт пример из настроек Manual", () => {
    expect(sampleInput(manualLogExample())).toEqual({ id: "L-42", name: "Алия", budget: 120000 });
  });
});
