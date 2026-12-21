import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import { NavLinks } from "./nav-links";
import { UserMenu, type UserSummary } from "./user-menu";

export function AppSidebar({ user }: { user: UserSummary }) {
  return (
    <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col border-r border-sidebar-border bg-sidebar md:flex">
      <div className="flex h-14 items-center px-4">
        <Link href="/dashboard" className="rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring/60">
          <Logo />
          <span className="sr-only">На главную</span>
        </Link>
      </div>
      <div className="flex-1 overflow-y-auto px-3 py-3">
        <p className="mb-1.5 px-2.5 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
          Рабочее пространство
        </p>
        <NavLinks />
      </div>
      <div className="border-t border-sidebar-border p-2">
        <UserMenu user={user} />
      </div>
    </aside>
  );
}
