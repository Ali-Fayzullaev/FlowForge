/** Коды ошибок выполнения шага (ТЗ, раздел 7.3). */
export const ENGINE_ERROR_CODES = [
  "MISSING_FIELD",
  "TYPE_MISMATCH",
  "EXPRESSION_INVALID",
  "CONFIG_INVALID",
  "NODE_UNSUPPORTED",
  "OUTPUT_TOO_LARGE",
  "GRAPH_INVALID",
] as const;
export type EngineErrorCode = (typeof ENGINE_ERROR_CODES)[number];

/**
 * Ожидаемая ошибка шага: попадает в историю запуска как есть,
 * поэтому message — понятный пользователю русский текст без внутренних деталей.
 */
export class EngineError extends Error {
  readonly code: EngineErrorCode;
  readonly path: string | undefined;

  constructor(code: EngineErrorCode, message: string, path?: string) {
    super(message);
    this.name = "EngineError";
    this.code = code;
    this.path = path;
  }

  toJSON(): { code: EngineErrorCode; message: string; path?: string } {
    return this.path === undefined
      ? { code: this.code, message: this.message }
      : { code: this.code, message: this.message, path: this.path };
  }
}

export function isEngineError(value: unknown): value is EngineError {
  return value instanceof EngineError;
}
