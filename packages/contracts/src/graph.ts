import { z } from "zod";

/**
 * Формат схемы процесса (ТЗ, раздел 6). Один и тот же контракт проверяет
 * импорт в браузере, сохранение черновика и публикацию на сервере.
 */

export const GRAPH_SCHEMA_VERSION = 1;
export const MAX_NODES = 50;
export const MAX_GRAPH_BYTES = 512 * 1024;

export const NODE_TYPES = [
  "manual",
  "webhook",
  "schedule",
  "transform",
  "if",
  "filter",
  "delay",
  "http",
  "telegram",
  "log",
] as const;
export type NodeType = (typeof NODE_TYPES)[number];

export const TRIGGER_TYPES = ["manual", "webhook", "schedule"] as const satisfies readonly NodeType[];
export type TriggerType = (typeof TRIGGER_TYPES)[number];

export function isTriggerType(type: string): type is TriggerType {
  return (TRIGGER_TYPES as readonly string[]).includes(type);
}

/** ID блока: латиница, цифры, «_» и «-», начинается с буквы. Используется в {{steps.<id>...}}. */
export const nodeIdSchema = z
  .string()
  .regex(
    /^[A-Za-z][A-Za-z0-9_-]{0,39}$/,
    "ID блока: латиница, цифры, «_» или «-», начинается с буквы, до 40 символов.",
  );

export const edgeIdSchema = z.string().min(1).max(64);

const positionSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
});

export const graphNodeSchema = z.object({
  id: nodeIdSchema,
  type: z.enum(NODE_TYPES, { error: "Неизвестный тип блока." }),
  version: z.number().int().positive(),
  name: z.string().trim().max(80).optional(),
  position: positionSchema,
  config: z.record(z.string(), z.unknown()).default({}),
});
export type GraphNode = z.infer<typeof graphNodeSchema>;

export const graphEdgeSchema = z.object({
  id: edgeIdSchema,
  from: nodeIdSchema,
  port: z.string().min(1).max(32),
  to: nodeIdSchema,
});
export type GraphEdge = z.infer<typeof graphEdgeSchema>;

export const workflowGraphSchema = z.object({
  schemaVersion: z.literal(GRAPH_SCHEMA_VERSION, { error: "Поддерживается только schemaVersion 1." }),
  name: z.string().trim().max(80).optional(),
  nodes: z.array(graphNodeSchema).max(MAX_NODES, `В схеме может быть не больше ${MAX_NODES} блоков.`),
  edges: z.array(graphEdgeSchema).max(MAX_NODES * 2),
});
export type WorkflowGraph = z.infer<typeof workflowGraphSchema>;

export function emptyGraph(): WorkflowGraph {
  return { schemaVersion: GRAPH_SCHEMA_VERSION, nodes: [], edges: [] };
}

/** Проблема проверки схемы (ТЗ, раздел 4.2, пункт 6). */
export type GraphIssue = {
  code: GraphIssueCode;
  message: string;
  nodeId?: string;
  edgeId?: string;
  path?: string;
};

export const GRAPH_ISSUE_CODES = [
  "GRAPH_FORMAT",
  "GRAPH_TOO_LARGE",
  "NO_TRIGGER",
  "MULTIPLE_TRIGGERS",
  "DUPLICATE_NODE_ID",
  "DUPLICATE_EDGE_ID",
  "DUPLICATE_EDGE",
  "EDGE_UNKNOWN_NODE",
  "SELF_LOOP",
  "CYCLE",
  "PORT_UNKNOWN",
  "PORT_EMPTY",
  "PORT_MULTIPLE",
  "INPUT_MULTIPLE",
  "TRIGGER_HAS_INPUT",
  "TRIGGER_WITHOUT_NEXT",
  "UNREACHABLE",
  "NODE_VERSION",
  "CONFIG_INVALID",
  "REFERENCE_INVALID",
] as const;
export type GraphIssueCode = (typeof GRAPH_ISSUE_CODES)[number];

export type ValidationMode = "draft" | "test" | "publish";
