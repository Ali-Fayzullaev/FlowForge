import { EngineError } from "./errors.ts";

/**
 * Выражения в настройках блоков (ТЗ, раздел 6.3).
 *
 *   {{trigger.lead.email}}        — событие, запустившее процесс;
 *   {{input.items[0].id}}         — выход предыдущего шага;
 *   {{steps.score.output.total}}  — выход любого выполненного шага.
 *
 * Это не JavaScript: допускаются только пути из имён и индексов, вызовы функций и
 * операторы невозможны. Чтение идёт только по собственным свойствам, имена
 * __proto__, prototype и constructor запрещены.
 */

export type ExpressionScope = {
  trigger: unknown;
  input: unknown;
  steps: Record<string, { output: unknown }>;
};

export type PathSegment = string | number;

export const EXPRESSION_ROOTS = ["trigger", "input", "steps"] as const;
const FORBIDDEN_KEYS = new Set(["__proto__", "prototype", "constructor"]);
const TEMPLATE_RE = /\{\{\s*([^{}]*?)\s*\}\}/g;
const SINGLE_RE = /^\{\{\s*([^{}]*?)\s*\}\}$/;
const IDENT_RE = /^[A-Za-z_][A-Za-z0-9_-]*$/;

/** Разбирает путь вида `steps.score.output.items[0].id` на сегменты. */
export function parsePath(source: string): PathSegment[] {
  const segments: PathSegment[] = [];
  let i = 0;
  const invalid = (): never => {
    throw new EngineError("EXPRESSION_INVALID", `Не удалось разобрать выражение «{{${source}}}».`);
  };

  while (i < source.length) {
    const ch = source[i];
    if (ch === "[") {
      const end = source.indexOf("]", i);
      if (end === -1) invalid();
      const raw = source.slice(i + 1, end);
      if (!/^\d{1,6}$/.test(raw)) invalid();
      segments.push(Number(raw));
      i = end + 1;
      continue;
    }
    if (ch === ".") {
      if (segments.length === 0) invalid();
      i += 1;
    }
    let end = i;
    while (end < source.length && source[end] !== "." && source[end] !== "[") end += 1;
    const name = source.slice(i, end);
    if (!IDENT_RE.test(name)) invalid();
    if (FORBIDDEN_KEYS.has(name)) {
      throw new EngineError("EXPRESSION_INVALID", `Поле «${name}» нельзя использовать в выражении.`, source);
    }
    segments.push(name);
    i = end;
  }

  if (segments.length === 0) invalid();
  const root = segments[0];
  if (typeof root !== "string" || !(EXPRESSION_ROOTS as readonly string[]).includes(root)) {
    throw new EngineError(
      "EXPRESSION_INVALID",
      `Выражение должно начинаться с trigger, input или steps: «{{${source}}}».`,
      source,
    );
  }
  if (root === "steps" && (typeof segments[1] !== "string" || segments[2] !== "output")) {
    throw new EngineError(
      "EXPRESSION_INVALID",
      `Ссылка на шаг записывается как {{steps.<id>.output...}}: «{{${source}}}».`,
      source,
    );
  }
  return segments;
}

function formatPath(segments: readonly PathSegment[]): string {
  return segments.map((s, idx) => (typeof s === "number" ? `[${s}]` : idx === 0 ? s : `.${s}`)).join("");
}

/** Значение по пути. Отсутствующее поле — ошибка MISSING_FIELD с точным путём. */
export function readPath(scope: ExpressionScope, segments: readonly PathSegment[]): unknown {
  let current: unknown = scope;
  for (let idx = 0; idx < segments.length; idx += 1) {
    const segment = segments[idx] as PathSegment;
    const found =
      typeof segment === "number"
        ? Array.isArray(current) && segment < current.length
        : current !== null &&
          typeof current === "object" &&
          !Array.isArray(current) &&
          Object.prototype.hasOwnProperty.call(current, segment);
    if (!found) {
      const path = formatPath(segments.slice(0, idx + 1));
      throw new EngineError("MISSING_FIELD", `Нет поля ${path}.`, path);
    }
    current = (current as Record<string | number, unknown>)[segment];
  }
  return current;
}

/** Все выражения внутри строки — для проверки ссылок без выполнения. */
export function listExpressions(template: string): string[] {
  return [...template.matchAll(TEMPLATE_RE)].map((m) => m[1] ?? "");
}

export function hasExpressions(template: string): boolean {
  return listExpressions(template).length > 0;
}

/**
 * Подставляет значения в строку. Если строка — ровно одно выражение,
 * возвращается значение исходного типа (число, объект, массив).
 * В остальных случаях подставлять можно только строки, числа, булевы значения и null.
 */
export function renderTemplate(template: string, scope: ExpressionScope): unknown {
  const single = SINGLE_RE.exec(template);
  if (single) return readPath(scope, parsePath(single[1] ?? ""));

  return template.replace(TEMPLATE_RE, (_match, expr: string) => {
    const segments = parsePath(expr);
    const value = readPath(scope, segments);
    if (value === null) return "null";
    if (typeof value === "string") return value;
    if (typeof value === "number" || typeof value === "boolean") return String(value);
    const path = formatPath(segments);
    throw new EngineError(
      "TYPE_MISMATCH",
      `Поле ${path} — ${Array.isArray(value) ? "массив" : "объект"}, его нельзя вставить в текст.`,
      path,
    );
  });
}

/** Шаги, на которые ссылается шаблон: {{steps.<id>.output...}}. */
export function referencedSteps(template: string): string[] {
  const ids = new Set<string>();
  for (const expr of listExpressions(template)) {
    const segments = parsePath(expr);
    if (segments[0] === "steps" && typeof segments[1] === "string") ids.add(segments[1]);
  }
  return [...ids];
}
