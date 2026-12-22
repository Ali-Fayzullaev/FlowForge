import { Suspense } from "react";
import Link from "next/link";
import { z } from "zod";
import { ArrowRightIcon, ListFilterIcon, HistoryIcon } from "lucide-react";
import {
  EXECUTION_SOURCE_LABELS,
  EXECUTION_STATUS_LABELS,
  EXECUTION_SOURCES,
  EXECUTION_STATUSES,
} from "@flowforge/contracts";
import { PageSkeleton } from "@/components/app-shell/shell-skeleton";
import { PageHeader } from "@/components/states/page-header";
import { EmptyState } from "@/components/states/empty-state";
import { ExecutionList } from "@/components/executions/execution-list";
import { AutoRefresh } from "@/components/executions/auto-refresh";
import { Button } from "@/components/ui/button";
import { requireSession } from "@/lib/auth/session";
import { listExecutions, listWorkflows } from "@/lib/data/workflows";

export const metadata = { title: "Журнал запусков" };
type Params = Promise<Record<string, string | string[] | undefined>>;
export default function HistoryPage({ searchParams }: { searchParams: Params }) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <History params={searchParams} />
    </Suspense>
  );
}
const schema = z
  .object({
    workflowId: z.uuid().optional(),
    status: z.enum(EXECUTION_STATUSES).optional(),
    source: z.enum(EXECUTION_SOURCES).optional(),
    from: z.iso.date().optional(),
    to: z.iso.date().optional(),
    before: z.iso.datetime({ offset: true }).optional(),
    id: z.uuid().optional(),
  })
  .refine((q) => (!q.from || !q.to || q.from <= q.to) && !!q.before === !!q.id);

// First instant of the local date, accounting for DST and non-integer offsets.
function midnight(date: string, zone: string, next = false) {
  const center = Date.parse(date) + (next ? 86400000 : 0);
  const target = new Date(center).toISOString().slice(0, 10);
  const fmt = new Intl.DateTimeFormat("sv-SE", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" });
  let lo = center - 86400000,
    hi = center + 86400000;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (fmt.format(mid) < target) lo = mid + 1;
    else hi = mid;
  }
  return new Date(lo).toISOString();
}
async function History({ params }: { params: Params }) {
  const [{ workspace, timezone }, raw] = await Promise.all([requireSession(), params]);
  const parsed = schema.safeParse(Object.fromEntries(Object.entries(raw).filter(([, v]) => v !== "")));
  const q = parsed.data ?? {};
  const zone = timezone ?? workspace.timezone;
  const [workflows, archived, rows] = await Promise.all([
    listWorkflows(workspace.id),
    listWorkflows(workspace.id, { archived: true }),
    listExecutions(workspace.id, {
      ...q,
      from: q.from ? midnight(q.from, zone) : undefined,
      to: q.to ? midnight(q.to, zone, true) : undefined,
      limit: 26,
    }),
  ]);
  const page = rows.slice(0, 25);
  const last = page.at(-1);
  const base = new URLSearchParams(
    Object.entries(q).filter(([k]) => !["id", "before"].includes(k)) as [string, string][],
  );
  const next = new URLSearchParams(base);
  if (last) {
    next.set("before", last.createdAt);
    next.set("id", last.id);
  }
  const field = "h-9 w-full min-w-0 rounded-lg border bg-background px-2 text-sm font-normal text-foreground";
  return (
    <>
      <PageHeader
        title="Журнал запусков"
        description={"Время за выбранные дни · " + zone}
        actions={<AutoRefresh workspace={workspace.id} />}
      />
      <form
        key={base.toString()}
        action="/executions"
        className="mb-6 grid grid-cols-2 items-end gap-3 rounded-xl border bg-card p-4 text-xs font-medium text-muted-foreground md:grid-cols-3 xl:grid-cols-[1.5fr_1fr_1fr_1fr_1fr_auto]"
      >
        <label className="col-span-2 grid min-w-0 gap-2 md:col-span-1">
          Процесс
          <select className={field} name="workflowId" defaultValue={q.workflowId}>
            <option value="">Все процессы</option>
            {[...workflows, ...archived].map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
                {w.archivedAt ? " · архив" : ""}
              </option>
            ))}
          </select>
        </label>
        <label className="grid min-w-0 gap-2">
          Статус
          <select className={field} name="status" defaultValue={q.status}>
            <option value="">Все статусы</option>
            {EXECUTION_STATUSES.map((s) => (
              <option key={s} value={s}>
                {EXECUTION_STATUS_LABELS[s]}
              </option>
            ))}
          </select>
        </label>
        <label className="grid min-w-0 gap-2">
          Источник
          <select className={field} name="source" defaultValue={q.source}>
            <option value="">Все источники</option>
            {EXECUTION_SOURCES.map((s) => (
              <option key={s} value={s}>
                {EXECUTION_SOURCE_LABELS[s]}
              </option>
            ))}
          </select>
        </label>
        <label className="grid min-w-0 gap-2">
          С даты
          <input className={field} type="date" name="from" defaultValue={q.from} />
        </label>
        <label className="grid min-w-0 gap-2">
          По дату
          <input className={field} type="date" name="to" defaultValue={q.to} />
        </label>
        <Button type="submit">
          <ListFilterIcon />
          Применить
        </Button>
      </form>
      {!parsed.success && (
        <p role="alert" className="mb-3 text-sm text-danger">
          Проверьте параметры фильтра и порядок дат. Показаны все запуски.
        </p>
      )}
      <div className="mb-3 flex justify-between text-sm">
        <span className="font-medium">{q.before ? "Более ранние запуски" : "Последние запуски"}</span>
        <Link href="/executions" className="text-primary">
          Сбросить фильтры
        </Link>
      </div>
      {page.length ? (
        <ExecutionList executions={page} timezone={zone} />
      ) : (
        <EmptyState
          icon={HistoryIcon}
          title="Нет запусков"
          description="Измените фильтры или запустите процесс."
          action={
            <Link href="/workflows" className="text-sm text-primary">
              К процессам
            </Link>
          }
        />
      )}
      <div className="mt-4 flex items-center justify-between text-sm text-primary">
        {q.before && <Link href={`/executions?${base}`}>К началу</Link>}
        {rows.length > 25 && (
          <Link className="ml-auto inline-flex items-center gap-2" href={`/executions?${next}`}>
            Следующие 25 <ArrowRightIcon className="size-4" />
          </Link>
        )}
      </div>
    </>
  );
}
