"use client";

import { CircleAlertIcon, CircleCheckIcon, XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useEditor } from "@/lib/editor/context";

/** Список замечаний проверки. Щелчок по замечанию показывает блок на холсте. */
export function IssuesPanel({ onClose, onFocusNode }: { onClose: () => void; onFocusNode: (nodeId: string) => void }) {
  const issues = useEditor((s) => s.issues);
  const nodes = useEditor((s) => s.nodes);
  const nodeName = (id: string) => {
    const node = nodes.find((n) => n.id === id);
    return node?.data.name ?? id;
  };

  return (
    <section
      aria-label="Проверка схемы"
      className="absolute bottom-4 left-1/2 z-10 w-[min(560px,calc(100%-2rem))] -translate-x-1/2 animate-rise rounded-xl border bg-popover text-popover-foreground shadow-lg"
    >
      <header className="flex items-center gap-2 border-b px-4 py-2.5">
        {issues.length === 0 ? (
          <CircleCheckIcon className="size-4 text-success" aria-hidden="true" />
        ) : (
          <CircleAlertIcon className="size-4 text-destructive" aria-hidden="true" />
        )}
        <h2 className="flex-1 text-sm font-medium">
          {issues.length === 0 ? "Ошибок нет — схему можно опубликовать" : `Замечаний: ${issues.length}`}
        </h2>
        <Button type="button" variant="ghost" size="icon-sm" onClick={onClose} aria-label="Закрыть проверку">
          <XIcon aria-hidden="true" />
        </Button>
      </header>
      {issues.length > 0 ? (
        <ul className="max-h-56 overflow-y-auto p-1.5">
          {issues.map((issue, index) => (
            <li key={`${issue.code}-${issue.nodeId ?? issue.edgeId ?? ""}-${index}`}>
              {issue.nodeId ? (
                <button
                  type="button"
                  onClick={() => onFocusNode(issue.nodeId as string)}
                  className="flex w-full items-baseline gap-2 rounded-md px-2.5 py-1.5 text-left text-[13px] outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50"
                >
                  <span className="shrink-0 font-medium">{nodeName(issue.nodeId)}</span>
                  <span className="text-muted-foreground">{issue.message}</span>
                </button>
              ) : (
                <p className="px-2.5 py-1.5 text-[13px] text-muted-foreground">{issue.message}</p>
              )}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
