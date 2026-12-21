import { z } from "zod";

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
  "INVALID_GRAPH",
  "CONFLICT",
  "REVISION_CONFLICT",
  "IDEMPOTENCY_CONFLICT",
  "WORKFLOW_INACTIVE",
  "INSTALLATION_ALREADY_OWNED",
  "PAYLOAD_TOO_LARGE",
  "RATE_LIMITED",
  "SERVICE_UNAVAILABLE",
  "INTERNAL",
] as const;

export type AppErrorCode = (typeof APP_ERROR_CODES)[number];

export function isAppErrorCode(value: unknown): value is AppErrorCode {
  return typeof value === "string" && (APP_ERROR_CODES as readonly string[]).includes(value);
}

/** HTTP-статус ответа API для кода ошибки (ТЗ, раздел 10.3). */
export const APP_ERROR_STATUS: Record<AppErrorCode, number> = {
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  VALIDATION_FAILED: 400,
  INVALID_GRAPH: 422,
  CONFLICT: 409,
  REVISION_CONFLICT: 409,
  IDEMPOTENCY_CONFLICT: 409,
  WORKFLOW_INACTIVE: 409,
  INSTALLATION_ALREADY_OWNED: 409,
  PAYLOAD_TOO_LARGE: 413,
  RATE_LIMITED: 429,
  SERVICE_UNAVAILABLE: 503,
  INTERNAL: 500,
};

/** Текст по умолчанию, если сервер не прислал своего. */
export const APP_ERROR_MESSAGES: Record<AppErrorCode, string> = {
  UNAUTHENTICATED: "Сессия истекла. Войдите снова.",
  FORBIDDEN: "Недостаточно прав для этого действия.",
  NOT_FOUND: "Объект не найден или недоступен.",
  VALIDATION_FAILED: "Проверьте введённые данные.",
  INVALID_GRAPH: "Схема процесса содержит ошибки.",
  CONFLICT: "Данные изменились в другой вкладке. Обновите страницу.",
  REVISION_CONFLICT: "Схему изменили. Обновите страницу и проверьте изменения.",
  IDEMPOTENCY_CONFLICT: "Этот запрос уже отправлялся с другими данными.",
  WORKFLOW_INACTIVE: "Процесс выключен. Включите его, чтобы запускать.",
  INSTALLATION_ALREADY_OWNED: "У установки уже есть владелец.",
  PAYLOAD_TOO_LARGE: "Данные слишком большие.",
  RATE_LIMITED: "Слишком много запросов. Повторите через минуту.",
  SERVICE_UNAVAILABLE: "Сервис временно недоступен. Повторите попытку.",
  INTERNAL: "Что-то пошло не так. Повторите попытку.",
};

export const apiIssueSchema = z.object({
  code: z.string(),
  message: z.string().optional(),
  nodeId: z.string().optional(),
  edgeId: z.string().optional(),
  path: z.string().optional(),
});

/** Тело ответа с ошибкой: { error: { code, message, issues?, requestId } }. */
export const apiErrorBodySchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    issues: z.array(apiIssueSchema).optional(),
    requestId: z.string().optional(),
  }),
});
export type ApiErrorBody = z.infer<typeof apiErrorBodySchema>;
