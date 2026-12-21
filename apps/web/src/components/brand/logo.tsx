import { cn } from "@/lib/utils";

/**
 * Знак FlowForge: точка входа и ветвление — суть продукта в одном символе.
 */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={cn("size-7 shrink-0", className)}>
      <rect width="32" height="32" rx="8" className="fill-primary" />
      <path
        d="M10.5 16h3.5l4.5-5H22M14 16l4.5 5H22"
        fill="none"
        className="stroke-primary-foreground"
        strokeWidth="2.25"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="9" cy="16" r="2.75" className="fill-primary-foreground" />
      <circle cx="23" cy="11" r="1.75" className="fill-primary-foreground" />
      <circle cx="23" cy="21" r="1.75" className="fill-primary-foreground" />
    </svg>
  );
}

export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <LogoMark />
      <span className="text-[15px] font-semibold tracking-tight">FlowForge</span>
    </span>
  );
}
