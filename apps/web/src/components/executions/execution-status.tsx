import {
  ATTEMPT_STATUS_LABELS,
  EXECUTION_STATUS_LABELS,
  type AttemptStatus,
  type ExecutionStatus,
} from "@flowforge/contracts";
import { cn } from "@/lib/utils";

type Tone = "success" | "danger" | "info" | "warning" | "uncertain" | "muted";

const EXECUTION_TONE: Record<ExecutionStatus, Tone> = {
  queued: "muted",
  running: "info",
  waiting: "warning",
  succeeded: "success",
  failed: "danger",
  cancelled: "muted",
  uncertain: "uncertain",
};

const ATTEMPT_TONE: Record<AttemptStatus, Tone> = {
  running: "info",
  succeeded: "success",
  failed: "danger",
  interrupted: "warning",
  uncertain: "uncertain",
};

const TONE_CLASSES: Record<Tone, string> = {
  success: "bg-success/10 text-success ring-success/20",
  danger: "bg-danger/10 text-danger ring-danger/20",
  info: "bg-info/10 text-info ring-info/20",
  warning: "bg-warning/12 text-warning ring-warning/25",
  uncertain: "bg-uncertain/10 text-uncertain ring-uncertain/20",
  muted: "bg-muted text-muted-foreground ring-border",
};

const DOT_CLASSES: Record<Tone, string> = {
  success: "bg-success",
  danger: "bg-danger",
  info: "bg-info",
  warning: "bg-warning",
  uncertain: "bg-uncertain",
  muted: "bg-muted-foreground/60",
};

function StatusPill({
  tone,
  label,
  live,
  className,
}: {
  tone: Tone;
  label: string;
  live: boolean;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex h-6 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium ring-1 ring-inset",
        TONE_CLASSES[tone],
        className,
      )}
    >
      <span className="relative flex size-1.5" aria-hidden="true">
        {live ? (
          <span className={cn("absolute inset-0 animate-ping rounded-full opacity-60", DOT_CLASSES[tone])} />
        ) : null}
        <span className={cn("relative size-1.5 rounded-full", DOT_CLASSES[tone])} />
      </span>
      {label}
    </span>
  );
}

export function ExecutionStatusBadge({ status, className }: { status: ExecutionStatus; className?: string }) {
  return (
    <StatusPill
      tone={EXECUTION_TONE[status]}
      label={EXECUTION_STATUS_LABELS[status]}
      live={status === "running" || status === "queued"}
      {...(className ? { className } : {})}
    />
  );
}

export function AttemptStatusBadge({ status }: { status: AttemptStatus }) {
  return <StatusPill tone={ATTEMPT_TONE[status]} label={ATTEMPT_STATUS_LABELS[status]} live={status === "running"} />;
}

export function attemptTone(status: AttemptStatus): Tone {
  return ATTEMPT_TONE[status];
}

export { DOT_CLASSES as STATUS_DOT_CLASSES };
