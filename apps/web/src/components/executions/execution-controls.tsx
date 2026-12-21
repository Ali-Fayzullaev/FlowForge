"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { isFinalStatus, type ExecutionDetails } from "@flowforge/contracts";
import { Button } from "@/components/ui/button";
import { controlExecution } from "@/lib/actions/editor";
export function ExecutionControls({ execution: e }: { execution: ExecutionDetails }) {
  const router = useRouter();
  const [busy, begin] = useTransition();
  const [key, setKey] = useState("");
  const retry = isFinalStatus(e.status);
  function submit() {
    if (retry && !window.confirm("Повторить запуск по исходной схеме? Внешние действия могут выполниться повторно."))
      return;
    const request = key || crypto.randomUUID();
    setKey(request);
    begin(async () => {
      try {
        const response = await controlExecution(e.id, retry, request);
        if (!response.ok) return void toast.error(response.message);
        if (response.data.executionId) router.push(`/executions/${response.data.executionId}`);
        else router.refresh();
      } catch {
        toast.error("Не удалось получить ответ. Повторите запрос.");
      }
    });
  }
  return (
    <Button
      size="sm"
      variant="outline"
      disabled={busy || (retry ? e.trigger == null : e.cancelRequested)}
      onClick={submit}
    >
      {retry
        ? e.trigger == null
          ? "Нет данных для повтора"
          : "Повторить запуск"
        : e.cancelRequested
          ? "Отменяем…"
          : "Отменить запуск"}
    </Button>
  );
}
