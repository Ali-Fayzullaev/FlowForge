"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { idempotencyKeySchema, type ExecutionStartResult } from "@flowforge/contracts";
import { manualLogExample } from "@flowforge/engine";
import { ApiError, callApi } from "@/lib/api/server";
import { requireSession } from "@/lib/auth/session";
import { formValues, type FormState } from "@/lib/errors";
import { parseRunInput } from "@/lib/workflows/run-input";

function apiErrorState(error: unknown, values?: Record<string, string>): FormState {
  if (error instanceof ApiError) return { status: "error", message: error.message, ...(values ? { values } : {}) };
  throw error;
}

/**
 * Первый процесс из пустого кабинета: Manual → Log. Создаётся, публикуется
 * и включается теми же командами, что и любой другой процесс.
 */
export async function createExampleWorkflow(): Promise<FormState> {
  const session = await requireSession();
  let workflowId: string;
  try {
    const graph = manualLogExample();
    const created = await callApi<{ id: string; revision: number }>("/workflows", {
      workspaceId: session.workspace.id,
      name: graph.name ?? "Первый процесс",
      graph,
    });
    workflowId = created.id;
    await callApi(`/workflows/${created.id}/publish`, { expectedRevision: created.revision });
    await callApi(`/workflows/${created.id}/state`, { action: "activate" });
  } catch (error) {
    return apiErrorState(error);
  }
  revalidatePath("/dashboard");
  redirect(`/workflows/${workflowId}`);
}

const runFormSchema = z.object({
  workflowId: z.uuid(),
  idempotencyKey: idempotencyKeySchema,
  input: z.string().max(400_000),
});

/** Ручной запуск. Ключ идемпотентности создаёт форма до отправки и сохраняет при повторе. */
export async function runWorkflow(_prev: FormState, formData: FormData): Promise<FormState> {
  const values = formValues(formData);
  const parsed = runFormSchema.safeParse({
    workflowId: formData.get("workflowId"),
    idempotencyKey: formData.get("idempotencyKey"),
    input: formData.get("input") ?? "",
  });
  if (!parsed.success) return { status: "error", message: "Обновите страницу и попробуйте снова.", values };

  const input = parseRunInput(parsed.data.input);
  if (!input.ok) return { status: "error", fieldErrors: { input: input.message }, values };

  let executionId: string;
  try {
    const result = await callApi<ExecutionStartResult>(
      `/workflows/${parsed.data.workflowId}/run`,
      { input: input.value },
      { idempotencyKey: parsed.data.idempotencyKey },
    );
    executionId = result.executionId;
  } catch (error) {
    return apiErrorState(error, values);
  }
  redirect(`/executions/${executionId}`);
}

const stateFormSchema = z.object({
  workflowId: z.uuid(),
  action: z.enum(["activate", "deactivate"]),
});

export async function setWorkflowActive(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = stateFormSchema.safeParse({
    workflowId: formData.get("workflowId"),
    action: formData.get("action"),
  });
  if (!parsed.success) return { status: "error", message: "Обновите страницу и попробуйте снова." };

  try {
    await callApi(`/workflows/${parsed.data.workflowId}/state`, { action: parsed.data.action });
  } catch (error) {
    return apiErrorState(error);
  }
  revalidatePath(`/workflows/${parsed.data.workflowId}`);
  revalidatePath("/dashboard");
  return { status: "success", message: parsed.data.action === "activate" ? "Процесс включён." : "Процесс выключен." };
}
