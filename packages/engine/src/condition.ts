import { conditionSchema } from "@flowforge/node-catalog";
import { EngineError } from "./errors.ts";
import { renderTemplate, type ExpressionScope } from "./expressions.ts";

export function resolve(value: unknown, scope: ExpressionScope) {
  return typeof value === "string" ? renderTemplate(value, scope) : value;
}
export function matches(config: unknown, scope: ExpressionScope): boolean {
  const { left, operator, right } = conditionSchema.parse(config);
  let a: unknown;
  try {
    a = resolve(left, scope);
  } catch (e) {
    if (operator === "exists" && e instanceof EngineError && e.code === "MISSING_FIELD") return false;
    throw e;
  }
  if (operator === "exists") return a != null;
  const b = resolve(right, scope);
  if (operator === "eq" || operator === "neq") {
    if ([a, b].some((v) => v !== null && typeof v === "object"))
      throw new EngineError("TYPE_MISMATCH", "Выберите простые значения для сравнения.");
    return operator === "eq" ? a === b : a !== b;
  }
  if (operator === "contains") {
    if (typeof a !== "string" || typeof b !== "string")
      throw new EngineError("TYPE_MISMATCH", "Оператор «Содержит» сравнивает две строки.");
    return a.includes(b);
  }
  if (typeof a !== "number" || typeof b !== "number")
    throw new EngineError("TYPE_MISMATCH", "Для сравнения нужны два числа. Проверьте типы значений.");
  switch (operator) {
    case "gt":
      return a > b;
    case "gte":
      return a >= b;
    case "lt":
      return a < b;
    case "lte":
      return a <= b;
  }
}
