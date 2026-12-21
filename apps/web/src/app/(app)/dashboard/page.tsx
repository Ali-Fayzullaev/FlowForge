import { ActivityIcon, ArchiveIcon, Clock3Icon, GlobeIcon, PlayIcon, WorkflowIcon } from "lucide-react";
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
  const [workflows, executions] = await Promise.all([
    listWorkflows(workspace.id),
    listExecutions(workspace.id, { limit: 8 }),
  ]);
  const active = workflows.filter((w) => w.isActive).length;

  return (
    <>
      <PageHeader
        title={`${greeting(new Date(), timezone)}, ${session.displayName ?? "коллега"}`}
        description={`Пространство «${workspace.name}»`}
      />

      <section aria-label="Сводка пространства" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Fact icon={WorkflowIcon} label="Процессы" value={`${workflows.length}, включено ${active}`} />
        <Fact
          icon={ActivityIcon}
          label="Последний запуск"
          value={executions[0] ? statusWord(executions[0].status) : "Ещё не было"}
        />
        <Fact
          icon={GlobeIcon}
          label="Часовой пояс"
          value={workspace.timezone.replaceAll("_", " ").replace("/", " / ")}
        />
        <Fact
          icon={workspace.storePayloads ? Clock3Icon : ArchiveIcon}
          label="История запусков"
          value={`${workspace.retentionDays} ${pluralDays(workspace.retentionDays)}${workspace.storePayloads ? "" : ", без содержимого"}`}
        />
      </section>

      {workflows.length === 0 ? (
        <EmptyState
          className="mt-6"
          icon={WorkflowIcon}
          title="Процессов пока нет"
          description="Начните с готового примера: ручной запуск передаёт данные блоку «Журнал». Процесс сразу опубликуется и включится — его можно запустить и посмотреть каждый шаг."
          action={<CreateExampleForm />}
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
              Последние запуски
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

function statusWord(status: string) {
  return status === "succeeded" ? "Успешно" : status === "failed" ? "С ошибкой" : "Выполняется";
}

function Fact({ icon: Icon, label, value }: { icon: typeof GlobeIcon; label: string; value: string }) {
  return (
    <div className="animate-rise rounded-xl border bg-card p-4">
      <div className="flex items-center gap-2 text-[13px] text-muted-foreground">
        <Icon className="size-4" aria-hidden="true" />
        {label}
      </div>
      <p className="mt-2 truncate text-[15px] font-medium">{value}</p>
    </div>
  );
}

function pluralDays(n: number) {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return "день";
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return "дня";
  return "дней";
}
