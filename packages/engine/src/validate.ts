import {
  MAX_GRAPH_BYTES,
  jsonByteLength,
  isTriggerType,
  workflowGraphSchema,
  type GraphIssue,
  type GraphNode,
  type ValidationMode,
  type WorkflowGraph,
} from "@flowforge/contracts";
import { getNodeDescriptor } from "@flowforge/node-catalog";
import { isEngineError } from "./errors.ts";
import { listExpressions, parsePath } from "./expressions.ts";

export type ValidationResult =
  { ok: true; graph: WorkflowGraph; issues: [] } | { ok: false; graph: WorkflowGraph | null; issues: GraphIssue[] };

function zodPath(path: readonly PropertyKey[]): string {
  return path
    .map((p) => (typeof p === "number" ? `[${p}]` : `.${String(p)}`))
    .join("")
    .replace(/^\./, "");
}

/**
 * Проверка схемы (ТЗ, раздел 4.2, пункт 6).
 *
 * draft   — только формат и размер: черновик может быть незаконченным;
 * test    — полная проверка перед тестовым запуском;
 * publish — полная проверка перед публикацией версии.
 */
export function validateGraph(raw: unknown, mode: ValidationMode = "publish"): ValidationResult {
  const size = jsonByteLength(raw);
  if (size > MAX_GRAPH_BYTES) {
    return {
      ok: false,
      graph: null,
      issues: [{ code: "GRAPH_TOO_LARGE", message: `Схема занимает больше ${MAX_GRAPH_BYTES / 1024} КиБ.` }],
    };
  }

  const parsed = workflowGraphSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      graph: null,
      issues: parsed.error.issues.map((issue) => ({
        code: "GRAPH_FORMAT",
        message: issue.message,
        path: zodPath(issue.path),
      })),
    };
  }

  const graph = parsed.data;
  const issues: GraphIssue[] = [];
  const nodes = new Map<string, GraphNode>();

  for (const node of graph.nodes) {
    if (nodes.has(node.id)) {
      issues.push({ code: "DUPLICATE_NODE_ID", nodeId: node.id, message: `ID блока «${node.id}» повторяется.` });
    } else {
      nodes.set(node.id, node);
    }
  }

  const edgeIds = new Set<string>();
  const edgeKeys = new Set<string>();
  const incoming = new Map<string, number>();
  const outgoing = new Map<string, Map<string, string>>();

  for (const edge of graph.edges) {
    if (edgeIds.has(edge.id)) {
      issues.push({ code: "DUPLICATE_EDGE_ID", edgeId: edge.id, message: `ID связи «${edge.id}» повторяется.` });
      continue;
    }
    edgeIds.add(edge.id);

    const key = `${edge.from}\u0000${edge.port}\u0000${edge.to}`;
    if (edgeKeys.has(key)) {
      issues.push({ code: "DUPLICATE_EDGE", edgeId: edge.id, message: "Такая связь уже есть." });
      continue;
    }
    edgeKeys.add(key);

    if (!nodes.has(edge.from) || !nodes.has(edge.to)) {
      issues.push({ code: "EDGE_UNKNOWN_NODE", edgeId: edge.id, message: "Связь ведёт к несуществующему блоку." });
      continue;
    }
    if (edge.from === edge.to) {
      issues.push({
        code: "SELF_LOOP",
        edgeId: edge.id,
        nodeId: edge.from,
        message: "Блок не может быть связан сам с собой.",
      });
      continue;
    }

    incoming.set(edge.to, (incoming.get(edge.to) ?? 0) + 1);
    const ports = outgoing.get(edge.from) ?? new Map<string, string>();
    if (ports.has(edge.port)) {
      issues.push({
        code: "PORT_MULTIPLE",
        edgeId: edge.id,
        nodeId: edge.from,
        message: "Из одного выхода может идти только одна связь.",
      });
      continue;
    }
    ports.set(edge.port, edge.to);
    outgoing.set(edge.from, ports);
  }

  if (mode === "draft") {
    return issues.length === 0 ? { ok: true, graph, issues: [] } : { ok: false, graph, issues };
  }

  // Типы, версии и настройки блоков.
  for (const node of nodes.values()) {
    const descriptor = getNodeDescriptor(node.type, node.version);
    if (!descriptor) {
      issues.push({
        code: "NODE_VERSION",
        nodeId: node.id,
        message: `Блок «${node.type}» версии ${node.version} пока не поддерживается.`,
      });
      continue;
    }
    if (
      mode === "publish" &&
      (node.type === "telegram" || (node.type === "http" && node.config.service !== "receiver")) &&
      !node.config.credentialId
    )
      issues.push({
        code: "CONFIG_INVALID",
        nodeId: node.id,
        path: "config.credentialId",
        message: "Выберите подключение для публикации.",
      });
    const config = descriptor.configSchema.safeParse(node.config);
    if (!config.success) {
      for (const issue of config.error.issues) {
        issues.push({
          code: "CONFIG_INVALID",
          nodeId: node.id,
          path: zodPath(["config", ...issue.path]),
          message: issue.message,
        });
      }
    }
    if (node.type === "if")
      for (const port of descriptor.outputs) {
        if (!outgoing.get(node.id)?.has(port))
          issues.push({
            code: "PORT_EMPTY",
            nodeId: node.id,
            path: "ports." + port,
            message: "Соедините выход «" + descriptor.outputLabels[port] + "» с другим блоком.",
          });
      }
    for (const port of outgoing.get(node.id)?.keys() ?? []) {
      if (!descriptor.outputs.includes(port)) {
        issues.push({ code: "PORT_UNKNOWN", nodeId: node.id, message: `У блока нет выхода «${port}».` });
      }
    }
  }

  // Ровно один триггер без входов.
  const triggers = [...nodes.values()].filter((n) => isTriggerType(n.type));
  if (triggers.length === 0) {
    issues.push({ code: "NO_TRIGGER", message: "Добавьте блок запуска: вручную, webhook или расписание." });
  } else if (triggers.length > 1) {
    for (const t of triggers.slice(1)) {
      issues.push({ code: "MULTIPLE_TRIGGERS", nodeId: t.id, message: "В процессе может быть только один запуск." });
    }
  }

  for (const t of triggers) {
    if ((incoming.get(t.id) ?? 0) > 0) {
      issues.push({ code: "TRIGGER_HAS_INPUT", nodeId: t.id, message: "Блок запуска не может иметь входящих связей." });
    }
  }

  for (const [id, count] of incoming) {
    if (count > 1) {
      issues.push({ code: "INPUT_MULTIPLE", nodeId: id, message: "У блока может быть только одна входящая связь." });
    }
  }

  const trigger = triggers[0];
  if (trigger && (outgoing.get(trigger.id)?.size ?? 0) === 0) {
    issues.push({ code: "TRIGGER_WITHOUT_NEXT", nodeId: trigger.id, message: "Соедините запуск со следующим блоком." });
  }

  // Циклы: обход в глубину с цветами.
  const color = new Map<string, 1 | 2>();
  const cyclic = new Set<string>();
  const visit = (id: string): void => {
    color.set(id, 1);
    for (const next of outgoing.get(id)?.values() ?? []) {
      const c = color.get(next);
      if (c === 1) cyclic.add(next);
      else if (c === undefined) visit(next);
    }
    color.set(id, 2);
  };
  for (const id of nodes.keys()) if (!color.has(id)) visit(id);
  for (const id of cyclic) {
    issues.push({ code: "CYCLE", nodeId: id, message: "Схема содержит цикл: шаги не должны повторяться по кругу." });
  }

  // Достижимость и предки: при одном входе у блока путь от запуска единственный.
  const ancestors = new Map<string, Set<string>>();
  if (trigger) {
    const queue: string[] = [trigger.id];
    ancestors.set(trigger.id, new Set());
    while (queue.length > 0) {
      const id = queue.shift() as string;
      const own = new Set(ancestors.get(id));
      own.add(id);
      for (const next of outgoing.get(id)?.values() ?? []) {
        if (ancestors.has(next)) continue;
        ancestors.set(next, own);
        queue.push(next);
      }
    }
    for (const id of nodes.keys()) {
      if (!ancestors.has(id)) {
        issues.push({ code: "UNREACHABLE", nodeId: id, message: "Блок не связан с запуском и никогда не выполнится." });
      }
    }
  }

  // Ссылки {{steps.<id>...}} только на шаги, которые выполнятся раньше.
  for (const node of nodes.values()) {
    const descriptor = getNodeDescriptor(node.type, node.version);
    if (!descriptor) continue;
    const entries =
      node.type === "transform" && node.config.fields && typeof node.config.fields === "object"
        ? Object.entries(node.config.fields).map(([key, value]) => ["fields." + key, value] as const)
        : descriptor.templateFields.map((key) => [key, node.config[key]] as const);
    if (node.type === "http")
      for (const key of ["params", "body"]) {
        const obj = node.config[key];
        if (obj && typeof obj === "object")
          for (const [name, v] of Object.entries(obj)) entries.push([key + "." + name, v] as const);
      }
    for (const [field, value] of entries) {
      if (typeof value !== "string") continue;
      for (const expr of listExpressions(value)) {
        try {
          const segments = parsePath(expr);
          const stepId = segments[0] === "steps" ? segments[1] : undefined;
          if (typeof stepId === "string" && !ancestors.get(node.id)?.has(stepId)) {
            issues.push({
              code: "REFERENCE_INVALID",
              nodeId: node.id,
              path: `config.${field}`,
              message: `Шаг «${stepId}» не выполняется до этого блока.`,
            });
          }
        } catch (error) {
          issues.push({
            code: "REFERENCE_INVALID",
            nodeId: node.id,
            path: `config.${field}`,
            message: isEngineError(error) ? error.message : "Некорректное выражение.",
          });
        }
      }
    }
  }

  return issues.length === 0 ? { ok: true, graph, issues: [] } : { ok: false, graph, issues };
}
