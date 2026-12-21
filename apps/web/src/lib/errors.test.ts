import { describe, expect, it } from "vitest";
import { z } from "zod";
import { describeDbError, formValues, safeNextPath, zodErrorState } from "./errors";

describe("describeDbError", () => {
  it("берёт текст из detail для кодов приложения", () => {
    expect(describeDbError({ message: "VALIDATION_FAILED", details: "Выберите часовой пояс из списка." })).toEqual({
      code: "VALIDATION_FAILED",
      message: "Выберите часовой пояс из списка.",
    });
  });

  it("подставляет стандартный текст без detail", () => {
    expect(describeDbError({ message: "NOT_FOUND" }).message).toBe("Объект не найден или недоступен.");
  });

  it("не раскрывает внутренние сообщения PostgreSQL", () => {
    const result = describeDbError({ message: 'relation "private.secret" does not exist', code: "42P01" });
    expect(result.code).toBe("INTERNAL");
    expect(result.message).not.toContain("private");
  });

  it("распознаёт отказ в правах", () => {
    expect(describeDbError({ message: "permission denied for table workspaces", code: "42501" }).code).toBe(
      "FORBIDDEN",
    );
  });
});

describe("safeNextPath", () => {
  it.each([
    ["/settings", "/settings"],
    ["/workflows/1?tab=log", "/workflows/1?tab=log"],
    ["//evil.example", "/dashboard"],
    ["/\\evil.example", "/dashboard"],
    ["https://evil.example", "/dashboard"],
    [null, "/dashboard"],
  ])("%j → %s", (input, expected) => {
    expect(safeNextPath(input)).toBe(expected);
  });
});

describe("formValues", () => {
  it("сохраняет текстовые поля и никогда не возвращает пароли", () => {
    const data = new FormData();
    data.set("email", "owner@flowforge.test");
    data.set("password", "secret");
    data.set("currentPassword", "secret");
    data.set("$ACTION_ID_1", "x");
    expect(formValues(data)).toEqual({ email: "owner@flowforge.test" });
  });
});

describe("zodErrorState", () => {
  it("собирает первое сообщение для каждого поля", () => {
    const schema = z.object({ name: z.string().min(2, "Коротко"), tz: z.string().min(1, "Пусто") });
    const result = schema.safeParse({ name: "a", tz: "" });
    if (result.success) throw new Error("ожидалась ошибка");
    expect(zodErrorState(result.error).fieldErrors).toEqual({ name: "Коротко", tz: "Пусто" });
  });
});
