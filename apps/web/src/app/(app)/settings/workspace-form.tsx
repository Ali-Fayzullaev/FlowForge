"use client";

import { useActionState } from "react";
import { RETENTION_DAYS, type SessionContext } from "@flowforge/contracts";
import { FormField } from "@/components/forms/form-field";
import { FormMessage } from "@/components/forms/form-message";
import { SubmitButton } from "@/components/forms/submit-button";
import { TimezonePicker, type TimezoneOption } from "@/components/forms/timezone-picker";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Switch } from "@/components/ui/switch";
import { updateWorkspace } from "@/lib/actions/settings";
import { initialFormState } from "@/lib/errors";

type Workspace = NonNullable<SessionContext["workspace"]>;

const RETENTION_LABELS: Record<(typeof RETENTION_DAYS)[number], string> = {
  1: "1 день",
  7: "7 дней",
  30: "30 дней",
};

export function WorkspaceForm({
  workspace,
  timezones,
  canManage,
}: {
  workspace: Workspace;
  timezones: TimezoneOption[];
  canManage: boolean;
}) {
  const [state, action] = useActionState(updateWorkspace, initialFormState);

  return (
    <form action={action} className="grid max-w-md gap-5" noValidate>
      <input type="hidden" name="workspaceId" value={workspace.id} />
      <fieldset disabled={!canManage} className="grid gap-5 disabled:opacity-70">
        <FormField label="Название" error={state.fieldErrors?.name}>
          {(field) => (
            <Input
              {...field}
              name="name"
              defaultValue={state.values?.name ?? workspace.name}
              maxLength={80}
              className="h-9"
            />
          )}
        </FormField>
        <FormField label="Часовой пояс по умолчанию" error={state.fieldErrors?.timezone}>
          {(field) => (
            <TimezonePicker
              id={field.id}
              name="timezone"
              options={timezones}
              defaultValue={state.values?.timezone ?? workspace.timezone}
              invalid={field["aria-invalid"]}
              describedBy={field["aria-describedby"]}
            />
          )}
        </FormField>
        <div className="grid gap-2">
          <Label id="retention-label">Срок хранения истории</Label>
          <RadioGroup
            name="retentionDays"
            defaultValue={state.values?.retentionDays ?? String(workspace.retentionDays)}
            aria-labelledby="retention-label"
            className="flex flex-wrap gap-2"
          >
            {RETENTION_DAYS.map((days) => (
              <Label
                key={days}
                className="flex h-9 cursor-pointer items-center gap-2 rounded-lg border px-3 font-normal has-data-[state=checked]:border-primary has-data-[state=checked]:bg-primary/6"
              >
                <RadioGroupItem value={String(days)} />
                {RETENTION_LABELS[days]}
              </Label>
            ))}
          </RadioGroup>
          {state.fieldErrors?.retentionDays ? (
            <p className="text-[13px] text-destructive">{state.fieldErrors.retentionDays}</p>
          ) : (
            <p className="text-[13px] text-muted-foreground">Более старые запуски удаляются автоматически.</p>
          )}
        </div>
        <div className="flex items-start justify-between gap-4 rounded-lg border p-3">
          <div>
            <Label htmlFor="storePayloads">Сохранять содержимое запусков</Label>
            <p className="mt-1 text-[13px] text-muted-foreground">
              Если выключить, после завершения останутся только статусы, время и коды ошибок. Повтор запуска будет
              недоступен.
            </p>
          </div>
          <Switch id="storePayloads" name="storePayloads" defaultChecked={workspace.storePayloads} />
        </div>
      </fieldset>
      {canManage ? (
        <>
          <FormMessage state={state} />
          <div>
            <SubmitButton pendingLabel="Сохраняем…">Сохранить пространство</SubmitButton>
          </div>
        </>
      ) : (
        <p className="text-[13px] text-muted-foreground">
          Изменять настройки пространства могут владелец и администратор.
        </p>
      )}
    </form>
  );
}
