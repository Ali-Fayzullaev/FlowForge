import { describe, expect, it } from "vitest";
import { EngineError } from "./errors.ts";
import { parsePath, referencedSteps, renderTemplate, type ExpressionScope } from "./expressions.ts";

const scope: ExpressionScope = {
  trigger: { lead: { email: "a@example.com", tags: ["vip"] } },
  input: { id: "L-42", budget: 120000, active: true, note: null, items: [{ id: 7 }] },
  steps: { score: { output: { total: 91 } } },
};

function codeOf(fn: () => unknown): string | undefined {
  try {
    fn();
  } catch (error) {
    return error instanceof EngineError ? error.code : "OTHER";
  }
  return undefined;
}

describe("parsePath", () => {
  it("разбирает имена и индексы", () => {
    expect(parsePath("input.items[0].id")).toEqual(["input", "items", 0, "id"]);
    expect(parsePath("steps.score.output.total")).toEqual(["steps", "score", "output", "total"]);
  });

  it("отклоняет неизвестный корень и некорректный синтаксис", () => {
    expect(codeOf(() => parsePath("process.env"))).toBe("EXPRESSION_INVALID");
    expect(codeOf(() => parsePath("input..id"))).toBe("EXPRESSION_INVALID");
    expect(codeOf(() => parsePath("input.items[x]"))).toBe("EXPRESSION_INVALID");
    expect(codeOf(() => parsePath("input.fn()"))).toBe("EXPRESSION_INVALID");
    expect(codeOf(() => parsePath("steps.score.total"))).toBe("EXPRESSION_INVALID");
  });

  it("запрещает служебные свойства", () => {
    for (const key of ["__proto__", "prototype", "constructor"]) {
      expect(codeOf(() => parsePath(`input.${key}`))).toBe("EXPRESSION_INVALID");
    }
  });
});

describe("renderTemplate", () => {
  it("одно выражение сохраняет тип значения", () => {
    expect(renderTemplate("{{input.budget}}", scope)).toBe(120000);
    expect(renderTemplate("{{ trigger.lead.tags }}", scope)).toEqual(["vip"]);
    expect(renderTemplate("{{input.note}}", scope)).toBeNull();
  });

  it("подставляет скаляры в текст", () => {
    expect(renderTemplate("Заявка {{input.id}}: {{input.budget}} ₸, активна: {{input.active}}", scope)).toBe(
      "Заявка L-42: 120000 ₸, активна: true",
    );
    expect(renderTemplate("Оценка {{steps.score.output.total}}", scope)).toBe("Оценка 91");
    expect(renderTemplate("без выражений", scope)).toBe("без выражений");
  });

  it("сообщает точный путь отсутствующего поля", () => {
    try {
      renderTemplate("{{input.items[3].id}}", scope);
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(EngineError);
      expect((error as EngineError).code).toBe("MISSING_FIELD");
      expect((error as EngineError).path).toBe("input.items[3]");
    }
  });

  it("не вставляет объекты и массивы в текст", () => {
    expect(codeOf(() => renderTemplate("Теги: {{trigger.lead.tags}}", scope))).toBe("TYPE_MISMATCH");
  });

  it("читает только собственные свойства", () => {
    expect(codeOf(() => renderTemplate("{{input.toString}}", scope))).toBe("MISSING_FIELD");
    expect(codeOf(() => renderTemplate("{{input.items.length}}", scope))).toBe("MISSING_FIELD");
  });
});

describe("referencedSteps", () => {
  it("находит ссылки на шаги", () => {
    expect(referencedSteps("{{steps.a.output.x}} и {{steps.b.output}} и {{input.y}}")).toEqual(["a", "b"]);
  });
});
