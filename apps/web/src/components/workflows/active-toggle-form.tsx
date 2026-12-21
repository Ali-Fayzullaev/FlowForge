"use client";

import { PauseIcon, PowerIcon } from "lucide-react";
import { useActionState, useEffect } from "react";
import { toast } from "sonner";
import { SubmitButton } from "@/components/forms/submit-button";
import { setWorkflowActive } from "@/lib/actions/workflows";
import { initialFormState } from "@/lib/errors";

export function ActiveToggleForm({ workflowId, isActive }: { workflowId: string; isActive: boolean }) {
  const [state, action] = useActionState(setWorkflowActive, initialFormState);

  useEffect(() => {
    if (state.status === "success" && state.message) toast.success(state.message);
    if (state.status === "error" && state.message) toast.error(state.message);
  }, [state]);

  return (
    <form action={action}>
      <input type="hidden" name="workflowId" value={workflowId} />
      <input type="hidden" name="action" value={isActive ? "deactivate" : "activate"} />
      <SubmitButton variant="outline" pendingLabel={isActive ? "Выключаем…" : "Включаем…"}>
        {isActive ? <PauseIcon aria-hidden="true" /> : <PowerIcon aria-hidden="true" />}
        {isActive ? "Выключить" : "Включить"}
      </SubmitButton>
    </form>
  );
}
