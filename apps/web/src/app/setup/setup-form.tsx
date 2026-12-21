"use client";

import { useActionState, useState } from "react";
import { FormField } from "@/components/forms/form-field";
import { FormMessage } from "@/components/forms/form-message";
import { SubmitButton } from "@/components/forms/submit-button";
import { TimezonePicker, type TimezoneOption } from "@/components/forms/timezone-picker";
import { Input } from "@/components/ui/input";
import { completeSetup } from "@/lib/actions/settings";
import { initialFormState } from "@/lib/errors";

export function SetupForm({ timezones, defaultName }: { timezones: TimezoneOption[]; defaultName: string }) {
  const [state, action] = useActionState(completeSetup, initialFormState);
  // Часовой пояс браузера — разумное значение по умолчанию.
  const [browserZone] = useState(() => {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return timezones.some((t) => t.name === zone) ? zone : "UTC";
  });

  return (
    <form action={action} className="mt-6 grid gap-4" noValidate>
      <FormField label="Как вас зовут" error={state.fieldErrors?.displayName}>
        {(field) => (
          <Input
            {...field}
            name="displayName"
            defaultValue={defaultName}
            autoComplete="name"
            placeholder="Например, Алия"
            maxLength={80}
            autoFocus
            className="h-9"
          />
        )}
      </FormField>
      <FormField label="Часовой пояс" hint="Определён по настройкам браузера." error={state.fieldErrors?.timezone}>
        {(field) => (
          <TimezonePicker
            id={field.id}
            name="timezone"
            options={timezones}
            defaultValue={browserZone}
            invalid={field["aria-invalid"]}
            describedBy={field["aria-describedby"]}
          />
        )}
      </FormField>
      {state.fieldErrors ? null : <FormMessage state={state} />}
      <SubmitButton size="lg" className="mt-1 h-9" pendingLabel="Сохраняем…">
        Продолжить
      </SubmitButton>
    </form>
  );
}
