"use server";

import { revalidatePath } from "next/cache";
import { emptyGraph, type GraphIssue, type WorkflowGraph } from "@flowforge/contracts";
import { parseImportedGraph } from "@flowforge/engine";
import { ApiError, callApi } from "@/lib/api/server";
import { requireSession } from "@/lib/auth/session";
import { getWorkflow } from "@/lib/data/workflows";

/** Итог команды редактора. Ошибки API возвращаются значением, а не исключением. */
export type ActionResult<T> =
  { ok: true; data: T } | { ok: false; code: string; message: string; issues?: GraphIssue[] };

async function run<T>(fn: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (error) {
    if (error instanceof ApiError) {
      return {
        ok: false,
        code: error.code,
        message: error.message,
        ...(error.issues.length > 0 ? { issues: error.issues as GraphIssue[] } : {}),
      };
    }
    throw error;
  }
}

export type SaveResult = { revision: number; updatedAt: string; changed: boolean };

/** Сохранение черновика с ожидаемой ревизией. Конфликт вкладок — код REVISION_CONFLICT. */
export async function saveDraft(input: {
  workflowId: string;
  expectedRevision: number;
  name?: string;
  graph?: WorkflowGraph;
}): Promise<ActionResult<SaveResult>> {
  return run(() =>
    callApi<SaveResult>(
      `/workflows/${input.workflowId}`,
      {
        expectedRevision: input.expectedRevision,
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.graph !== undefined ? { graph: input.graph } : {}),
      },
      { method: "PATCH" },
    ),
  );
}

export type HookInfo = { publicId?: string; secret?: string };
export type PublishResult = HookInfo & { versionId: string; number: number; active: boolean; duplicate: boolean };

export async function publishWorkflow(workflowId: string, expectedRevision: number) {
  const result = await run(() => callApi<PublishResult>(`/workflows/${workflowId}/publish`, { expectedRevision }));
  if (result.ok) revalidatePath(`/workflows/${workflowId}`);
  return result;
}

export type StateAction = "activate" | "deactivate" | "archive" | "restore";
export type StateResult = HookInfo & { id: string; isActive: boolean; archivedAt: string | null };

export async function changeWorkflowState(workflowId: string, action: StateAction) {
  const result = await run(() => callApi<StateResult>(`/workflows/${workflowId}/state`, { action }));
  if (result.ok) {
    revalidatePath("/workflows");
    revalidatePath(`/workflows/${workflowId}`);
    revalidatePath("/dashboard");
  }
  return result;
}

export type CreateResult = { id: string; revision: number };

async function create(name: string, graph: WorkflowGraph): Promise<ActionResult<CreateResult>> {
  const session = await requireSession();
  const result = await run(() =>
    callApi<CreateResult>("/workflows", { workspaceId: session.workspace.id, name, graph }),
  );
  if (result.ok) revalidatePath("/workflows");
  return result;
}

function copyName(name: string): string {
  const suffix = " (копия)";
  return `${name.slice(0, 80 - suffix.length)}${suffix}`;
}

/** Новый пустой черновик. */
export async function createBlankWorkflow() {
  return create("Новый процесс", emptyGraph());
}

/** Копия схемы отдельным выключенным черновиком: «Сохранить мою копию» и копирование из списка. */
export async function createWorkflowCopy(name: string, graph: WorkflowGraph) {
  return create(copyName(name), graph);
}

/** Импорт JSON создаёт новый выключенный черновик (ТЗ, раздел 4.1). */
export async function importWorkflow(fileText: string, fileName: string) {
  if (fileText.length > 600_000) {
    return { ok: false, code: "PAYLOAD_TOO_LARGE", message: "Файл больше 512 КиБ." } as const;
  }
  const parsed = parseImportedGraph(fileText);
  if (!parsed.ok) return { ok: false, code: "INVALID_GRAPH", message: parsed.message, issues: parsed.issues } as const;
  const name = (parsed.name?.trim() || fileName.replace(/\.json$/i, "").trim() || "Импортированный процесс").slice(
    0,
    80,
  );
  return create(name, parsed.graph);
}

export async function renameWorkflow(workflowId: string, expectedRevision: number, name: string) {
  const result = await saveDraft({ workflowId, expectedRevision, name });
  if (result.ok) revalidatePath("/workflows");
  return result;
}

export type DraftSnapshot = { name: string; revision: number; graph: WorkflowGraph };

/** Свежий черновик для «Загрузить свежую версию» после конфликта вкладок. Чтение идёт через RLS. */
export async function loadDraft(workflowId: string): Promise<ActionResult<DraftSnapshot>> {
  await requireSession();
  const workflow = await getWorkflow(workflowId);
  if (!workflow?.draftGraph) return { ok: false, code: "NOT_FOUND", message: "Процесс недоступен." };
  return { ok: true, data: { name: workflow.name, revision: workflow.revision, graph: workflow.draftGraph } };
}

/** Копия сохранённого черновика из списка процессов. */
export async function duplicateWorkflow(workflowId: string): Promise<ActionResult<CreateResult>> {
  await requireSession();
  const workflow = await getWorkflow(workflowId);
  if (!workflow?.draftGraph) return { ok: false, code: "NOT_FOUND", message: "Процесс недоступен." };
  return createWorkflowCopy(workflow.name, workflow.draftGraph);
}

export async function testDraft(
  workflowId: string,
  expectedRevision: number,
  input: Record<string, unknown>,
  nodeId: string | undefined,
  fixtures: Record<string, unknown>,
  idempotencyKey: string,
  live: boolean,
) {
  return run(() =>
    callApi<{ executionId: string }>(
      ("/workflows/" + workflowId + "/test") as `/${string}`,
      { expectedRevision, input, nodeId, fixtures, live },
      { idempotencyKey },
    ),
  );
}
export async function controlExecution(id: string, retry: boolean, idempotencyKey: string) {
  return run(() =>
    callApi<{ executionId?: string }>(
      ("/executions/" + id + (retry ? "/retry" : "/cancel")) as `/${string}`,
      { confirm: true },
      { idempotencyKey },
    ),
  );
}

export async function previewSchedule(config: Record<string, unknown>) {
  return run(() => callApi<{ dates: string[] }>("/schedules/preview", config));
}
export async function rotateHook(id: string) {
  return run(() => callApi<HookInfo>(`/workflows/${id}/webhook/rotate`, { confirm: true }));
}

export async function credentialAction(
  action: "create" | "update" | "check" | "dependencies" | "delete",
  id: string,
  params: { name?: string; provider?: string; secret?: string; enabled?: boolean } = {},
) {
  const session = await requireSession();
  if (action !== "create" && !/^[a-f0-9-]{36}$/.test(id))
    return { ok: false, code: "INVALID_ID", message: "Проверьте подключение." } as const;
  const path =
    action === "create"
      ? "/credentials"
      : "/credentials/" + id + (action === "check" || action === "dependencies" ? "/" + action : "");
  const result = await run(() =>
    callApi<{ workflows?: string[] } | null>(
      path as `/${string}`,
      { ...params, workspaceId: session.workspace.id },
      { method: action === "update" ? "PATCH" : action === "delete" ? "DELETE" : "POST" },
    ),
  );
  if (result.ok && action !== "dependencies") revalidatePath("/credentials");
  return result;
}
