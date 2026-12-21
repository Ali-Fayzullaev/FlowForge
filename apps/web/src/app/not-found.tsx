import { CompassIcon } from "lucide-react";
import Link from "next/link";
import { EmptyState } from "@/components/states/empty-state";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-lg items-center px-6">
      <EmptyState
        className="w-full"
        icon={CompassIcon}
        title="Страница не найдена"
        description="Адрес устарел или объект недоступен в вашем пространстве."
        action={
          <Button asChild>
            <Link href="/dashboard">Вернуться в кабинет</Link>
          </Button>
        }
      />
    </main>
  );
}
