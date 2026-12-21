"use client";

import { useActionState, useEffect, useRef } from "react";
import { MIN_PASSWORD_LENGTH } from "@flowforge/contracts";
import { FormField } from "@/components/forms/form-field";
import { FormMessage } from "@/components/forms/form-message";
import { SubmitButton } from "@/components/forms/submit-button";
import { Input } from "@/components/ui/input";
import { changePassword } from "@/lib/actions/settings";
import { initialFormState } from "@/lib/errors";

export function PasswordForm() {
  const [state, action] = useActionState(changePassword, initialFormState);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state.status === "success") formRef.current?.reset();
  }, [state]);

  return (
    <form ref={formRef} action={action} className="grid max-w-md gap-4" noValidate>
      <FormField label="Действующий пароль" error={state.fieldErrors?.currentPassword}>
        {(field) => (
          <Input {...field} name="currentPassword" type="password" autoComplete="current-password" className="h-9" />
        )}
      </FormField>
      <FormField
        label="Новый пароль"
        hint={`Не короче ${MIN_PASSWORD_LENGTH} символов.`}
        error={state.fieldErrors?.newPassword}
      >
        {(field) => <Input {...field} name="newPassword" type="password" autoComplete="new-password" className="h-9" />}
      </FormField>
      <FormField label="Повторите новый пароль" error={state.fieldErrors?.confirmPassword}>
        {(field) => (
          <Input {...field} name="confirmPassword" type="password" autoComplete="new-password" className="h-9" />
        )}
      </FormField>
      <FormMessage state={state} />
      <div>
        <SubmitButton pendingLabel="Меняем…">Сменить пароль</SubmitButton>
      </div>
    </form>
  );
}
