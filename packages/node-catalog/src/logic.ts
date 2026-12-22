import { z } from "zod";
import type { NodeDescriptor } from "./types.ts";

export const operators = {
  eq: "Равно",
  neq: "Не равно",
  gt: "Больше",
  gte: "Больше или равно",
  lt: "Меньше",
  lte: "Меньше или равно",
  contains: "Содержит",
  exists: "Существует",
} as const;
const scalar = z.union([z.string(), z.number(), z.boolean(), z.null()], {
  error: "Выберите поле или введите простое значение.",
});
export const conditionSchema = z
  .object({
    left: scalar,
    operator: z.enum(operatorsKeys(), { error: "Выберите оператор." }),
    right: scalar.optional(),
  })
  .refine((v) => v.operator === "exists" || v.right !== undefined, {
    path: ["right"],
    error: "Укажите значение для сравнения.",
  });
function operatorsKeys() {
  return Object.keys(operators) as (keyof typeof operators)[];
}
export const transformSchema = z.object({
  fields: z
    .record(
      z
        .string()
        .regex(/^[a-zA-Z_][\w-]*$/, "Начните с латинской буквы или _.")
        .refine((k) => !["__proto__", "constructor", "prototype"].includes(k), "Выберите другое имя поля."),
      scalar,
    )
    .refine((v) => Object.keys(v).length > 0, "Добавьте хотя бы одно поле."),
});
export const delaySchema = z.object({
  seconds: z
    .number({ error: "Укажите число секунд." })
    .int("Требуется целое число секунд.")
    .min(1, "Минимум 1 секунда.")
    .max(3600, "Максимум 3600 секунд."),
});
const base = {
  version: 1,
  category: "logic",
  effect: "none",
  sampleInput: { id: "O-42", amount: 120000, city: "Алматы" },
  outputs: ["next"],
  outputLabels: { next: "Далее" },
  templateFields: [],
  fields: [],
} as const;
function condition(type: "if" | "filter"): NodeDescriptor<z.infer<typeof conditionSchema>> {
  const branch = type === "if";
  return {
    ...base,
    type,
    label: branch ? "Условие" : "Фильтр",
    icon: branch ? "GitBranch" : "ListFilter",
    description: branch
      ? "Направляет данные по одной из двух веток."
      : "Продолжает процесс только при выполнении условия.",
    outputs: branch ? ["true", "false"] : ["pass"],
    outputLabels: branch ? { true: "Да", false: "Нет" } : { pass: "Проходит" },
    configSchema: conditionSchema,
    defaultConfig: branch
      ? { left: "{{input.amount}}", operator: "gte", right: 100000 }
      : { left: "{{input.city}}", operator: "eq", right: "Алматы" },
    templateFields: ["left", "right"],
    fields: [
      { kind: "template", key: "left", label: "Поле" },
      { kind: "template", key: "right", label: "Значение" },
    ],
  };
}
export const ifNode = condition("if");
export const filterNode = condition("filter");
export const delayNode: NodeDescriptor<z.infer<typeof delaySchema>> = {
  ...base,
  type: "delay",
  label: "Задержка",
  description: "Приостанавливает процесс на срок от 1 секунды до часа.",
  icon: "Timer",
  configSchema: delaySchema,
  defaultConfig: { seconds: 10 },
};
export const transformNode: NodeDescriptor<z.infer<typeof transformSchema>> = {
  ...base,
  type: "transform",
  category: "data",
  label: "Преобразование",
  description: "Собирает новый объект из выбранных полей.",
  icon: "Braces",
  configSchema: transformSchema,
  defaultConfig: { fields: { id: "{{input.id}}" } },
};

export const scheduleSchema = z.object({
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Введите время в формате ЧЧ:ММ."),
  timezone: z
    .string()
    .max(80)
    .refine((zone) => {
      try {
        new Intl.DateTimeFormat("en", { timeZone: zone });
        return !/^[+-]/.test(zone);
      } catch {
        return false;
      }
    }, "Выберите часовой пояс IANA."),
  weekdays: z.array(z.number().int().min(1).max(7)).min(1, "Выберите хотя бы один день.").max(7),
});
export const scheduleNode: NodeDescriptor<z.infer<typeof scheduleSchema>> = {
  ...base,
  type: "schedule",
  category: "trigger",
  label: "Расписание",
  description: "Запуск по дням недели",
  icon: "CalendarClock",
  configSchema: scheduleSchema,
  defaultConfig: { time: "09:00", timezone: "Asia/Almaty", weekdays: [1, 2, 3, 4, 5] },
  sampleInput: { timezone: "Asia/Almaty", scheduledAt: "2026-12-21T04:00:00Z", triggeredAt: "2026-12-21T04:00:00Z" },
};
export const webhookNode: NodeDescriptor = {
  ...base,
  type: "webhook",
  category: "trigger",
  label: "Webhook",
  description: "Входящее событие POST",
  icon: "Webhook",
  configSchema: z.strictObject({}),
  defaultConfig: {},
};

const binding = { credentialId: z.uuid().optional(), credentialName: z.string().max(80).optional() };
export const endpoints = {
  github: { "GET /user": "Профиль", "GET /user/repos": "Репозитории", "POST /markdown": "Markdown" },
  receiver: {
    "GET /ok": "Ответ 200",
    "GET /retry": "503 → 503 → 200",
    "GET /reject": "Ошибка 400",
    "GET /limit": "Ошибка 429",
    "GET /large": "Большой ответ",
    "GET /redirect": "Перенаправление",
    "GET /timeout": "Тайм-аут",
    "POST /ok": "Принять JSON",
    "POST /lost": "Потеря ответа",
  },
};
export const httpSchema = z
  .strictObject({
    ...binding,
    service: z.enum(["github", "receiver"]),
    method: z.enum(["GET", "POST"]),
    path: z.string(),
    params: z.record(z.string(), z.string()).default({}),
    body: z.record(z.string(), scalar).default({}),
  })
  .refine((c) => Object.hasOwn(endpoints[c.service], c.method + " " + c.path), {
    path: ["path"],
    error: "Выберите разрешённый путь.",
  })
  .refine((c) => c.service !== "receiver" || !c.credentialId, {
    path: ["credentialId"],
    error: "Приёмник работает без подключения.",
  });
export const telegramSchema = z.strictObject({
  ...binding,
  chatId: z.string().regex(/^(?:-?\d{1,20}|@[A-Za-z0-9_]{5,32})$/, "Укажите ID чата или имя канала."),
  text: z.string().trim().min(1, "Введите сообщение.").max(4096),
});
const external = { ...base, category: "action", effect: "external" } as const;
export const httpNode: NodeDescriptor<z.infer<typeof httpSchema>> = {
  ...external,
  type: "http",
  label: "HTTP-запрос",
  icon: "Globe",
  description: "GET или POST к сервису",
  configSchema: httpSchema,
  defaultConfig: { service: "github", method: "GET", path: "/user", params: {}, body: {} },
};
export const telegramNode: NodeDescriptor<z.infer<typeof telegramSchema>> = {
  ...external,
  type: "telegram",
  label: "Telegram",
  icon: "Send",
  description: "Сообщение в чат",
  configSchema: telegramSchema,
  defaultConfig: { chatId: "@example", text: "Заказ {{input.id}}" },
  templateFields: ["text"],
  fields: [{ key: "text", kind: "template", multiline: true, label: "Текст сообщения", maxLength: 4096 }],
};
