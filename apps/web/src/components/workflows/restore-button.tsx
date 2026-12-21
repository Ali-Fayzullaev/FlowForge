"use client";

import { ArchiveRestoreIcon } from "lucide-react";
import { useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { changeWorkflowState } from "@/lib/actions/editor";

export function RestoreButton({ workflowId }: { workflowId: string }) {
  const [pending, startTransition] = useTransition();
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          const result = await changeWorkflowState(workflowId, "restore");
          if (result.ok) toast.success("Процесс восстановлен");
          else toast.error(result.message);
        })
      }
    >
      <ArchiveRestoreIcon aria-hidden="true" />
      {pending ? "Восстанавливаем…" : "Восстановить"}
    </Button>
  );
}
