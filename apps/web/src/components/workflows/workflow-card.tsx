import { ChevronRightIcon } from "lucide-react";
import Link from "next/link";
import type { WorkflowSummary } from "@/lib/data/workflows";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";

const TRIGGER_LABELS: Record<string, string> = {
  manual: "Запуск вручную",
  webhook: "Webhook",
  schedule: "Расписание",
};

export function WorkflowStateBadge({ isActive, published }: { isActive: boolean; published: boolean }) {
  const label = isActive ? "Включён" : published ? "Выключен" : "Черновик";
  return (
    <span
      className={cn(
        "inline-flex h-6 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium ring-1 ring-inset",
        isActive ? "bg-success/10 text-success ring-success/20" : "bg-muted text-muted-foreground ring-border",
      )}
    >
      <span className={cn("size-1.5 rounded-full", isActive ? "bg-success" : "bg-muted-foreground/60")} />
      {label}
    </span>
  );
}

export function WorkflowCard({ workflow, timezone }: { workflow: WorkflowSummary; timezone: string }) {
  return (
    <Link
      href={`/workflows/${workflow.id}`}
      className="group flex animate-rise items-center gap-4 rounded-xl border bg-card p-4 transition-colors outline-none hover:border-foreground/15 hover:bg-muted/30 focus-visible:ring-[3px] focus-visible:ring-ring/50"
    >
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className="truncate font-medium">{workflow.name}</p>
          <WorkflowStateBadge isActive={workflow.isActive} published={workflow.versionNumber !== null} />
        </div>
        <p className="mt-1 truncate text-[13px] text-muted-foreground">
          {workflow.triggerType ? TRIGGER_LABELS[workflow.triggerType] : "Не опубликован"}
          {workflow.versionNumber !== null ? ` · версия ${workflow.versionNumber}` : ""}
          {` · изменён ${formatDateTime(workflow.updatedAt, timezone)}`}
        </p>
      </div>
      <ChevronRightIcon
        className="size-4 text-muted-foreground/60 transition-transform group-hover:translate-x-0.5"
        aria-hidden="true"
      />
    </Link>
  );
}

export { TRIGGER_LABELS };
