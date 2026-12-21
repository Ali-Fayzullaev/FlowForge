import { LockKeyholeIcon } from "lucide-react";
import type { Metadata } from "next";
import { EmptyState } from "@/components/states/empty-state";
import { Button } from "@/components/ui/button";
import { signOut } from "@/lib/actions/auth";

export const metadata: Metadata = { title: "Нет доступа" };

/** Учётная запись есть, но не состоит ни в одном пространстве. */
export default function NoAccessPage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-lg items-center px-6">
      <EmptyState
        className="w-full"
        icon={LockKeyholeIcon}
        title="Нет доступа к пространству"
        description="Эта учётная запись не состоит ни в одном рабочем пространстве. Обратитесь к владельцу установки."
        action={
          <form action={signOut}>
            <Button variant="outline" type="submit">
              Выйти
            </Button>
          </form>
        }
      />
    </main>
  );
}
