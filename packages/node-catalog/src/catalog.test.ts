import { NODE_TYPES } from "@flowforge/contracts";
import { describe, expect, it } from "vitest";
import { getNodeDescriptor, listNodeDescriptors, logConfigSchema } from "./index.ts";

describe("каталог блоков", () => {
  it("каждое описание согласовано с контрактом", () => {
    for (const d of listNodeDescriptors()) {
      expect(NODE_TYPES).toContain(d.type);
      expect(d.outputs.length).toBeGreaterThan(0);
      for (const port of d.outputs) expect(d.outputLabels[port]).toBeTruthy();
      expect(d.configSchema.safeParse(d.defaultConfig).success).toBe(true);
      for (const field of d.templateFields) expect(Object.keys(d.defaultConfig as object)).toContain(field);
      for (const field of d.fields) expect(Object.keys(d.defaultConfig as object)).toContain(field.key);
      for (const field of d.templateFields) {
        expect(d.fields.find((f) => f.key === field)?.kind).toBe("template");
      }
    }
  });

  it("находит описание по типу и версии", () => {
    expect(getNodeDescriptor("log", 1)?.label).toBe("Журнал");
    expect(getNodeDescriptor("log", 2)).toBeUndefined();
    expect(getNodeDescriptor("telegram", 2)).toBeUndefined();
  });

  it("ограничивает сообщение журнала 1000 символами", () => {
    expect(logConfigSchema.safeParse({ message: "x".repeat(1000) }).success).toBe(true);
    expect(logConfigSchema.safeParse({ message: "x".repeat(1001) }).success).toBe(false);
    expect(logConfigSchema.safeParse({ message: "   " }).success).toBe(false);
  });
});
