import type { Metadata } from "next";
import { LogOutIcon } from "lucide-react";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/app-shell/shell-skeleton";
import { PageHeader } from "@/components/states/page-header";
import { Button } from "@/components/ui/button";
import { signOut } from "@/lib/actions/auth";
import { requireSession } from "@/lib/auth/session";
import { listTimezones } from "@/lib/data/timezones";
import { PasswordForm } from "./password-form";
import { ProfileForm } from "./profile-form";
import { SettingsSection } from "./settings-section";
import { WorkspaceForm } from "./workspace-form";

export const metadata: Metadata = { title: "Настройки" };

/** /settings — имя, часовой пояс, пароль, выход и срок хранения истории (ТЗ, раздел 3.4). */
export default function SettingsPage() {
  return (
    <>
      <PageHeader title="Настройки" description="Профиль, пространство и безопасность учётной записи." />
      <Suspense fallback={<PageSkeleton />}>
        <SettingsContent />
      </Suspense>
    </>
  );
}

async function SettingsContent() {
  const [session, timezones] = await Promise.all([requireSession(), listTimezones()]);
  const canManageWorkspace = session.workspace.role === "owner" || session.workspace.role === "admin";

  return (
    <>
      <div className="grid gap-6">
        <SettingsSection
          title="Профиль"
          description="Имя видят участники пространства. Часовой пояс используется для времени в интерфейсе."
        >
          <ProfileForm
            email={session.email ?? ""}
            displayName={session.displayName ?? ""}
            timezone={session.timezone ?? session.workspace.timezone}
            timezones={timezones}
          />
        </SettingsSection>

        <SettingsSection
          title="Рабочее пространство"
          description="Часовой пояс по умолчанию для расписаний и правила хранения истории запусков."
        >
          <WorkspaceForm workspace={session.workspace} timezones={timezones} canManage={canManageWorkspace} />
        </SettingsSection>

        <SettingsSection title="Пароль" description="Для смены пароля подтвердите действующий.">
          <PasswordForm />
        </SettingsSection>

        <SettingsSection title="Сеанс" description="Выход завершает сессию в этом браузере.">
          <form action={signOut}>
            <Button type="submit" variant="outline">
              <LogOutIcon aria-hidden="true" />
              Выйти из аккаунта
            </Button>
          </form>
        </SettingsSection>
      </div>
    </>
  );
}
