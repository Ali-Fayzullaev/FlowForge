"use client";

import { Handle, Position, type NodeProps } from "@xyflow/react";
import { CircleAlertIcon } from "lucide-react";
import { memo } from "react";
import { isTriggerType } from "@flowforge/contracts";
import { getNodeDescriptor } from "@flowforge/node-catalog";
import { NodeIcon, nodeLabel } from "@/components/workflows/node-meta";
import { useEditor } from "@/lib/editor/context";
import type { FlowNode } from "@/lib/editor/convert";
import { cn } from "@/lib/utils";

/** Первое текстовое поле настроек — краткое содержание блока на холсте. */
function preview(node: FlowNode["data"]): string | null {
  const descriptor = getNodeDescriptor(node.type, node.version);
  const field = descriptor?.fields.find((f) => f.kind === "template");
  const value = field ? node.config[field.key] : undefined;
  return typeof value === "string" && value.trim() ? value : null;
}

function FlowNodeView({ id, data, selected }: NodeProps<FlowNode>) {
  const descriptor = getNodeDescriptor(data.type, data.version);
  const issueCount = useEditor((s) => s.issues.filter((i) => i.nodeId === id).length);
  const outputs = descriptor?.outputs ?? ["next"];
  const summary = preview(data);

  return (
    <div
      className={cn(
        "w-60 rounded-xl border bg-card text-card-foreground shadow-xs transition-[box-shadow,border-color]",
        selected ? "border-primary ring-2 ring-primary/25" : "hover:border-foreground/20",
        issueCount > 0 && !selected && "border-destructive/60",
      )}
      data-testid={`node-${id}`}
    >
      {isTriggerType(data.type) ? null : (
        <Handle
          type="target"
          position={Position.Left}
          className="!size-3 !border-2 !border-background !bg-muted-foreground"
          aria-label="Вход"
        />
      )}
      <div className="flex items-start gap-2.5 p-3">
        <NodeIcon type={data.type} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm leading-5 font-medium">{data.name ?? nodeLabel(data.type)}</p>
          <p className="truncate text-xs text-muted-foreground">
            {data.name ? `${nodeLabel(data.type)} · ` : null}
            <span className="font-mono">{id}</span>
          </p>
        </div>
        {issueCount > 0 ? (
          <span className="mt-0.5 text-destructive" title={`Замечаний: ${issueCount}`}>
            <CircleAlertIcon className="size-4" aria-hidden="true" />
            <span className="sr-only">Замечаний: {issueCount}</span>
          </span>
        ) : null}
      </div>
      {summary ? (
        <p className="mx-3 mb-3 line-clamp-2 rounded-md bg-muted/60 px-2 py-1 font-mono text-[11px] break-words text-foreground/80">
          {summary}
        </p>
      ) : null}
      {outputs.map((port, index) => (
        <Handle
          key={port}
          id={port}
          type="source"
          position={Position.Right}
          style={outputs.length > 1 ? { top: `${((index + 1) * 100) / (outputs.length + 1)}%` } : undefined}
          className="!size-3 !border-2 !border-background !bg-primary"
          aria-label={descriptor?.outputLabels[port] ?? port}
        />
      ))}
    </div>
  );
}

export const FlowNodeComponent = memo(FlowNodeView);
