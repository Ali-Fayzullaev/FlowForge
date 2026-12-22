import "server-only";
import {
  executionDetailsSchema,
  workflowGraphSchema,
  type ExecutionDetails,
  type ExecutionSource,
  type ExecutionStatus,
  type WorkflowGraph,
} from "@flowforge/contracts";
import { createClient } from "@/lib/supabase/server";

export type WorkflowSummary = {
  id: string;
  name: string;
  isActive: boolean;
  triggerType: string | null;
  versionNumber: number | null;
  updatedAt: string;
  revision: number;
  archivedAt: string | null;
  /** Черновик изменён после последней публикации. */
  hasDraftChanges: boolean;
};

export type ExecutionRow = {
  id: string;
  workflowId: string;
  workflowName: string;
  status: ExecutionStatus;
  source: ExecutionSource;
  errorCode: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
};

export type WorkflowView = WorkflowSummary & {
  /** Опубликованная схема, а если публикаций не было — черновик. */
  graph: WorkflowGraph | null;
  /** Черновик для редактора. */
  draftGraph: WorkflowGraph | null;
};

function failure(what: string, cause: unknown): Error {
  return new Error(`Не удалось загрузить ${what}.`, { cause });
}

const SUMMARY_COLUMNS =
  "id, name, is_active, trigger_type, updated_at, revision, archived_at, version:workflow_versions!workflows_published_version_fk(number, draft_revision)";

type SummaryRow = {
  id: string;
  name: string;
  is_active: boolean;
  trigger_type: string | null;
  updated_at: string;
  revision: number;
  archived_at: string | null;
  version: { number: number; draft_revision: number } | null;
};

function toSummary(w: SummaryRow): WorkflowSummary {
  return {
    id: w.id,
    name: w.name,
    isActive: w.is_active,
    triggerType: w.trigger_type,
    versionNumber: w.version?.number ?? null,
    updatedAt: w.updated_at,
    revision: w.revision,
    archivedAt: w.archived_at,
    hasDraftChanges: w.version ? w.version.draft_revision !== w.revision : true,
  };
}

export const WORKFLOW_LIST_LIMIT = 200;

/** Процессы пространства, свежие сверху. archived — архив вместо рабочих. Доступ ограничивает RLS. */
export async function listWorkflows(
  workspaceId: string,
  { archived = false, limit = WORKFLOW_LIST_LIMIT }: { archived?: boolean; limit?: number } = {},
): Promise<WorkflowSummary[]> {
  const supabase = await createClient();
  const base = supabase.from("workflows").select(SUMMARY_COLUMNS).eq("workspace_id", workspaceId);
  const { data, error } = await (archived ? base.not("archived_at", "is", null) : base.is("archived_at", null))
    .order("updated_at", { ascending: false })
    .limit(limit);
  if (error) throw failure("процессы", error);
  return (data as SummaryRow[]).map(toSummary);
}

export async function listExecutions(
  workspaceId: string,
  {
    workflowId,
    status,
    source,
    from,
    to,
    before,
    id,
    limit = 10,
  }: {
    workflowId?: string | undefined;
    status?: ExecutionStatus | undefined;
    source?: ExecutionSource | undefined;
    from?: string | undefined;
    to?: string | undefined;
    before?: string | undefined;
    id?: string | undefined;
    limit?: number;
  } = {},
): Promise<ExecutionRow[]> {
  const supabase = await createClient();
  let query = supabase
    .from("executions")
    .select(
      "id, workflow_id, status, source, error_code, created_at, started_at, finished_at, workflow:workflows(name)",
    )
    .eq("workspace_id", workspaceId)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(limit);
  if (workflowId) query = query.eq("workflow_id", workflowId);

  if (status) query = query.eq("status", status);
  if (source) query = query.eq("source", source);
  if (from) query = query.gte("created_at", from);
  if (to) query = query.lt("created_at", to);
  if (before && id) query = query.or("created_at.lt." + before + ",and(created_at.eq." + before + ",id.lt." + id + ")");
  const { data, error } = await query;
  if (error) throw failure("запуски", error);
  return data.map((e) => ({
    id: e.id,
    workflowId: e.workflow_id,
    workflowName: e.workflow?.name ?? "Процесс",
    status: e.status,
    source: e.source,
    errorCode: e.error_code,
    createdAt: e.created_at,
    startedAt: e.started_at,
    finishedAt: e.finished_at,
  }));
}

/** Процесс со схемой опубликованной версии или null, если он недоступен. */
export async function getWorkflow(id: string): Promise<WorkflowView | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("workflows")
    .select(
      "id, name, is_active, trigger_type, updated_at, revision, archived_at, draft_graph, version:workflow_versions!workflows_published_version_fk(number, draft_revision, graph)",
    )
    .eq("id", id)
    .maybeSingle();
  if (error) {
    if (error.code === "22P02") return null;
    throw failure("процесс", error);
  }
  if (!data) return null;

  const draft = workflowGraphSchema.safeParse(data.draft_graph);
  const published = data.version ? workflowGraphSchema.safeParse(data.version.graph) : null;
  const draftGraph = draft.success ? draft.data : null;
  return {
    ...toSummary(data),
    graph: published ? (published.success ? published.data : null) : draftGraph,
    draftGraph,
  };
}

/** Детали запуска через get_execution_details: функция сама проверяет членство и срок хранения. */
export async function getExecution(id: string): Promise<ExecutionDetails | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("get_execution_details", { p_execution_id: id });
  if (error) {
    if (error.message === "NOT_FOUND" || error.code === "22P02") return null;
    throw failure("запуск", error);
  }
  return executionDetailsSchema.parse(data);
}
