import type { NodeType } from "@flowforge/contracts";
import type { z } from "zod";

export type NodeCategory = "trigger" | "action" | "logic" | "data";

export const NODE_CATEGORY_LABELS: Record<NodeCategory, string> = {
  trigger: "Запуск",
  action: "Действия",
  logic: "Логика",
  data: "Данные",
};

/**
 * Поле настроек для панели параметров редактора. Форма строится по этому
 * описанию, а проверяет значение configSchema того же блока.
 */
export type ConfigField =
  | {
      key: string;
      kind: "template";
      label: string;
      hint?: string;
      placeholder?: string;
      maxLength?: number;
      multiline?: boolean;
    }
  | { key: string; kind: "json"; label: string; hint?: string };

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
  /** Поля панели параметров в порядке показа. */
  fields: readonly ConfigField[];
};
