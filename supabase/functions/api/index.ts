// Edge Function `api`: пользовательские команды (ТЗ, раздел 10.1).
//
// JWT проверяется здесь через getClaims, а не шлюзом (verify_jwt = false):
// так работают и асимметричные ключи подписи. Команды выполняют функции
// PostgreSQL api_* от service_role, передавая ID пользователя из токена;
// каждая функция сама проверяет его роль в пространстве.

import {
  emptyGraph,
  nodeIdSchema,
  idempotencyKeySchema,
  jsonObjectSchema,
  MAX_PAYLOAD_BYTES,
  jsonByteLength,
} from "@flowforge/contracts";
import { checkCredential } from "../_shared/network.ts";
import { scheduleSchema } from "@flowforge/node-catalog";
import { validateGraph } from "@flowforge/engine";
import { z } from "zod";
import {
  CORS_HEADERS,
  HttpError,
  asJson,
  bearerToken,
  errorResponse,
  fromDbError,
  json,
  readJson,
} from "../_shared/http.ts";
import { adminClient, userClient, type Db } from "../_shared/supabase.ts";

type Ctx = { req: Request; userId: string; token: string; admin: Db };
type Handler = (ctx: Ctx, params: Record<string, string>) => Promise<Response>;

const uuid = z.uuid({ error: "Некорректный ID." });

const createSchema = z.object({
  workspaceId: uuid,
  name: z.string().trim().min(1, "Введите название.").max(80, "Название — до 80 символов."),
  graph: z.unknown().optional(),
});
const publishSchema = z.object({ expectedRevision: z.number().int().positive() });
const saveSchema = z
  .object({
    expectedRevision: z.number().int().positive(),
    name: z.string().trim().min(1, "Введите название.").max(80, "Название — до 80 символов.").optional(),
    graph: z.unknown().optional(),
  })
  .refine((v) => v.name !== undefined || v.graph !== undefined, { error: "Нечего сохранять." });
const stateSchema = z.object({ action: z.enum(["activate", "deactivate", "archive", "restore"]) });
const runSchema = z.object({ input: jsonObjectSchema });

function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) {
    const issue = result.error.issues[0];
    throw new HttpError("VALIDATION_FAILED", issue?.message, [
      { code: "VALIDATION_FAILED", path: issue?.path.join("."), message: issue?.message },
    ]);
  }
  return result.data;
}

function invalidGraph(issues: ReturnType<typeof validateGraph>["issues"]): HttpError {
  return new HttpError("INVALID_GRAPH", issues[0]?.message ?? "Схема содержит ошибки.", issues);
}

const createWorkflow: Handler = async ({ req, userId, admin }) => {
  const body = parse(createSchema, await readJson(req));
  const checked = validateGraph(body.graph ?? emptyGraph(), "draft");
  if (!checked.ok) throw invalidGraph(checked.issues);

  const { data, error } = await admin.rpc("api_create_workflow", {
    p_actor_id: userId,
    p_workspace_id: body.workspaceId,
    p_name: body.name,
    p_graph: asJson(checked.graph),
  });
  if (error) throw fromDbError(error);
  return json(data, 201);
};

const publishWorkflow: Handler = async ({ req, userId, token, admin }, { id }) => {
  const workflowId = parse(uuid, id);
  const body = parse(publishSchema, await readJson(req));

  // Черновик читается от имени пользователя: RLS скрывает чужие процессы.
  const { data: wf, error: readError } = await userClient(token)
    .from("workflows")
    .select("draft_graph, revision")
    .eq("id", workflowId)
    .maybeSingle();
  if (readError) throw fromDbError(readError);
  if (!wf) throw new HttpError("NOT_FOUND");

  // Проверяется именно та ревизия, которую функция БД запишет под блокировкой.
  if (wf.revision === body.expectedRevision) {
    const checked = validateGraph(wf.draft_graph, "publish");
    if (!checked.ok) throw invalidGraph(checked.issues);
  }

  const { data, error } = await admin.rpc("api_publish_workflow", {
    p_actor_id: userId,
    p_workflow_id: workflowId,
    p_expected_revision: body.expectedRevision,
  });
  if (error) throw fromDbError(error);
  return json(data);
};

/** PATCH /workflows/:id — сохранение черновика. Незаконченная схема допустима, проверяется только формат. */
const saveDraft: Handler = async ({ req, userId, admin }, { id }) => {
  const workflowId = parse(uuid, id);
  const body = parse(saveSchema, await readJson(req));
  let graph: unknown = null;
  if (body.graph !== undefined) {
    const checked = validateGraph(body.graph, "draft");
    if (!checked.ok) throw invalidGraph(checked.issues);
    graph = checked.graph;
  }

  const { data, error } = await admin.rpc("api_save_draft", {
    p_actor_id: userId,
    p_workflow_id: workflowId,
    p_expected_revision: body.expectedRevision,
    ...(body.name !== undefined ? { p_name: body.name } : {}),
    ...(graph !== null ? { p_graph: asJson(graph) } : {}),
  });
  if (error) throw fromDbError(error);
  return json(data);
};

