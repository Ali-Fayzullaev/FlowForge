"use client";

import { useSearchParams } from "next/navigation";
import { useActionState } from "react";
import { FormField } from "@/components/forms/form-field";
import { FormMessage } from "@/components/forms/form-message";
import { SubmitButton } from "@/components/forms/submit-button";
import { Input } from "@/components/ui/input";
import { signIn } from "@/lib/actions/auth";
import { initialFormState } from "@/lib/errors";

export function LoginForm() {
  const [state, action] = useActionState(signIn, initialFormState);
  const next = useSearchParams().get("next") ?? "";

  return (
    <form action={action} className="mt-8 grid gap-4" noValidate>
      <input type="hidden" name="next" value={next} />
      <FormField label="Email" error={state.fieldErrors?.email}>
        {(field) => (
          <Input
            {...field}
            name="email"
            defaultValue={state.values?.email}
            type="email"
            autoComplete="email"
            inputMode="email"
            autoFocus
            required
            className="h-9"
          />
        )}
      </FormField>
      <FormField label="Пароль" error={state.fieldErrors?.password}>
        {(field) => (
          <Input {...field} name="password" type="password" autoComplete="current-password" required className="h-9" />
        )}
      </FormField>
      {state.fieldErrors ? null : <FormMessage state={state} />}
      <SubmitButton size="lg" className="mt-1 h-9" pendingLabel="Входим…">
        Войти
      </SubmitButton>
    </form>
  );
}
