"use client";

import { RotateCwIcon, TriangleAlertIcon } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Ошибка загрузки с повтором (ТЗ, раздел 3.4). Технические детали не показываются. */
export function ErrorState({
  title = "Не удалось загрузить данные",
  description = "Проверьте подключение к сети и повторите попытку. Если ошибка повторяется, перезапустите локальные сервисы.",
  onRetry,
  digest,
}: {
  title?: string;
  description?: string;
  onRetry?: () => void;
  digest?: string | undefined;
}) {
  return (
    <div role="alert" className="flex animate-rise flex-col items-center rounded-xl border px-6 py-14 text-center">
      <div className="mb-4 flex size-11 items-center justify-center rounded-xl bg-destructive/10">
        <TriangleAlertIcon className="size-5 text-destructive" aria-hidden="true" />
      </div>
      <h2 className="text-base font-semibold tracking-tight">{title}</h2>
      <p className="mt-1.5 max-w-md text-sm text-balance text-muted-foreground">{description}</p>
      {onRetry ? (
        <Button variant="outline" className="mt-5" onClick={onRetry}>
          <RotateCwIcon aria-hidden="true" />
          Повторить
        </Button>
      ) : null}
      {digest ? <p className="mt-4 font-mono text-xs text-muted-foreground">Код ошибки: {digest}</p> : null}
    </div>
  );
}
