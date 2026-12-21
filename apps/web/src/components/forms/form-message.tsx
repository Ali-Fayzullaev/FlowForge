import { CircleAlertIcon, CircleCheckIcon } from "lucide-react";
import type { FormState } from "@/lib/errors";
import { cn } from "@/lib/utils";

/** Итог отправки формы. Озвучивается экранными дикторами через role="status". */
export function FormMessage({ state, className }: { state: FormState; className?: string }) {
  if (state.status === "idle" || !state.message) return null;
  const isError = state.status === "error";
  const Icon = isError ? CircleAlertIcon : CircleCheckIcon;
  return (
    <p
      role={isError ? "alert" : "status"}
      className={cn(
        "flex animate-fade-in items-start gap-2 rounded-lg border px-3 py-2 text-[13px]",
        isError
          ? "border-destructive/25 bg-destructive/8 text-destructive"
          : "border-success/25 bg-success/8 text-success",
        className,
      )}
    >
      <Icon className="mt-px size-4 shrink-0" aria-hidden="true" />
      <span>{state.message}</span>
    </p>
  );
}
