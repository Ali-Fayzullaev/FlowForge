import { Skeleton } from "@/components/ui/skeleton";

/** Каркас оболочки, пока загружается сессия. */
export function ShellSkeleton() {
  return (
    <div className="flex min-h-dvh" aria-busy="true" aria-label="Загрузка">
      <div className="hidden w-60 shrink-0 border-r border-sidebar-border bg-sidebar p-4 md:block">
        <Skeleton className="h-7 w-32" />
        <div className="mt-8 grid gap-2">
          <Skeleton className="h-7 w-full" />
          <Skeleton className="h-7 w-full" />
        </div>
      </div>
      <div className="flex-1 p-6 md:p-10">
        <PageSkeleton />
      </div>
    </div>
  );
}

export function PageSkeleton() {
  return (
    <div className="mx-auto w-full max-w-5xl" aria-busy="true">
      <Skeleton className="h-8 w-56" />
      <Skeleton className="mt-2 h-4 w-80" />
      <div className="mt-8 grid gap-4 sm:grid-cols-3">
        <Skeleton className="h-28" />
        <Skeleton className="h-28" />
        <Skeleton className="h-28" />
      </div>
      <Skeleton className="mt-4 h-64" />
    </div>
  );
}