const setWorkflowState: Handler = async ({ req, userId, admin }, { id }) => {
  const workflowId = parse(uuid, id);
  const body = parse(stateSchema, await readJson(req));
  const { data, error } = await admin.rpc("api_set_workflow_state", {
    p_actor_id: userId,
    p_workflow_id: workflowId,
    p_action: body.action,
  });
  if (error) throw fromDbError(error);
  return json(data);
};

const runWorkflow: Handler = async ({ req, userId, admin }, { id }) => {
  const workflowId = parse(uuid, id);
  const key = parse(idempotencyKeySchema, req.headers.get("idempotency-key") ?? "");
  const body = parse(runSchema, await readJson(req));
  if (jsonByteLength(body.input) > MAX_PAYLOAD_BYTES) throw new HttpError("PAYLOAD_TOO_LARGE");

  const { data, error } = await admin.rpc("api_start_execution", {
    p_actor_id: userId,
    p_workflow_id: workflowId,
    p_input: asJson(body.input),
    p_idempotency_key: key,
  });
  if (error) throw fromDbError(error);
  return json(data, 202);
};

const testWorkflow: Handler = async ({ req, token, userId, admin }, { id }) => {
  const workflowId = parse(uuid, id);
  const key = parse(idempotencyKeySchema, req.headers.get("idempotency-key") ?? "");
  const { input, expectedRevision, nodeId, fixtures, live } = parse(
    publishSchema.extend({
      input: jsonObjectSchema,
      nodeId: nodeIdSchema.optional(),
      fixtures: z.record(nodeIdSchema, jsonObjectSchema).optional(),
      live: z.boolean().optional(),
    }),
    await readJson(req),
  );
  if (jsonByteLength(input) > MAX_PAYLOAD_BYTES || jsonByteLength(fixtures ?? {}) > MAX_PAYLOAD_BYTES)
    throw new HttpError("PAYLOAD_TOO_LARGE");
  const { data: wf, error: readError } = await userClient(token)
    .from("workflows")
    .select("draft_graph,revision")
    .eq("id", workflowId)
    .maybeSingle();
  if (readError) throw fromDbError(readError);
  if (!wf) throw new HttpError("NOT_FOUND");
  if (wf.revision === expectedRevision) {
    const checked = validateGraph(wf.draft_graph, live ? "publish" : "test");
    if (!nodeId && !checked.ok) throw invalidGraph(checked.issues);
    if (nodeId) {
      if (!checked.graph?.nodes.some((n) => n.id === nodeId)) throw new HttpError("NOT_FOUND");
      const problems = checked.issues.filter(
        (i) => i.nodeId === nodeId && ["NODE_VERSION", "CONFIG_INVALID", "REFERENCE_INVALID"].includes(i.code),
      );
      if (problems.length) throw invalidGraph(problems);
    }
  }
  const { data, error } = await admin.rpc("api_submit_execution", {
    p_actor_id: userId,
    p_workflow_id: workflowId,
    p_input: asJson(input),
    p_idempotency_key: key,
    p_request: asJson({ source: "test", expectedRevision, nodeId, fixtures, live }),
  });
  if (error) throw fromDbError(error);
  return json(data, 202);
};
const cancel: Handler = async ({ admin, userId }, { id }) => {
  const { data, error } = await admin.rpc("api_cancel_execution", {
    p_actor_id: userId,
    p_execution_id: parse(uuid, id),
  });
  if (error) throw fromDbError(error);
  return json(data);
};
const retry: Handler = async ({ req, admin, userId, token }, { id }) => {
  const retryOf = parse(uuid, id);
  parse(z.object({ confirm: z.literal(true) }), await readJson(req));
  const key = parse(idempotencyKeySchema, req.headers.get("idempotency-key") ?? "");
  const { data: ex, error: readError } = await userClient(token)
    .from("executions")
    .select("workflow_id")
    .eq("id", retryOf)
    .maybeSingle();
  if (readError) throw fromDbError(readError);
  if (!ex) throw new HttpError("NOT_FOUND");
  const { data, error } = await admin.rpc("api_submit_execution", {
    p_actor_id: userId,
    p_workflow_id: ex.workflow_id,
    p_input: {},
    p_idempotency_key: key,
    p_request: { source: "retry", retryOf },
  });
  if (error) throw fromDbError(error);
  return json({ ...(data as object), retryOf }, 202);
};
const preview: Handler = async ({ req, admin }) => {
  const config = parse(scheduleSchema, await readJson(req));
  const { data, error } = await admin.rpc("api_schedule_preview", { p_config: asJson(config) });
  if (error) throw fromDbError(error);
  return json({ dates: data });
};
const rotate: Handler = async ({ req, admin, userId }, { id }) => {
  parse(z.object({ confirm: z.literal(true) }), await readJson(req));
  const { data, error } = await admin.rpc("api_rotate_hook", { p_actor_id: userId, p_workflow_id: parse(uuid, id) });
  if (error) throw fromDbError(error);
  return json(data);
};
const credentials: Handler = async ({ admin, req, userId }, { id, op }) => {
  const common = z.object({ workspaceId: uuid });
  const secret = z
    .string()
    .min(1)
    .max(4096)
    .regex(/^[!-~]+$/);
  const name = z.string().trim().min(1).max(80);
  const body = await readJson(req);
  const action = !id ? "create" : (op ?? (req.method === "DELETE" ? "delete" : "update"));
  const payload =
    action === "create"
      ? parse(common.extend({ name, provider: z.enum(["github", "telegram"]), secret }), body)
      : action === "update"
        ? parse(
            common.extend({ name: name.optional(), secret: secret.optional(), enabled: z.boolean().optional() }),
            body,
          )
        : parse(common, body);
  if (!["create", "check", "update", "delete", "dependencies"].includes(action)) throw new HttpError("NOT_FOUND");
  const rpc = async (task: string) => {
    const { data, error } = await admin.rpc("api_credential", {
      p_actor_id: userId,
      p_workspace_id: payload.workspaceId,
      p_action: task,
      p_params: asJson({ ...payload, id: id ? parse(uuid, id) : undefined }),
    });
    if (error) throw fromDbError(error);
    return data;
  };
  const result = await rpc(action);
  if (action === "check") {
    const { provider, value } = parse(z.object({ provider: z.string(), value: z.string() }), result);
    try {
      await checkCredential(provider, value);
    } catch {
      throw new HttpError("CONFLICT", "Не удалось подтвердить подключение. Проверьте токен и доступность сервиса.");
    }
    return json(await rpc("checked"));
  }
  if (action === "delete") return new Response(null, { status: 204, headers: CORS_HEADERS });
  return json(result, action === "create" ? 201 : 200);
};
const routes: { method: string; pattern: URLPattern; handler: Handler }[] = [
  { method: "POST", pattern: new URLPattern({ pathname: "*/api/credentials" }), handler: credentials },
  { method: "POST", pattern: new URLPattern({ pathname: "*/api/credentials/:id/:op" }), handler: credentials },
  { method: "PATCH", pattern: new URLPattern({ pathname: "*/api/credentials/:id" }), handler: credentials },
  { method: "DELETE", pattern: new URLPattern({ pathname: "*/api/credentials/:id" }), handler: credentials },
  { method: "POST", pattern: new URLPattern({ pathname: "*/api/schedules/preview" }), handler: preview },
  { method: "POST", pattern: new URLPattern({ pathname: "*/api/workflows/:id/webhook/rotate" }), handler: rotate },
  { method: "POST", pattern: new URLPattern({ pathname: "*/api/workflows/:id/test" }), handler: testWorkflow },
  { method: "POST", pattern: new URLPattern({ pathname: "*/api/executions/:id/cancel" }), handler: cancel },
  { method: "POST", pattern: new URLPattern({ pathname: "*/api/executions/:id/retry" }), handler: retry },
  { method: "POST", pattern: new URLPattern({ pathname: "*/api/workflows" }), handler: createWorkflow },
  { method: "PATCH", pattern: new URLPattern({ pathname: "*/api/workflows/:id" }), handler: saveDraft },
  { method: "POST", pattern: new URLPattern({ pathname: "*/api/workflows/:id/publish" }), handler: publishWorkflow },
  { method: "POST", pattern: new URLPattern({ pathname: "*/api/workflows/:id/state" }), handler: setWorkflowState },
  { method: "POST", pattern: new URLPattern({ pathname: "*/api/workflows/:id/run" }), handler: runWorkflow },
];

