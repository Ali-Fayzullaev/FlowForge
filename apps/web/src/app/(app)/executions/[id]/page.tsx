import { ChevronLeftIcon, CircleAlertIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import {
  EXECUTION_SOURCE_LABELS,
  describeExecutionError,
  isFinalStatus,
  type AttemptDetails,
  type ExecutionDetails,
} from "@flowforge/contracts";
import { PageSkeleton } from "@/components/app-shell/shell-skeleton";
import { ExecutionControls } from "@/components/executions/execution-controls";
import { AutoRefresh } from "@/components/executions/auto-refresh";
import { AttemptStatusBadge, ExecutionStatusBadge } from "@/components/executions/execution-status";
import { JsonView } from "@/components/json-view";
import { PageHeader } from "@/components/states/page-header";
import { NodeIcon, nodeLabel } from "@/components/workflows/node-meta";
import { requireSession } from "@/lib/auth/session";
import { getExecution } from "@/lib/data/workflows";
import { durationBetween, formatDateTime, formatDuration } from "@/lib/format";

export const metadata: Metadata = { title: "Запуск" };

/** /executions/[id] — состояние запуска, шаги, попытки и данные. */
export default function ExecutionPage({ params }: PageProps<"/executions/[id]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <ExecutionContent params={params} />
    </Suspense>
  );
}

async function ExecutionContent({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, session] = await Promise.all([params, requireSession()]);
  const execution = await getExecution(id);
  if (!execution) notFound();

  const timezone = session.timezone ?? session.workspace.timezone;
  const final = isFinalStatus(execution.status);
  const duration = durationBetween(execution.startedAt ?? execution.createdAt, execution.finishedAt);
  const failedAttempt = execution.attempts.findLast((a) => a.status === "failed");

  return (
    <>
      <div className="float-right">
        <AutoRefresh workspace={session.workspace.id} execution={execution.id} active={!final} />
      </div>
      <Link
        href={`/workflows/${execution.workflowId}`}
        className="mb-4 inline-flex items-center gap-1 text-[13px] text-muted-foreground transition-colors hover:text-foreground"
      >
        <ChevronLeftIcon className="size-4" aria-hidden="true" />
        {execution.workflowName}
      </Link>
      <PageHeader
        actions={session.workspace.role !== "viewer" ? <ExecutionControls execution={execution} /> : null}
        title={`Запуск ${execution.id.slice(0, 8)}`}
        description={
          <span className="inline-flex flex-wrap items-center gap-2" aria-live="polite">
            <ExecutionStatusBadge status={execution.status} />
            <span>
              {EXECUTION_SOURCE_LABELS[execution.source]}
              {execution.mode === "test" && (execution.liveTest ? " · реальная отправка" : " · без отправки")}
              {execution.versionNumber !== null ? ` · версия ${execution.versionNumber}` : ""}
            </span>
          </span>
        }
      />

      {execution.status === "uncertain" && (
        <p role="alert" className="mb-4 rounded-xl border bg-warning/10 p-4 text-sm">
          Не удалось подтвердить ответ сервиса. Перед повтором проверьте, выполнилось ли действие у получателя.
        </p>
      )}
      {execution.resumeAt && !final && (
        <p className="mb-4 rounded-xl border bg-muted p-3 text-sm">
          Продолжим в {formatDateTime(execution.resumeAt, timezone, true)}
        </p>
      )}
      {execution.retryOf && (
        <Link className="mb-4 block text-sm text-primary" href={`/executions/${execution.retryOf}`}>
          Исходный запуск · {execution.retryOf.slice(0, 8)}
        </Link>
      )}
      {execution.outcome === "filtered" && (
        <p className="mb-4 text-sm text-muted-foreground">Отфильтровано · условие не выполнено</p>
      )}
      <dl className="grid gap-3 sm:grid-cols-3">
        <Fact label="Создан" value={formatDateTime(execution.createdAt, timezone, true)} />
        <Fact
          label="Окончание"
          value={execution.finishedAt ? formatDateTime(execution.finishedAt, timezone, true) : "Ещё выполняется"}
        />
        <Fact label="Длительность" value={duration === null ? "—" : formatDuration(duration)} />
      </dl>

      {execution.status === "failed" ? (
        <div role="alert" className="mt-6 flex gap-3 rounded-xl border border-danger/25 bg-danger/6 p-4">
          <CircleAlertIcon className="mt-0.5 size-5 shrink-0 text-danger" aria-hidden="true" />
          <div className="min-w-0 text-sm">
            <p className="font-medium text-danger">{describeExecutionError(execution.errorCode)}</p>
            {failedAttempt?.errorMessage ? (
              <p className="mt-1 text-foreground/80">
                Шаг «{stepName(execution, failedAttempt)}»: {failedAttempt.errorMessage}
              </p>
            ) : null}
          </div>
        </div>
      ) : null}

      <section aria-label="Снимок схемы" className="mt-6 rounded-xl border bg-card p-4">
        <h2 className="mb-3 text-sm font-medium">
          Снимок схемы · {new Set(execution.attempts.map((a) => a.nodeId)).size} из {execution.nodes.length} блоков
        </h2>
        <div className="flex flex-wrap gap-2">
          {execution.nodes.map((n) => {
            const step = execution.attempts.findLast((a) => a.nodeId === n.id);
            const outgoing = execution.edges?.filter((e) => e.from === n.id);
            return (
              <div
                key={n.id}
                className={
                  "min-w-32 max-w-full rounded-lg border p-3 text-xs " +
                  (step ? "border-primary/30 bg-primary/5" : "border-dashed text-muted-foreground")
                }
              >
                <p className="mb-1 font-medium break-all">
                  {step ? step.seq + " · " : ""}
                  {n.name ?? nodeLabel(n.type)}
                </p>
                {outgoing?.map((e) => (
                  <p key={e.port} className={step?.port === e.port ? "text-primary" : "text-muted-foreground"}>
                    {e.port === "true" ? "Да" : e.port === "false" ? "Нет" : ""} →{" "}
                    {execution.nodes.find((next) => next.id === e.to)?.name ?? e.to}
                  </p>
                ))}
                {!step && <p className="mt-1">{final ? "Пропущен" : "Не начат"}</p>}
              </div>
            );
          })}
        </div>
      </section>
      <section aria-labelledby="steps-title" className="mt-8">
        <h2 id="steps-title" className="mb-3 text-sm font-medium text-muted-foreground">
          Шаги
        </h2>
        {execution.attempts.length > 0 ? (
          <ol className="grid gap-3">
            {execution.attempts.map((attempt) => (
              <li key={attempt.id}>
                <AttemptCard execution={execution} attempt={attempt} />
              </li>
            ))}
          </ol>
        ) : (
          <p className="rounded-xl border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">
            {final
              ? "Запуск завершён до первого шага."
              : "Запуск в очереди. Первый шаг начнётся через несколько секунд."}
          </p>
        )}
      </section>

      <section aria-labelledby="trigger-title" className="mt-8">
        <h2 id="trigger-title" className="mb-3 text-sm font-medium text-muted-foreground">
          Входные данные запуска
        </h2>
        {execution.trigger !== null ? (
          <>
            <JsonView value={execution.trigger} />
            {session.workspace.role !== "viewer" && (
              <Link
                className="mt-3 inline-block text-sm text-primary"
                href={`/workflows/${execution.workflowId}?testFrom=${execution.id}`}
              >
                Проверить черновик с этим входом →
              </Link>
            )}
          </>
        ) : (
          <p className="text-sm text-muted-foreground">
            Не сохранены: истёк срок хранения или в пространстве включён режим «Только метаданные».
          </p>
        )}
      </section>
    </>
  );
}

