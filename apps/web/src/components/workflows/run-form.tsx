"use client";

import { PlayIcon, RotateCcwIcon } from "lucide-react";
import { useActionState, useRef, useState } from "react";
import { FormField } from "@/components/forms/form-field";
import { FormMessage } from "@/components/forms/form-message";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useHydrated } from "@/hooks/use-hydrated";
import { runWorkflow } from "@/lib/actions/workflows";
import { initialFormState } from "@/lib/errors";

/**
 * Форма ручного запуска. Ключ идемпотентности создаётся при первой отправке
 * и сохраняется при повторе после ошибки сети; изменение входа даёт новый ключ.
 * Поле управляемое: значение не теряется после ответа сервера с ошибкой.
 */
export function RunForm({ workflowId, sample, disabled }: { workflowId: string; sample: string; disabled: boolean }) {
  const [state, formAction] = useActionState(runWorkflow, initialFormState);
  const [input, setInput] = useState(sample);
  const keyRef = useRef<string | null>(null);
  const hydrated = useHydrated();

  function submit(formData: FormData) {
    keyRef.current ??= crypto.randomUUID();
    formData.set("idempotencyKey", keyRef.current);
    formAction(formData);
  }

  function change(value: string) {
    setInput(value);
    keyRef.current = null;
  }

  return (
    <form action={submit} className="grid gap-4" noValidate>
      <input type="hidden" name="workflowId" value={workflowId} />
      <FormField
        label="Входные данные (JSON)"
        hint="Блоки получают их как {{trigger…}} и {{input…}}."
        error={state.fieldErrors?.input}
      >
        {(field) => (
          <Textarea
            {...field}
            name="input"
            rows={8}
            spellCheck={false}
            value={input}
            onChange={(event) => change(event.target.value)}
            className="font-mono text-xs leading-relaxed"
          />
        )}
      </FormField>
      <FormMessage state={state} />
      <div className="flex flex-wrap items-center gap-2">
        <SubmitButton pendingLabel="Запускаем…" disabled={disabled || !hydrated}>
          <PlayIcon aria-hidden="true" />
          Запустить
        </SubmitButton>
        <Button type="button" variant="ghost" disabled={input === sample} onClick={() => change(sample)}>
          <RotateCcwIcon aria-hidden="true" />
          Вернуть пример
        </Button>
      </div>
    </form>
  );
}
