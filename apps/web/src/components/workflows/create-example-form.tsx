"use client";

import { SparklesIcon } from "lucide-react";
import { useActionState } from "react";
import { FormMessage } from "@/components/forms/form-message";
import { SubmitButton } from "@/components/forms/submit-button";
import { createExampleWorkflow } from "@/lib/actions/workflows";
import { initialFormState } from "@/lib/errors";

export function CreateExampleForm() {
  const [state, action] = useActionState(createExampleWorkflow, initialFormState);
  return (
    <form action={action} className="flex flex-col items-center gap-3">
      <SubmitButton pendingLabel="Создаём процесс…">
        <SparklesIcon aria-hidden="true" />
        Создать первый процесс
      </SubmitButton>
      <FormMessage state={state} />
    </form>
  );
}
