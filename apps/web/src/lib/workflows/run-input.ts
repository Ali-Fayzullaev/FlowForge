import { MAX_PAYLOAD_BYTES, jsonByteLength } from "@flowforge/contracts";

export type RunInputResult = { ok: true; value: Record<string, unknown> } | { ok: false; message: string };

/** Разбор JSON из формы запуска: объект до 256 КиБ с понятной ошибкой. */
export function parseRunInput(text: string): RunInputResult {
  const source = text.trim() === "" ? "{}" : text;
  let value: unknown;
  try {
    value = JSON.parse(source);
  } catch (error) {
    const detail = error instanceof SyntaxError ? error.message : "";
    return { ok: false, message: `Некорректный JSON${detail ? `: ${detail}` : "."}` };
  }
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return { ok: false, message: "Входные данные должны быть JSON-объектом: { … }." };
  }
  if (jsonByteLength(value) > MAX_PAYLOAD_BYTES) {
    return { ok: false, message: "Входные данные больше 256 КиБ." };
  }
  return { ok: true, value: value as Record<string, unknown> };
}
