import {
  MAX_PAYLOAD_BYTES,
  isTriggerType,
  jsonByteLength,
  type GraphNode,
  type NodeType,
  type WorkflowGraph,
} from "@flowforge/contracts";
import { matches, resolve } from "./condition.ts";
import {
  httpSchema,
  telegramSchema,
  transformSchema,
  delaySchema,
  LOG_MESSAGE_MAX,
  getNodeDescriptor,
  logConfigSchema,
} from "@flowforge/node-catalog";
import { EngineError } from "./errors.ts";
import { renderTemplate, type ExpressionScope } from "./expressions.ts";

export type StepResult = {
  /** Выход шага: становится {{input}} следующего блока и {{steps.<id>.output}}. */
  output: unknown;
  /** Выход, по которому идти дальше. */
  port: string;
  /** Подробности для истории запуска (без секретов). */
  delaySeconds?: number;
  details?: Record<string, unknown>;
};

export type StepContext = {
  node: GraphNode;
  scope: ExpressionScope;
};

type Handler = (ctx: StepContext) => Promise<StepResult> | StepResult;

/** Убирает управляющие символы (кроме перевода строки и табуляции) и обрезает текст. */
export function sanitizeText(value: string, max: number): string {
  // eslint-disable-next-line no-control-regex
  const clean = value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "");
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

function asText(value: unknown): string {
  if (typeof value === "string") return value;
  return JSON.stringify(value) ?? "null";
}

const handlers: Partial<Record<NodeType, Handler>> = {
  webhook: ({ scope }) => ({ output: scope.trigger, port: "next" }),
  schedule: ({ scope }) => ({ output: scope.trigger, port: "next" }),
  manual: ({ scope }) => ({ output: scope.trigger, port: "next" }),

  telegram: ({ node, scope }) => {
    const { chatId, text } = telegramSchema.parse(node.config);
    const message = asText(renderTemplate(text, scope));
    if (!message.trim() || message.length > 4096)
      throw new EngineError("CONFIG_INVALID", "Длина сообщения должна быть от 1 до 4096 символов.");
    return {
      port: "next",
      output: { simulated: true, chatId, text: message },
      details: { message: "Тестовое сообщение, отправки не было", simulated: true },
    };
  },
  http: ({ node, scope }) => {
    const { service, method, path, params, body } = httpSchema.parse(node.config);
    const map = (obj: Record<string, unknown>) =>
      Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, resolve(v, scope)]));
    return {
      port: "next",
      output: {
        simulated: true,
        service,
        method,
        path,
        params: map(params),
        body: method === "POST" ? map(body) : null,
      },
      details: { message: "Тестовый HTTP-запрос, отправки не было", simulated: true },
    };
  },
  transform: ({ node, scope }) => {
    const { fields } = transformSchema.parse(node.config);
    const output: Record<string, unknown> = {};
    let bytes = 0;
    for (const [key, value] of Object.entries(fields)) {
      output[key] = resolve(value, scope);
      bytes += jsonByteLength(output[key]);
      if (bytes > MAX_PAYLOAD_BYTES) throw new EngineError("OUTPUT_TOO_LARGE", "Результат шага больше 256 КиБ.");
    }
    return { output, port: "next" };
  },
  if: ({ node, scope }) => ({ output: scope.input, port: String(matches(node.config, scope)) }),
  filter: ({ node, scope }) => ({ output: scope.input, port: matches(node.config, scope) ? "pass" : "filtered" }),
  delay: ({ node, scope }) => ({
    output: scope.input,
    port: "next",
    delaySeconds: delaySchema.parse(node.config).seconds,
  }),
  log: ({ node, scope }) => {
    const config = logConfigSchema.parse(node.config);
    const message = sanitizeText(asText(renderTemplate(config.message, scope)), LOG_MESSAGE_MAX);
    return { output: scope.input, port: "next", details: { message } };
  },
};

/** Выполняет один блок. Ожидаемые ошибки — EngineError, остальное — сбой исполнителя. */
export async function executeNode(ctx: StepContext): Promise<StepResult> {
  const { node } = ctx;
  const descriptor = getNodeDescriptor(node.type, node.version);
  const handler = handlers[node.type];
  if (!descriptor || !handler) {
    throw new EngineError("NODE_UNSUPPORTED", `Блок «${node.type}» версии ${node.version} не поддерживается.`);
  }
  const config = descriptor.configSchema.safeParse(node.config);
  if (!config.success) {
    const issue = config.error.issues[0];
    throw new EngineError("CONFIG_INVALID", issue?.message ?? "Некорректные настройки блока.");
  }

  const result = await handler(ctx);
  const size = jsonByteLength(result.output);
  if (size > MAX_PAYLOAD_BYTES) {
    throw new EngineError("OUTPUT_TOO_LARGE", `Результат шага больше ${MAX_PAYLOAD_BYTES / 1024} КиБ.`);
  }
  return result;
}

export function findTrigger(graph: WorkflowGraph): GraphNode {
  const trigger = graph.nodes.find((n) => isTriggerType(n.type));
  if (!trigger) throw new EngineError("GRAPH_INVALID", "В схеме нет блока запуска.");
  return trigger;
}

export function findNode(graph: WorkflowGraph, id: string): GraphNode {
  const node = graph.nodes.find((n) => n.id === id);
  if (!node) throw new EngineError("GRAPH_INVALID", `В версии схемы нет блока «${id}».`);
  return node;
}

/** Следующий блок после выхода port, или null — процесс завершён. */
export function nextNodeId(graph: WorkflowGraph, fromId: string, port: string): string | null {
  return graph.edges.find((e) => e.from === fromId && e.port === port)?.to ?? null;
}
