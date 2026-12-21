import { ChevronRightIcon } from "lucide-react";
import Link from "next/link";
import { EXECUTION_SOURCE_LABELS, describeExecutionError } from "@flowforge/contracts";
import { ExecutionStatusBadge } from "@/components/executions/execution-status";
import type { ExecutionRow } from "@/lib/data/workflows";
import { durationBetween, formatDateTime, formatDuration } from "@/lib/format";

/** Список запусков: статус, процесс, источник, время и длительность. */
export function ExecutionList({
  executions,
  timezone,
  showWorkflow = true,
}: {
  executions: ExecutionRow[];
  timezone: string;
  showWorkflow?: boolean;
}) {
  return (
    <ul className="divide-y overflow-hidden rounded-xl border bg-card">
      {executions.map((e) => {
        const duration = durationBetween(e.startedAt ?? e.createdAt, e.finishedAt);
        const error = describeExecutionError(e.errorCode);
        return (
          <li key={e.id}>
            <Link
              href={`/executions/${e.id}`}
              className="group flex items-center gap-3 px-4 py-3 transition-colors outline-none hover:bg-muted/50 focus-visible:bg-muted/60"
            >
              <div className="w-40 shrink-0 max-sm:w-auto">
                <ExecutionStatusBadge status={e.status} />
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">
                  {showWorkflow ? e.workflowName : `Запуск ${e.id.slice(0, 8)}`}
                </p>
                <p className="truncate text-[13px] text-muted-foreground">
                  {EXECUTION_SOURCE_LABELS[e.source]}
                  {error ? <span className="text-danger"> · {error}</span> : null}
                </p>
              </div>
              <div className="hidden text-right text-[13px] text-muted-foreground tabular-nums sm:block">
                <p>{formatDateTime(e.createdAt, timezone, true)}</p>
                <p>{duration === null ? "—" : formatDuration(duration)}</p>
              </div>
              <ChevronRightIcon
                className="size-4 text-muted-foreground/60 transition-transform group-hover:translate-x-0.5"
                aria-hidden="true"
              />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
