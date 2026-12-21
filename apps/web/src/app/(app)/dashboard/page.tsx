import { ArchiveIcon, Clock3Icon, GlobeIcon, ShieldCheckIcon, WorkflowIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ROLE_LABELS } from "@flowforge/contracts";
import { PageSkeleton } from "@/components/app-shell/shell-skeleton";
import { PageHeader } from "@/components/states/page-header";
import { EmptyState } from "@/components/states/empty-state";
import { Button } from "@/components/ui/button";
import { requireSession } from "@/lib/auth/session";
import { greeting } from "@/lib/format";

export const metadata: Metadata = { title: "Обзор" };

/** /dashboard — сводка пространства. Статистика запусков появится вместе с движком. */
export default function DashboardPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <DashboardContent />
    </Suspense>
  );
}

async function DashboardContent() {
  const session = await requireSession();
  const { workspace } = session;
  const timezone = session.timezone ?? workspace.timezone;

  return (
    <>
      <PageHeader
        title={`${greeting(new Date(), timezone)}, ${session.displayName ?? "коллега"}`}
        description={`Пространство «${workspace.name}»`}
      />

      <section aria-label="Параметры пространства" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Fact icon={ShieldCheckIcon} label="Ваша роль" value={ROLE_LABELS[workspace.role]} />
        <Fact
          icon={GlobeIcon}
          label="Часовой пояс"
          value={workspace.timezone.replaceAll("_", " ").replace("/", " / ")}
        />
        <Fact
          icon={Clock3Icon}
          label="История запусков"
          value={`${workspace.retentionDays} ${pluralDays(workspace.retentionDays)}`}
        />
        <Fact
          icon={ArchiveIcon}
          label="Содержимое запусков"
          value={workspace.storePayloads ? "Сохраняется" : "Только метаданные"}
        />
      </section>

      <EmptyState
        className="mt-6"
        icon={WorkflowIcon}
        title="Процессов пока нет"
        description="Здесь появятся активные процессы, запуски за сутки и последние ошибки. Пока проверьте часовой пояс и срок хранения истории — они влияют на расписания и журнал."
        action={
          <Button asChild variant="outline">
            <Link href="/settings">Настроить пространство</Link>
          </Button>
        }
      />
    </>
  );
}

function Fact({ icon: Icon, label, value }: { icon: typeof GlobeIcon; label: string; value: string }) {
  return (
    <div className="animate-rise rounded-xl border bg-card p-4">
      <div className="flex items-center gap-2 text-[13px] text-muted-foreground">
        <Icon className="size-4" aria-hidden="true" />
        {label}
      </div>
      <p className="mt-2 truncate text-[15px] font-medium">{value}</p>
    </div>
  );
}

function pluralDays(n: number) {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return "день";
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return "дня";
  return "дней";
}
