import { Logo } from "@/components/brand/logo";
import { isLocalInstall } from "@/lib/env";
import { WorkflowPreview } from "./workflow-preview";

/** Экран входа: форма слева, на широком экране — схема из главного сценария справа. */
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <div className="flex flex-col px-6 py-8 sm:px-10">
        <Logo />
        <main className="flex flex-1 items-center justify-center py-10">
          <div className="w-full max-w-sm animate-rise">{children}</div>
        </main>
        {isLocalInstall() ? (
          <p className="text-xs text-muted-foreground">Локальная установка · данные остаются на вашем компьютере</p>
        ) : null}
      </div>
      <aside className="relative hidden overflow-hidden border-l bg-canvas lg:block" aria-hidden="true">
        <WorkflowPreview />
      </aside>
    </div>
  );
}
