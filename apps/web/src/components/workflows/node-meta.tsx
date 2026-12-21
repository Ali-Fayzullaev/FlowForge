import {
  GlobeIcon,
  SendIcon,
  CalendarClockIcon,
  WebhookIcon,
  BracesIcon,
  GitBranchIcon,
  ListFilterIcon,
  TimerIcon,
  BoxIcon,
  NotebookPenIcon,
  PlayIcon,
} from "lucide-react";
import { NODE_TYPES, type NodeType } from "@flowforge/contracts";
import { getNodeDescriptor, type NodeCategory } from "@flowforge/node-catalog";
import { cn } from "@/lib/utils";

/** Значок по имени из описания блока. Новый блок добавляет сюда свой значок. */
function Glyph({ name }: { name: string | undefined }) {
  switch (name) {
    case "Globe":
      return <GlobeIcon className="size-4" />;
    case "Send":
      return <SendIcon className="size-4" />;
    case "CalendarClock":
      return <CalendarClockIcon className="size-4" />;
    case "Webhook":
      return <WebhookIcon className="size-4" />;
    case "Braces":
      return <BracesIcon className="size-4" />;
    case "GitBranch":
      return <GitBranchIcon className="size-4" />;
    case "ListFilter":
      return <ListFilterIcon className="size-4" />;
    case "Timer":
      return <TimerIcon className="size-4" />;
    case "Play":
      return <PlayIcon className="size-4" />;
    case "NotebookPen":
      return <NotebookPenIcon className="size-4" />;
    default:
      return <BoxIcon className="size-4" />;
  }
}

const CATEGORY_CLASSES: Record<NodeCategory, string> = {
  trigger: "bg-node-trigger/12 text-node-trigger ring-node-trigger/25",
  action: "bg-node-action/12 text-node-action ring-node-action/25",
  logic: "bg-node-logic/12 text-node-logic ring-node-logic/25",
  data: "bg-node-data/12 text-node-data ring-node-data/25",
};

function descriptorFor(type: string) {
  return (NODE_TYPES as readonly string[]).includes(type) ? getNodeDescriptor(type as NodeType) : undefined;
}

export function nodeLabel(type: string): string {
  return descriptorFor(type)?.label ?? type;
}

/** Значок блока в цвете его категории. */
export function NodeIcon({ type, className }: { type: string; className?: string }) {
  const descriptor = descriptorFor(type);
  return (
    <span
      className={cn(
        "flex size-8 shrink-0 items-center justify-center rounded-lg ring-1 ring-inset",
        descriptor ? CATEGORY_CLASSES[descriptor.category] : "bg-muted text-muted-foreground ring-border",
        className,
      )}
      aria-hidden="true"
    >
      <Glyph name={descriptor?.icon} />
    </span>
  );
}
