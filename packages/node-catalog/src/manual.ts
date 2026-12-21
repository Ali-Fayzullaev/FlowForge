import { z } from "zod";
import type { NodeDescriptor } from "./types.ts";

export const manualConfigSchema = z.object({
  sample: z.record(z.string(), z.unknown()).default({}),
});
export type ManualConfig = z.infer<typeof manualConfigSchema>;

export const manualNode: NodeDescriptor<ManualConfig> = {
  type: "manual",
  version: 1,
  label: "Вручную",
  description: "Запуск кнопкой «Запустить». Принимает JSON-объект из формы и передаёт его дальше.",
  category: "trigger",
  icon: "Play",
  outputs: ["next"],
  outputLabels: { next: "Далее" },
  configSchema: manualConfigSchema,
  defaultConfig: { sample: {} },
  sampleInput: { id: "L-42", name: "Алия", budget: 120000 },
  effect: "none",
  templateFields: [],
  fields: [
    {
      key: "sample",
      kind: "json",
      label: "Пример входных данных",
      hint: "JSON-объект. Подставляется в форму запуска и подсказывает поля следующим блокам.",
    },
  ],
};
