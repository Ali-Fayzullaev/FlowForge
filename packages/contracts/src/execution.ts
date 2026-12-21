import { z } from "zod";

/** Состояния запуска (ТЗ, раздел 7.1). */
export const EXECUTION_STATUSES = [
  "queued",
  "running",
  "waiting",
  "succeeded",
  "failed",
  "cancelled",
  "uncertain",
] as const;
export type ExecutionStatus = (typeof EXECUTION_STATUSES)[number];

export const FINAL_EXECUTION_STATUSES = ["succeeded", "failed", "cancelled", "uncertain"] as const;

export function isFinalStatus(status: ExecutionStatus): boolean {
  return (FINAL_EXECUTION_STATUSES as readonly string[]).includes(status);
}

export const EXECUTION_STATUS_LABELS: Record<ExecutionStatus, string> = {
  queued: "В очереди",
  running: "Выполняется",
  waiting: "Ожидает",
  succeeded: "Завершён",
  failed: "Ошибка",
  cancelled: "Отменён",
  uncertain: "Результат неизвестен",
};

export const ATTEMPT_STATUSES = ["running", "succeeded", "failed", "interrupted", "uncertain"] as const;
export type AttemptStatus = (typeof ATTEMPT_STATUSES)[number];

export const EXECUTION_SOURCES = ["manual", "webhook", "schedule", "retry", "test"] as const;
export type ExecutionSource = (typeof EXECUTION_SOURCES)[number];

export const EXECUTION_SOURCE_LABELS: Record<ExecutionSource, string> = {
  manual: "Вручную",
  webhook: "Webhook",
  schedule: "Расписание",
  retry: "Повтор",
  test: "Тест",
};

/** Входное событие и результат блока: JSON-объект до 256 КиБ (ТЗ, раздел 11.3). */
export const MAX_PAYLOAD_BYTES = 256 * 1024;

export const jsonObjectSchema = z.record(z.string(), z.unknown());

/** Ключ идемпотентности запроса: генерируется клиентом до отправки. */
export const idempotencyKeySchema = z
  .string()
  .trim()
  .min(8, "Ключ идемпотентности слишком короткий.")
  .max(128, "Ключ идемпотентности слишком длинный.")
  .regex(/^[A-Za-z0-9_.:-]+$/, "Ключ идемпотентности содержит недопустимые символы.");

export const runWorkflowInputSchema = z.object({
  input: jsonObjectSchema,
});

export type ExecutionStartResult = { executionId: string; duplicate: boolean };
