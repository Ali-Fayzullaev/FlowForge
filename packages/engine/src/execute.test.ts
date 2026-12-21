import { describe, expect, it } from "vitest";
import { EngineError } from "./errors.ts";
import { executeNode, findNode, findTrigger, nextNodeId, sanitizeText } from "./execute.ts";
import { manualLogExample } from "./examples.ts";

const graph = manualLogExample();
const trigger = { id: "L-1", name: "Алия" };

describe("executeNode", () => {
  it("Manual передаёт событие запуска дальше", async () => {
    const result = await executeNode({
      node: findTrigger(graph),
      scope: { trigger, input: trigger, steps: {} },
    });
    expect(result).toEqual({ output: trigger, port: "next" });
  });

  it("Log записывает сообщение и пропускает вход без изменений", async () => {
    const result = await executeNode({
      node: findNode(graph, "log"),
      scope: { trigger, input: trigger, steps: { start: { output: trigger } } },
    });
    expect(result.output).toBe(trigger);
    expect(result.details).toEqual({ message: "Новая заявка L-1 от Алия" });
  });

  it("Log превращает значение не-строку в JSON", async () => {
    const node = { ...findNode(graph, "log"), config: { message: "{{input}}" } };
    const result = await executeNode({ node, scope: { trigger, input: { a: 1 }, steps: {} } });
    expect(result.details).toEqual({ message: '{"a":1}' });
  });

  it("сообщает об отсутствующем поле", async () => {
    await expect(
      executeNode({ node: findNode(graph, "log"), scope: { trigger: {}, input: {}, steps: {} } }),
    ).rejects.toMatchObject({ code: "MISSING_FIELD", path: "input.id" });
  });

  it("отклоняет неподдерживаемый блок", async () => {
    const node = { id: "h", type: "http" as const, version: 1, position: { x: 0, y: 0 }, config: {} };
    await expect(executeNode({ node, scope: { trigger, input: trigger, steps: {} } })).rejects.toBeInstanceOf(
      EngineError,
    );
  });

  it("ограничивает размер результата", async () => {
    const big = { blob: "x".repeat(300 * 1024) };
    await expect(
      executeNode({ node: findTrigger(graph), scope: { trigger: big, input: big, steps: {} } }),
    ).rejects.toMatchObject({ code: "OUTPUT_TOO_LARGE" });
  });
});

describe("навигация", () => {
  it("находит следующий блок по выходу", () => {
    expect(nextNodeId(graph, "start", "next")).toBe("log");
    expect(nextNodeId(graph, "log", "next")).toBeNull();
  });
});

describe("sanitizeText", () => {
  it("убирает управляющие символы и обрезает", () => {
    expect(sanitizeText("a\u0000b\nc\u001b", 100)).toBe("ab\nc");
    expect(sanitizeText("x".repeat(20), 10)).toHaveLength(10);
  });
});
