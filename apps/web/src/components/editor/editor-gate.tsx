"use client";

import type { ComponentProps } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { useMediaQuery } from "@/hooks/use-media-query";
import { WorkflowEditor } from "./workflow-editor";

/** Редактор монтируется только на экранах от 1024 px; на узких — обзор только для чтения (ТЗ 4.1). */
export function EditorGate(props: ComponentProps<typeof WorkflowEditor>) {
  const desktop = useMediaQuery("(min-width: 1024px)");
  return desktop ? <WorkflowEditor {...props} /> : <EditorSkeleton />;
}

export function EditorSkeleton() {
  return (
    <div className="flex h-full flex-col" aria-busy="true" aria-label="Загрузка редактора">
      <div className="flex h-14 items-center gap-3 border-b px-3">
        <Skeleton className="h-7 w-24" />
        <Skeleton className="h-7 w-48" />
        <Skeleton className="ml-auto h-7 w-32" />
      </div>
      <div className="flex flex-1">
        <div className="w-64 space-y-2 border-r bg-sidebar p-3">
          <Skeleton className="h-8 w-full" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
        <div className="flex-1" />
        <div className="w-80 border-l bg-sidebar" />
      </div>
    </div>
  );
}
