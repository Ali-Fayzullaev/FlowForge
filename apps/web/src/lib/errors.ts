import { isAppErrorCode, type AppErrorCode } from "@flowforge/contracts";
import type { z } from "zod";

/** Результат Server Action для форм. */
export type FormState = {
  status: "idle" | "success" | "error";
  message?: string;
  fieldErrors?: Partial<Record<string, string>>;
  /**
   * Введённые значения (без паролей). React сбрасывает форму после действия,
   * поэтому поля берут defaultValue отсюда и не теряют ввод при ошибке.
   */
  values?: Record<string, string>;
};

export const initialFormState: FormState = { status: "idle" };

const DEFAULT_MESSAGES: Record<AppErrorCode, string> = {
  UNAUTHENTICATED: "Сессия истекла. Войдите снова.",
  FORBIDDEN: "Недостаточно прав для этого действия.",
  NOT_FOUND: "Объект не найден или недоступен.",
  VALIDATION_FAILED: "Проверьте введённые данные.",
  CONFLICT: "Данные изменились в другой вкладке. Обновите страницу.",
  INSTALLATION_ALREADY_OWNED: "У установки уже есть владелец.",
  RATE_LIMITED: "Слишком много запросов. Повторите через минуту.",
  INTERNAL: "Что-то пошло не так. Повторите попытку.",
};

type DbError = { message: string; details?: string | null; code?: string };

/**
 * Преобразует ошибку функции PostgreSQL в сообщение для пользователя.
 * Функции БД кладут код приложения в message, а понятный текст — в detail.
 */
export function describeDbError(error: DbError): { code: AppErrorCode; message: string } {
  if (isAppErrorCode(error.message)) {
    return { code: error.message, message: error.details || DEFAULT_MESSAGES[error.message] };
  }
  if (error.code === "42501") return { code: "FORBIDDEN", message: DEFAULT_MESSAGES.FORBIDDEN };
  if (error.code === "PGRST301" || error.code === "PGRST303") {
    return { code: "UNAUTHENTICATED", message: DEFAULT_MESSAGES.UNAUTHENTICATED };
  }
  return { code: "INTERNAL", message: DEFAULT_MESSAGES.INTERNAL };
}

export function dbErrorState(error: DbError): FormState {
  return { status: "error", message: describeDbError(error).message };
}

/** Ошибки Zod по полям формы: первое сообщение для каждого поля. */
/** Текстовые поля формы, кроме паролей, для повторного показа после ошибки. */
export function formValues(formData: FormData): Record<string, string> {
  const values: Record<string, string> = {};
  for (const [key, value] of formData.entries()) {
    if (typeof value === "string" && !/password/i.test(key) && !key.startsWith("$")) values[key] = value;
  }
  return values;
}

export function zodErrorState(error: z.ZodError, message = "Проверьте выделенные поля."): FormState {
  const fieldErrors: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".") || "form";
    fieldErrors[key] ??= issue.message;
  }
  return { status: "error", message, fieldErrors };
}

/** Безопасный путь для возврата после входа: только внутренние адреса. */
export function safeNextPath(value: unknown, fallback = "/dashboard"): string {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) {
    return fallback;
  }
  return value;
}
