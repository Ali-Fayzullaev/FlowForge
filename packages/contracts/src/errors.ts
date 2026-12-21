/**
 * Коды ошибок приложения. Совпадают с полем `message` исключений,
 * которые бросают функции PostgreSQL (`private.raise_app_error`),
 * и с полем `error.code` ответов Edge Functions (ТЗ, раздел 10.3).
 */
export const APP_ERROR_CODES = [
  "UNAUTHENTICATED",
  "FORBIDDEN",
  "NOT_FOUND",
  "VALIDATION_FAILED",
  "CONFLICT",
  "INSTALLATION_ALREADY_OWNED",
  "RATE_LIMITED",
  "INTERNAL",
] as const;

export type AppErrorCode = (typeof APP_ERROR_CODES)[number];

export function isAppErrorCode(value: unknown): value is AppErrorCode {
  return typeof value === "string" && (APP_ERROR_CODES as readonly string[]).includes(value);
}