Deno.serve(async (req) => {
  const requestId = crypto.randomUUID();
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS_HEADERS });

  try {
    const matches = routes.map((r) => ({ route: r, result: r.pattern.exec(req.url) })).filter((m) => m.result !== null);
    if (matches.length === 0) throw new HttpError("NOT_FOUND", "Маршрут не найден.");
    const match = matches.find((m) => m.route.method === req.method);
    if (!match) throw new HttpError("VALIDATION_FAILED", "Метод не поддерживается.");

    const token = bearerToken(req);
    if (!token) throw new HttpError("UNAUTHENTICATED");
    const admin = adminClient();
    const { data: claims, error: authError } = await admin.auth.getClaims(token);
    const userId = claims?.claims.sub;
    if (authError || !userId || claims.claims.role !== "authenticated") throw new HttpError("UNAUTHENTICATED");

    const params = Object.fromEntries(
      Object.entries(match.result?.pathname.groups ?? {}).filter((e): e is [string, string] => e[1] !== undefined),
    );
    return await match.route.handler({ req, userId, token, admin }, params);
  } catch (error) {
    if (error instanceof HttpError) return errorResponse(error, requestId);
    console.error(JSON.stringify({ requestId, error: "INTERNAL" }));
    return errorResponse(new HttpError("INTERNAL"), requestId);
  }
});
