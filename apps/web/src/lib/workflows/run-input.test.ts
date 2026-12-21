import { describe, expect, it } from "vitest";
import { parseRunInput } from "./run-input";

describe("parseRunInput", () => {
  it("принимает объект и пустую строку", () => {
    expect(parseRunInput('{"id": "L-42"}')).toEqual({ ok: true, value: { id: "L-42" } });
    expect(parseRunInput("  ")).toEqual({ ok: true, value: {} });
  });

  it("отклоняет некорректный JSON", () => {
    const result = parseRunInput("{id: 1}");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toMatch(/^Некорректный JSON/);
  });

  it("отклоняет массивы, строки и null", () => {
    for (const text of ["[1]", '"x"', "null", "42"]) {
      expect(parseRunInput(text)).toEqual({ ok: false, message: "Входные данные должны быть JSON-объектом: { … }." });
    }
  });

  it("ограничивает размер", () => {
    expect(parseRunInput(JSON.stringify({ blob: "я".repeat(140 * 1024) })).ok).toBe(false);
  });
});
