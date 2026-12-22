import { ActivityIcon, CircleAlertIcon, ChartNoAxesCombinedIcon, PlayIcon, WorkflowIcon } from "lucide-react";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { AutoRefresh } from "@/components/executions/auto-refresh";
import { WorkflowCreateActions } from "@/components/workflows/workflow-create-actions";
import { formatDateTime } from "@/lib/format";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/app-shell/shell-skeleton";
import { ExecutionList } from "@/components/executions/execution-list";
import { EmptyState } from "@/components/states/empty-state";
import { PageHeader } from "@/components/states/page-header";
import { CreateExampleForm } from "@/components/workflows/create-example-form";
import { WorkflowCard } from "@/components/workflows/workflow-card";
import { requireSession } from "@/lib/auth/session";
import { listExecutions, listWorkflows } from "@/lib/data/workflows";
import { greeting } from "@/lib/format";

export const metadata: Metadata = { title: "Обзор" };

/** /dashboard — процессы пространства и последние запуски. */
export default function DashboardPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <DashboardContent />
    </Suspense>
  );
}

async function DashboardContent() {
  const session = await requireSession();
  const { workspace } = session;
  const timezone = session.timezone ?? workspace.timezone;
  const client = await createClient();
  const [workflows, executions, summary] = await Promise.all([
    listWorkflows(workspace.id),
    listExecutions(workspace.id),
    client.rpc("dashboard_stats", { p_workspace_id: workspace.id }),
  ]);
  if (summary.error) throw new Error("Не удалось загрузить статистику.", { cause: summary.error });
  const stats = z
    .object({
      runs: z.number(),
      failed: z.number(),
      uncertain: z.number(),
      rate: z.number().nullable(),
      age: z.number().nullable(),
      scheduler: z.string().nullable(),
      queued: z.number(),
      waiting: z.number(),
    })
    .parse(summary.data);
  const active = workflows.filter((w) => w.isActive).length;

  return (
    <>
      <PageHeader
        actions={workspace.role !== "viewer" ? <WorkflowCreateActions /> : null}
        title={`${greeting(new Date(), timezone)}, ${session.displayName ?? "коллега"}`}
        description={`Пространство «${workspace.name}»`}
      />

      <section aria-label="Сводка пространства" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Fact icon={WorkflowIcon} label="Включено процессов" value={active + " из " + workflows.length} />
        <Fact icon={ActivityIcon} label="Запусков за сутки" value={String(stats.runs)} />
        <Fact icon={CircleAlertIcon} label="Ошибок за сутки" value={String(stats.failed)} />
        <Fact
          icon={ChartNoAxesCombinedIcon}
          label="Успешных за сутки"
          value={stats.rate === null ? "Нет данных" : stats.rate.toLocaleString("ru") + " %"}
        />
      </section>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-muted/30 px-4 py-3 text-xs text-muted-foreground">
        <span>
          В очереди · {stats.queued} {stats.age != null && " (до " + stats.age + " с)"}　 На паузе · {stats.waiting}　
          Неизвестный результат · {stats.uncertain}
        </span>
        {workspace.role === "owner" && (
          <span>Планировщик · {stats.scheduler ? formatDateTime(stats.scheduler, timezone, true) : "нет отметки"}</span>
        )}
        <AutoRefresh workspace={workspace.id} />
      </div>
      {(stats.age ?? 0) > 60 && (
        <details open className="mt-3 rounded-xl border border-warning/40 bg-warning/5 p-4 text-sm">
          <summary className="cursor-pointer font-medium">Очередь ждёт дольше минуты. Открыть диагностику</summary>
          <p className="my-2">
            Проверьте статус runner и последние результаты заданий Cron в Supabase. Убедитесь, что функция доступна из
            базы.
          </p>
          <Link className="text-primary" href="/executions?status=queued">
            Показать очередь
          </Link>
        </details>
      )}

      {workflows.length === 0 ? (
        <EmptyState
          className="mt-6"
          icon={WorkflowIcon}
          title="Процессов пока нет"
          description="Начните с готового примера: ручной запуск передаёт данные блоку «Журнал». Процесс сразу опубликуется и включится — его можно запустить и посмотреть каждый шаг."
          action={workspace.role === "viewer" ? null : <CreateExampleForm />}
        />
      ) : (
        <div className="mt-8 grid gap-8 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
          <section aria-labelledby="workflows-title">
            <h2 id="workflows-title" className="mb-3 text-sm font-medium text-muted-foreground">
              Процессы
            </h2>
            <div className="grid gap-3">
              {workflows.map((w) => (
                <WorkflowCard key={w.id} workflow={w} timezone={timezone} />
              ))}
            </div>
          </section>

          <section aria-labelledby="runs-title">
            <h2 id="runs-title" className="mb-3 text-sm font-medium text-muted-foreground">
              Последние запуски{" "}
              <Link className="float-right text-primary" href="/executions">
                Весь журнал →
              </Link>
            </h2>
            {executions.length > 0 ? (
              <ExecutionList executions={executions} timezone={timezone} />
            ) : (
              <EmptyState
                icon={PlayIcon}
                title="Запусков ещё не было"
                description={
                  <>
                    Откройте процесс и нажмите «Запустить» —{" "}
                    <Link className="underline underline-offset-4" href={`/workflows/${workflows[0]?.id}`}>
                      например, «{workflows[0]?.name}»
                    </Link>
                    .
                  </>
                }
              />
            )}
          </section>
        </div>
      )}
    </>
  );
}

function Fact({ icon: Icon, label, value }: { icon: typeof ActivityIcon; label: string; value: string }) {
  return (
    <div className="animate-rise rounded-xl border bg-card p-4">
      <div className="flex items-center gap-2 text-[13px] text-muted-foreground">
        <Icon className="size-4" aria-hidden="true" />
        {label}
      </div>
      <p className="mt-2 truncate text-2xl font-semibold tracking-tight tabular-nums">{value}</p>
    </div>
  );
}
