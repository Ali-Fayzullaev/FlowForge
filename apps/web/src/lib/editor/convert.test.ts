import { describe, expect, it } from "vitest";
import { manualLogExample } from "@flowforge/engine";
import { flowToGraph, graphToFlow } from "./convert";

describe("graphToFlow / flowToGraph", () => {
  it("сохраняет схему без потерь при обратном преобразовании", () => {
    const graph = manualLogExample();
    const { nodes, edges } = graphToFlow(graph);
    expect(nodes[0]).toMatchObject({ id: "start", type: "flow", data: { type: "manual" } });
    expect(edges[0]).toMatchObject({ source: "start", sourceHandle: "next", target: "log" });
    const back = flowToGraph(nodes, edges);
    expect(back.nodes).toEqual(graph.nodes);
    expect(back.edges).toEqual(graph.edges);
  });

  it("округляет координаты и не пишет пустое имя", () => {
    const { nodes } = graphToFlow(manualLogExample());
    const moved = nodes.map((n) => ({ ...n, position: { x: 10.4, y: 20.6 }, data: { ...n.data, name: undefined } }));
    const back = flowToGraph(moved, []);
    expect(back.nodes[0]?.position).toEqual({ x: 10, y: 21 });
    expect(back.nodes[0]).not.toHaveProperty("name");
  });
});
