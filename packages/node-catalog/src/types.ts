import type { NodeType } from "@flowforge/contracts";
import type { z } from "zod";

export type NodeCategory = "trigger" | "action" | "logic" | "data";

/**
 * Описание типа блока (ТЗ, раздел 5.2). Здесь нет исполняемого кода и секретов:
 * пакет безопасно импортировать в браузер, Next.js и Edge Functions.
 */
export type NodeDescriptor<Config = Record<string, unknown>> = {
  type: NodeType;
  version: number;
  label: string;
  description: string;
  category: NodeCategory;
  /** Имя значка из lucide-react. */
  icon: string;
  /** Именованные выходы. Обычный блок — ["next"], IF — ["true", "false"]. */
  outputs: readonly string[];
  outputLabels: Readonly<Record<string, string>>;
  configSchema: z.ZodType<Config>;
  defaultConfig: Config;
  /** Пример входных данных для подсказки в редакторе. */
  sampleInput: Record<string, unknown>;
  /**
   * Внешний эффект: none — шаг можно безопасно повторить после сбоя;
   * external — повтор без подтверждения может отправить данные дважды (ТЗ, раздел 7.4).
   */
  effect: "none" | "external";
  /** Поля конфигурации, в которых допустимы выражения {{...}}. */
  templateFields: readonly string[];
};
