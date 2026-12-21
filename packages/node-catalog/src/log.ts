import { z } from "zod";
import type { NodeDescriptor } from "./types.ts";

export const LOG_MESSAGE_MAX = 1000;

export const logConfigSchema = z.object({
  message: z
    .string({ error: "Введите текст сообщения." })
    .trim()
    .min(1, "Введите текст сообщения.")
    .max(LOG_MESSAGE_MAX, `Сообщение должно быть не длиннее ${LOG_MESSAGE_MAX} символов.`),
});
export type LogConfig = z.infer<typeof logConfigSchema>;

export const logNode: NodeDescriptor<LogConfig> = {
  type: "log",
  version: 1,
  label: "Журнал",
  description: "Записывает текст в детали шага и передаёт входные данные дальше без изменений.",
  category: "action",
  icon: "NotebookPen",
  outputs: ["next"],
  outputLabels: { next: "Далее" },
  configSchema: logConfigSchema,
  defaultConfig: { message: "Получены данные: {{input.id}}" },
  sampleInput: { id: "L-42" },
  effect: "none",
  templateFields: ["message"],
  fields: [
    {
      key: "message",
      kind: "template",
      label: "Сообщение",
      multiline: true,
      maxLength: LOG_MESSAGE_MAX,
      placeholder: "Новая заявка {{input.id}}",
      hint: "Поля подставляются выражениями: {{input.id}}, {{trigger.name}}, {{steps.<id>.output.поле}}.",
    },
  ],
};
