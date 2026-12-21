import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { Logo } from "@/components/brand/logo";
import { Skeleton } from "@/components/ui/skeleton";
import { getSessionContext } from "@/lib/auth/session";
import { listTimezones } from "@/lib/data/timezones";
import { SetupForm } from "./setup-form";

export const metadata: Metadata = { title: "Настройка профиля" };

/** /setup — имя и часовой пояс после первого входа (ТЗ, разделы 2.1 и 3.4). */
export default function SetupPage() {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-canvas px-6 py-12">
      <div className="w-full max-w-md animate-rise">
        <Logo className="mb-8" />
        <div className="rounded-2xl border bg-card p-7 shadow-elevated">
          <p className="text-xs font-medium tracking-wide text-primary uppercase">Шаг 1 из 1</p>
          <h1 className="mt-2 text-xl font-semibold tracking-tight">Расскажите о себе</h1>
          <p className="mt-1.5 text-sm text-muted-foreground">
            Имя увидят участники пространства. Часовой пояс нужен для расписаний и времени в журнале.
          </p>
          <Suspense fallback={<SetupSkeleton />}>
            <SetupContent />
          </Suspense>
        </div>
      </div>
    </main>
  );
}

async function SetupContent() {
  const session = await getSessionContext();
  if (!session) redirect("/login");
  if (!session.workspace) redirect("/no-access");
  if (session.onboarded) redirect("/dashboard");

  const timezones = await listTimezones();
  return <SetupForm timezones={timezones} defaultName={session.displayName ?? ""} />;
}

function SetupSkeleton() {
  return (
    <div className="mt-6 grid gap-4" aria-busy="true">
      <Skeleton className="h-14" />
      <Skeleton className="h-14" />
      <Skeleton className="h-9" />
    </div>
  );
}
