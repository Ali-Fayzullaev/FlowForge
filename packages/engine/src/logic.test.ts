import { exportGraph } from "./graph-ops.ts";
import { it, expect } from "vitest";
import type { GraphNode } from "@flowforge/contracts";
import { executeNode } from "./execute.ts";
import { validateGraph } from "./validate.ts";
import lead from "../../../examples/lead-routing.json";
const run = (type: GraphNode["type"], config: GraphNode["config"], input: unknown = {}) =>
  executeNode({
    node: { id: "node", type, version: 1, position: { x: 0, y: 0 }, config },
    scope: { trigger: input, input, steps: {} },
  });
it.each([
  ["eq", 1, "1", false],
  ["neq", false, 0, true],
  ["eq", null, null, true],
  ["gt", 5, 4, true],
  ["gte", 5, 5, true],
  ["lt", 1, 1, false],
  ["lte", -2, -2, true],
  ["contains", "Москва", "ск", true],
  ["contains", "Москва", "м", false],
  ["exists", null, null, false],
  ["exists", 0, null, true],
  ["exists", "{{input.absent}}", null, false],
])("%s %s %s", async (operator, left, right, expected) => {
  expect((await run("if", { left, operator, right })).port).toBe(String(expected));
});
it.each([
  ["gt", "5", 2],
  ["contains", "a", 1],
  ["eq", "{{input}}", 1],
])("rejects types %s", async (operator, left, right) => {
  await expect(run("filter", { operator, left, right })).rejects.toMatchObject({ code: "TYPE_MISMATCH" });
});
it("keeps types and renders once", async () => {
  const output = { list: [1], n: 42, s: "{{input.n}}" };
  expect(
    (
      await run(
        "transform",
        { fields: { list: "{{input.list}}", n: "{{input.n}}", s: "{{input.s}}" } },
        { ...output, unused: true },
      )
    ).output,
  ).toEqual(output);
});
it("validates ports and references in mapped fields", () => {
  expect(validateGraph(lead).ok).toBe(true);
  const graph = JSON.parse(JSON.stringify(lead)) as typeof lead;
  graph.edges.pop();
  Object.assign(graph.nodes[1]!.config, { fields: { other: "{{steps.standard.output.id}}" } });
  expect(validateGraph(graph).issues.map((i) => i.code)).toEqual(
    expect.arrayContaining(["PORT_EMPTY", "REFERENCE_INVALID"]),
  );
});
it.each([0, -1, 0.5, 3601, "5"])("invalid delay %s", async (seconds) => {
  await expect(run("delay", { seconds })).rejects.toMatchObject({ code: "CONFIG_INVALID" });
});
it("preserves delay input", async () =>
  expect(await run("delay", { seconds: 3600 }, { x: 1 })).toEqual({
    port: "next",
    delaySeconds: 3600,
    output: { x: 1 },
  }));

it("A18 allows only fixed methods and paths", async () => {
  for (const path of ["https://example.org", "//localhost", "/../user", "/user?token=1"])
    await expect(run("http", { path, service: "github", method: "GET" })).rejects.toMatchObject({
      code: "CONFIG_INVALID",
    });
});

it("A17 strips nested credentials on export", () => {
  const graph = validateGraph(lead).graph!;
  graph.nodes[1]!.config = { credentialId: "sensitive", credentialName: "Bot", payload: { token: "sensitive" } };
  const sanitized = JSON.stringify(exportGraph(graph, "demo"));
  expect(sanitized).not.toContain("sensitive");
  expect(sanitized).toContain("Bot");
});
