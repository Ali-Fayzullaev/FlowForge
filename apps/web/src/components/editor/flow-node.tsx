"use client";

import { Handle, Position, type NodeProps } from "@xyflow/react";
import { CircleAlertIcon } from "lucide-react";
import { TestContext } from "./test-panel";
import { memo, useContext } from "react";
import { isTriggerType } from "@flowforge/contracts";
import { getNodeDescriptor } from "@flowforge/node-catalog";
import { NodeIcon, nodeLabel } from "@/components/workflows/node-meta";
import { useEditor } from "@/lib/editor/context";
import type { FlowNode } from "@/lib/editor/convert";
import { cn } from "@/lib/utils";

/** Первое текстовое поле настроек — краткое содержание блока на холсте. */
function preview(node: FlowNode["data"]): string | null {
  const c = node.config;
  if (node.type === "transform") return Object.keys(c.fields ?? {}).join("  ·  ");
  if (node.type === "delay") return String(c.seconds ?? "—") + " с";
  if (node.type === "if" || node.type === "filter") {
    const op =
      (
        {
          eq: "=",
          neq: "≠",
          gte: "≥",
          gt: ">",
          lte: "≤",
          lt: "<",
          contains: "содержит",
          exists: "существует",
        } as Record<string, string>
      )[String(c.operator)] ?? "?";
    return [
      String(c.left).replace(/^\{\{(?:input\.|steps\.[\w-]+\.output\.)|\}\}$/g, ""),
      op,
      c.operator === "exists" ? "" : String(c.right),
    ].join(" ");
  }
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
  const { result } = useContext(TestContext);
  const attempt = result?.attempts.findLast((a) => a.nodeId === id);
  const waiting = result?.status === "waiting" && result.currentNodeId === id;

  return (
    <div
      className={cn(
        "relative w-60 rounded-2xl border bg-card text-card-foreground shadow-[0_3px_12px_-5px_#17255424] transition-[box-shadow,border-color]",
        selected ? "border-primary ring-2 ring-primary/25" : "hover:border-foreground/20",
        attempt?.status === "succeeded" && !selected && "border-success/60",
        attempt?.errorCode && "border-danger",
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
      <div className={cn("flex items-start gap-2.5 p-3", data.type === "if" && "pr-12")}>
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
        <p
          style={data.type === "if" ? { marginRight: 48 } : undefined}
          className="mx-3 mb-3 line-clamp-2 rounded-md bg-muted/60 px-2 py-1 font-mono text-[11px] break-words text-foreground/80"
        >
          {summary}
        </p>
      ) : null}
      {attempt && (
        <span
          className={cn(
            "absolute -top-5 left-3 rounded-full border bg-card px-2 py-0.5 text-xs font-semibold",
            attempt.errorCode ? "text-danger" : "text-success",
          )}
        >
          {waiting
            ? "Ожидание"
            : (attempt.errorCode ??
              (attempt.status === "running" ? "В работе" : attempt.port === "filtered" ? "Отфильтровано" : "✓ Готово"))}
        </span>
      )}
      {outputs.map((port, index) => (
        <Handle
          key={port}
          id={port}
          type="source"
          position={Position.Right}
          style={outputs.length > 1 ? { top: `${((index + 1) * 100) / (outputs.length + 1)}%` } : undefined}
          className={cn(
            "!size-3 !border-2 !border-background",
            port === "true" ? "!bg-emerald-500" : port === "false" ? "!bg-orange-500" : "!bg-primary",
          )}
          aria-label={descriptor?.outputLabels[port] ?? port}
        />
      ))}
      {data.type === "if" && (
        <div className="absolute top-0 right-2 flex h-full flex-col justify-evenly text-[11px] font-semibold">
          <span className="rounded-md bg-emerald-100 px-1.5 py-0.5 text-emerald-800">Да</span>
          <span className="rounded-md bg-orange-100 px-1.5 py-0.5 text-orange-800">Нет</span>
        </div>
      )}
    </div>
  );
}

export const FlowNodeComponent = memo(FlowNodeView);