function stepName(execution: ExecutionDetails, attempt: AttemptDetails): string {
  const node = execution.nodes.find((n) => n.id === attempt.nodeId);
  return node?.name ?? nodeLabel(attempt.nodeType);
}

function AttemptCard({ execution, attempt }: { execution: ExecutionDetails; attempt: AttemptDetails }) {
  const duration = durationBetween(attempt.startedAt, attempt.finishedAt);
  const message = typeof attempt.note?.message === "string" ? attempt.note.message : null;
  const hasData = attempt.input !== undefined && attempt.input !== null;

  return (
    <article className="animate-rise rounded-xl border bg-card p-4">
      <header className="flex flex-wrap items-center gap-3">
        <NodeIcon type={attempt.nodeType} />
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-sm font-medium">{stepName(execution, attempt)}</h3>
          <p className="text-[13px] text-muted-foreground">
            {nodeLabel(attempt.nodeType)}
            {attempt.attemptNo > 1 ? ` · попытка ${attempt.attemptNo}` : ""}
            {duration !== null ? ` · ${formatDuration(duration)}` : ""}
          </p>
        </div>
        {attempt.nodeType === "if" && attempt.port && (
          <span className="rounded-full bg-muted px-3 py-1 text-sm">
            Ветка «{attempt.port === "true" ? "Да" : "Нет"}»
          </span>
        )}
        <AttemptStatusBadge status={attempt.status} />
      </header>

      {message ? <p className="mt-3 rounded-lg bg-muted/60 px-3 py-2 text-sm break-words">{message}</p> : null}
      {attempt.errorMessage ? (
        <p className="mt-3 rounded-lg border border-danger/20 bg-danger/6 px-3 py-2 text-sm text-danger">
          {attempt.errorMessage}
          {attempt.errorPath ? <span className="ml-1 font-mono text-xs opacity-80">({attempt.errorPath})</span> : null}
        </p>
      ) : null}

      {hasData ? (
        <details className="group mt-3">
          <summary className="cursor-pointer text-[13px] text-muted-foreground transition-colors select-none hover:text-foreground">
            Данные шага
          </summary>
          <div className="mt-3 grid gap-3 md:grid-cols-2">
            <div>
              <p className="mb-1.5 text-xs font-medium text-muted-foreground">Вход</p>
              <JsonView value={attempt.input} />
            </div>
            <div>
              <p className="mb-1.5 text-xs font-medium text-muted-foreground">Результат</p>
              <JsonView value={attempt.output ?? null} />
            </div>
          </div>
        </details>
      ) : null}
    </article>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border bg-card p-4">
      <dt className="text-[13px] text-muted-foreground">{label}</dt>
      <dd className="mt-1.5 text-[15px] font-medium tabular-nums">{value}</dd>
    </div>
  );
}
