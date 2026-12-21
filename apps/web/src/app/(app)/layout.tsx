import { Suspense } from "react";
import { AppSidebar } from "@/components/app-shell/app-sidebar";
import { MobileNav } from "@/components/app-shell/mobile-nav";
import { ShellSkeleton } from "@/components/app-shell/shell-skeleton";
import type { UserSummary } from "@/components/app-shell/user-menu";
import { requireSession } from "@/lib/auth/session";

/**
 * Оболочка кабинета. Сессия читается внутри Suspense: статичная часть
 * страницы отдаётся сразу, данные пользователя подгружаются потоком.
 */
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<ShellSkeleton />}>
      <AppShell>{children}</AppShell>
    </Suspense>
  );
}

async function AppShell({ children }: { children: React.ReactNode }) {
  const session = await requireSession();
  const user: UserSummary = {
    displayName: session.displayName ?? session.email ?? "Пользователь",
    email: session.email ?? "",
    workspaceName: session.workspace.name,
    role: session.workspace.role,
  };

  return (
    <div className="flex min-h-dvh lg:has-[.ff-editor]:[&>aside]:hidden">
      <a
        href="#content"
        className="sr-only z-50 rounded-md bg-primary px-3 py-2 text-sm text-primary-foreground focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Перейти к содержимому
      </a>
      <AppSidebar user={user} />
      <div className="flex min-w-0 flex-1 flex-col">
        <MobileNav user={user} />
        <main id="content" className="flex-1 px-4 py-6 sm:px-8 md:py-10">
          <div className="mx-auto w-full max-w-5xl">{children}</div>
        </main>
      </div>
    </div>
  );
}
