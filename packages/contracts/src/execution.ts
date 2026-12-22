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

export const ATTEMPT_STATUS_LABELS: Record<AttemptStatus, string> = {
  running: "Выполняется",
  succeeded: "Завершён",
  failed: "Ошибка",
  interrupted: "Прерван",
  uncertain: "Результат неизвестен",
};

/** Понятные названия кодов ошибок шагов и запусков. */
export const EXECUTION_ERROR_LABELS: Record<string, string> = {
  MISSING_FIELD: "Нет нужного поля во входных данных",
  TYPE_MISMATCH: "Значение неподходящего типа",
  EXPRESSION_INVALID: "Некорректное выражение",
  CONFIG_INVALID: "Некорректные настройки блока",
  NODE_UNSUPPORTED: "Блок не поддерживается",
  OUTPUT_TOO_LARGE: "Результат шага слишком большой",
  GRAPH_INVALID: "Ошибка в схеме процесса",
  EXECUTION_TIMEOUT: "Превышено время запуска",
  EXECUTION_DATA_LIMIT: "Превышен объём данных запуска",
  LEASE_EXPIRED: "Исполнитель не ответил вовремя",
  STEP_FAILED: "Шаг завершился ошибкой",
  INTERNAL: "Внутренняя ошибка исполнителя",
};

export function describeExecutionError(code: string | null | undefined): string | null {
  if (!code) return null;
  return EXECUTION_ERROR_LABELS[code] ?? code;
}

const isoDate = z.string().min(1);

export const attemptDetailsSchema = z.object({
  id: z.string(),
  nodeId: z.string(),
  nodeType: z.string(),
  attemptNo: z.number().int(),
  seq: z.number().int(),
  status: z.enum(ATTEMPT_STATUSES),
  port: z.string().nullable(),
  errorCode: z.string().nullable(),
  errorMessage: z.string().nullable(),
  errorPath: z.string().nullable(),
  input: z.unknown().optional(),
  output: z.unknown().optional(),
  note: z.record(z.string(), z.unknown()).nullable(),
  startedAt: isoDate,
  finishedAt: isoDate.nullable(),
});
export type AttemptDetails = z.infer<typeof attemptDetailsSchema>;

/** Ответ get_execution_details: запуск, блоки версии и попытки с очищенными данными. */
export const executionDetailsSchema = z.object({
  id: z.string(),
  workflowId: z.string(),
  workflowName: z.string(),
  versionNumber: z.number().int().nullable(),
  status: z.enum(EXECUTION_STATUSES),
  source: z.enum(EXECUTION_SOURCES),
  mode: z.enum(["production", "test"]),
  liveTest: z.boolean().nullish(),
  retryOf: z.string().nullish(),
  outcome: z.literal("filtered").nullish(),
  resumeAt: isoDate.nullish(),
  cancelRequested: z.boolean().optional(),
  edges: z.array(z.object({ from: z.string(), port: z.string(), to: z.string() })).nullish(),
  currentNodeId: z.string().nullable(),
  errorCode: z.string().nullable(),
  rowRevision: z.number().int(),
  createdAt: isoDate,
  startedAt: isoDate.nullable(),
  finishedAt: isoDate.nullable(),
  nodes: z.array(
    z.object({
      id: z.string(),
      type: z.string(),
      position: z.object({ x: z.number(), y: z.number() }).nullish(),
      name: z.string().nullable(),
    }),
  ),
  trigger: z.unknown().nullable(),
  attempts: z.array(attemptDetailsSchema),
});
export type ExecutionDetails = z.infer<typeof executionDetailsSchema>;
