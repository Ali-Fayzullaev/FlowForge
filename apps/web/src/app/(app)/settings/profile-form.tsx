"use client";

import { useActionState } from "react";
import { FormField } from "@/components/forms/form-field";
import { FormMessage } from "@/components/forms/form-message";
import { SubmitButton } from "@/components/forms/submit-button";
import { TimezonePicker, type TimezoneOption } from "@/components/forms/timezone-picker";
import { Input } from "@/components/ui/input";
import { updateProfile } from "@/lib/actions/settings";
import { initialFormState } from "@/lib/errors";

export function ProfileForm({
  email,
  displayName,
  timezone,
  timezones,
}: {
  email: string;
  displayName: string;
  timezone: string;
  timezones: TimezoneOption[];
}) {
  const [state, action] = useActionState(updateProfile, initialFormState);
  return (
    <form action={action} className="grid max-w-md gap-4" noValidate>
      <FormField label="Email" hint="Email меняет владелец установки через Supabase Auth.">
        {(field) => <Input {...field} value={email} readOnly disabled className="h-9" />}
      </FormField>
      <FormField label="Имя" error={state.fieldErrors?.displayName}>
        {(field) => (
          <Input
            {...field}
            name="displayName"
            defaultValue={state.values?.displayName ?? displayName}
            autoComplete="name"
            maxLength={80}
            className="h-9"
          />
        )}
      </FormField>
      <FormField label="Часовой пояс" error={state.fieldErrors?.timezone}>
        {(field) => (
          <TimezonePicker
            id={field.id}
            name="timezone"
            options={timezones}
            defaultValue={state.values?.timezone ?? timezone}
            invalid={field["aria-invalid"]}
            describedBy={field["aria-describedby"]}
          />
        )}
      </FormField>
      <FormMessage state={state} />
      <div>
        <SubmitButton pendingLabel="Сохраняем…">Сохранить профиль</SubmitButton>
      </div>
    </form>
  );
}
