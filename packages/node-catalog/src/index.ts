import type { NodeType } from "@flowforge/contracts";
import {
  httpNode,
  telegramNode,
  scheduleNode,
  webhookNode,
  ifNode,
  filterNode,
  transformNode,
  delayNode,
} from "./logic.ts";
export * from "./logic.ts";
import { logNode } from "./log.ts";
import { manualNode } from "./manual.ts";
import type { NodeDescriptor } from "./types.ts";

export { NODE_CATEGORY_LABELS, type ConfigField, type NodeCategory, type NodeDescriptor } from "./types.ts";
export { manualConfigSchema, manualNode, type ManualConfig } from "./manual.ts";
export { LOG_MESSAGE_MAX, logConfigSchema, logNode, type LogConfig } from "./log.ts";

/**
 * Реализованные типы блоков. Тип появляется здесь вместе с исполнителем
 * и тестами — интерфейс не показывает блоки, которые не умеют работать.
 */
export const NODE_CATALOG: Partial<Record<NodeType, NodeDescriptor<never>>> = {
  schedule: scheduleNode as NodeDescriptor<never>,
  webhook: webhookNode as NodeDescriptor<never>,
  http: httpNode as NodeDescriptor<never>,
  telegram: telegramNode as NodeDescriptor<never>,
  manual: manualNode as NodeDescriptor<never>,
  transform: transformNode as NodeDescriptor<never>,
  if: ifNode as NodeDescriptor<never>,
  filter: filterNode as NodeDescriptor<never>,
  delay: delayNode as NodeDescriptor<never>,
  log: logNode as NodeDescriptor<never>,
};

export function getNodeDescriptor(type: NodeType, version?: number): NodeDescriptor | undefined {
  const descriptor = NODE_CATALOG[type] as NodeDescriptor | undefined;
  if (!descriptor) return undefined;
  if (version !== undefined && descriptor.version !== version) return undefined;
  return descriptor;
}

export function listNodeDescriptors(): NodeDescriptor[] {
  return Object.values(NODE_CATALOG) as NodeDescriptor[];
}
