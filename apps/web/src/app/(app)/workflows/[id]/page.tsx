import { ArchiveIcon, ArrowDownIcon, ChevronLeftIcon, HistoryIcon, MonitorIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import type { GraphNode } from "@flowforge/contracts";
import { PageSkeleton } from "@/components/app-shell/shell-skeleton";
import { EditorGate, EditorSkeleton } from "@/components/editor/editor-gate";
import { Alert, AlertAction, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { ExecutionList } from "@/components/executions/execution-list";
import { EmptyState } from "@/components/states/empty-state";
import { PageHeader } from "@/components/states/page-header";
import { ActiveToggleForm } from "@/components/workflows/active-toggle-form";
import { NodeIcon, nodeLabel } from "@/components/workflows/node-meta";
import { RestoreButton } from "@/components/workflows/restore-button";
import { RunForm } from "@/components/workflows/run-form";
import { TRIGGER_LABELS, WorkflowStateBadge } from "@/components/workflows/workflow-card";
import { requireSession } from "@/lib/auth/session";
import { getWorkflow, listExecutions } from "@/lib/data/workflows";
import { orderedNodes, sampleInput } from "@/lib/workflows/graph-view";

export const metadata: Metadata = { title: "Процесс" };

/**
 * /workflows/[id] — визуальный редактор на экранах от 1024 px. На узких экранах,
 * для наблюдателя и для архивного процесса — обзор шагов, запуск и история.
 */
export default function WorkflowPage({ params }: PageProps<"/workflows/[id]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <WorkflowContent params={params} />
    </Suspense>
  );
}

async function WorkflowContent({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, session] = await Promise.all([params, requireSession()]);
  const workflow = await getWorkflow(id);
  if (!workflow) notFound();

  const timezone = session.timezone ?? session.workspace.timezone;
  const executions = await listExecutions(session.workspace.id, { workflowId: workflow.id, limit: 10 });
  const nodes = workflow.graph ? orderedNodes(workflow.graph) : [];
  const canEdit = session.workspace.role !== "viewer";
  const isManual = workflow.triggerType === "manual";
  const archived = workflow.archivedAt !== null;
  const editable = canEdit && !archived && workflow.draftGraph !== null;
  const runSample = JSON.stringify(workflow.graph ? sampleInput(workflow.graph) : {}, null, 2);

  return (
    <>
      {editable && workflow.draftGraph ? (
        <div className="fixed inset-y-0 right-0 left-60 z-20 hidden flex-col bg-background lg:flex">
          <Suspense fallback={<EditorSkeleton />}>
            <EditorGate
              workflow={{
                id: workflow.id,
                name: workflow.name,
                revision: workflow.revision,
                graph: workflow.draftGraph,
                versionNumber: workflow.versionNumber,
                isActive: workflow.isActive,
                triggerType: workflow.triggerType,
                hasDraftChanges: workflow.hasDraftChanges,
                runSample,
              }}
            />
          </Suspense>
        </div>
      ) : null}
      <div className={editable ? "lg:hidden" : undefined}>
        <Link
          href="/workflows"
          className="mb-4 inline-flex items-center gap-1 text-[13px] text-muted-foreground transition-colors hover:text-foreground"
        >
          <ChevronLeftIcon className="size-4" aria-hidden="true" />
          Процессы
        </Link>
        {archived ? (
          <Alert className="mb-6">
            <ArchiveIcon aria-hidden="true" />
            <AlertTitle>Процесс в архиве</AlertTitle>
            <AlertDescription>
              Он не запускается и не редактируется. Восстановите его, чтобы продолжить работу.
            </AlertDescription>
            {canEdit ? (
              <AlertAction>
                <RestoreButton workflowId={workflow.id} />
              </AlertAction>
            ) : null}
          </Alert>
        ) : editable ? (
          <Alert className="mb-6">
            <MonitorIcon aria-hidden="true" />
            <AlertTitle>Редактор открывается на широком экране</AlertTitle>
            <AlertDescription>
              Схему можно менять на экране шириной от 1024 px. Здесь — шаги, запуск и история.
            </AlertDescription>
          </Alert>
        ) : null}
        <PageHeader
          title={workflow.name}
          description={
            <span className="inline-flex flex-wrap items-center gap-2">
              <WorkflowStateBadge isActive={workflow.isActive} published={workflow.versionNumber !== null} />
              <span>
                {workflow.triggerType ? TRIGGER_LABELS[workflow.triggerType] : "Не опубликован"}
                {workflow.versionNumber !== null ? ` · версия ${workflow.versionNumber}` : ""}
              </span>
            </span>
          }
          actions={
            canEdit && !archived && workflow.versionNumber !== null ? (
              <ActiveToggleForm workflowId={workflow.id} isActive={workflow.isActive} />
            ) : null
          }
        />

        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
          <section aria-labelledby="steps-title" className="rounded-xl border bg-card p-5">
            <h2 id="steps-title" className="text-sm font-semibold">
              Шаги
            </h2>
            <p className="mt-1 text-[13px] text-muted-foreground">Опубликованная версия выполняется сверху вниз.</p>
            <ol className="mt-5 grid gap-1">
              {nodes.map((node, index) => (
                <li key={node.id}>
                  {index > 0 ? (
                    <ArrowDownIcon className="mx-auto my-1 size-4 text-muted-foreground/50" aria-hidden="true" />
                  ) : null}
                  <StepCard node={node} />
                </li>
              ))}
            </ol>
          </section>

          <section aria-labelledby="run-title" className="rounded-xl border bg-card p-5">
            <h2 id="run-title" className="text-sm font-semibold">
              Запустить вручную
            </h2>
            <p className="mt-1 mb-5 text-[13px] text-muted-foreground">
              {!isManual
                ? "Этот процесс запускается не вручную."
                : workflow.isActive
                  ? "Запуск выполнится на сервере: вкладку можно закрыть, результат сохранится в истории."
                  : "Процесс выключен. Включите его, чтобы запускать."}
            </p>
            {canEdit ? (
              <RunForm
                workflowId={workflow.id}
                sample={runSample}
                disabled={!workflow.isActive || !isManual || archived}
              />
            ) : (
              <p className="text-[13px] text-muted-foreground">Запускать процессы может редактор или владелец.</p>
            )}
          </section>
        </div>

        <section aria-labelledby="history-title" className="mt-8">
          <h2 id="history-title" className="mb-3 text-sm font-medium text-muted-foreground">
            Запуски процесса
          </h2>
          {executions.length > 0 ? (
            <ExecutionList executions={executions} timezone={timezone} showWorkflow={false} />
          ) : (
            <EmptyState
              icon={HistoryIcon}
              title="Запусков ещё не было"
              description="Отправьте пример данных формой выше — запуск появится здесь."
            />
          )}
        </section>
      </div>
    </>
  );
}

function StepCard({ node }: { node: GraphNode }) {
  const message = typeof node.config.message === "string" ? node.config.message : null;
  return (
    <div className="flex items-start gap-3 rounded-lg border bg-background/60 p-3">
      <NodeIcon type={node.type} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{node.name ?? nodeLabel(node.type)}</p>
        <p className="truncate text-[13px] text-muted-foreground">
          {nodeLabel(node.type)} · <span className="font-mono text-xs">{node.id}</span>
        </p>
        {message ? (
          <p className="mt-2 rounded-md bg-muted/60 px-2 py-1 font-mono text-xs break-words text-foreground/80">
            {message}
          </p>
        ) : null}
      </div>
    </div>
  );
}
