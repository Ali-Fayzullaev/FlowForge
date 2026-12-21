import { cn } from "@/lib/utils";

/** Отформатированный JSON с прокруткой. Значения выводятся как текст, без HTML. */
export function JsonView({ value, className }: { value: unknown; className?: string }) {
  const text = value === undefined ? "—" : JSON.stringify(value, null, 2);
  return (
    <pre
      className={cn(
        "max-h-72 overflow-auto rounded-lg border bg-muted/40 p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap break-all",
        className,
      )}
    >
      {text}
    </pre>
  );
}
