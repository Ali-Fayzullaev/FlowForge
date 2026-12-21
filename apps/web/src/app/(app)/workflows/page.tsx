import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/app-shell/shell-skeleton";
import { PageHeader } from "@/components/states/page-header";
import { WorkflowCreateActions } from "@/components/workflows/workflow-create-actions";
import { WorkflowsBrowser } from "@/components/workflows/workflows-browser";
import { requireSession } from "@/lib/auth/session";
import { listWorkflows } from "@/lib/data/workflows";

export const metadata: Metadata = { title: "Процессы" };

/** /workflows — все процессы пространства: поиск, фильтр, создание, импорт и архив. */
export default function WorkflowsPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <WorkflowsContent />
    </Suspense>
  );
}

async function WorkflowsContent() {
  const session = await requireSession();
  const [active, archived] = await Promise.all([
    listWorkflows(session.workspace.id),
    listWorkflows(session.workspace.id, { archived: true }),
  ]);
  const canEdit = session.workspace.role !== "viewer";

  return (
    <>
      <PageHeader
        title="Процессы"
        description="Схемы автоматизации пространства. Черновик сохраняется сам, запускается опубликованная версия."
        actions={canEdit ? <WorkflowCreateActions /> : null}
      />
      <WorkflowsBrowser
        workflows={active}
        archived={archived}
        timezone={session.timezone ?? session.workspace.timezone}
        canEdit={canEdit}
      />
    </>
  );
}
