import { Suspense } from "react";
import { PageSkeleton } from "@/components/app-shell/shell-skeleton";
import { PageHeader } from "@/components/states/page-header";
import { requireSession } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { Credentials } from "./credentials";

export default function Page() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content />
    </Suspense>
  );
}
async function Content() {
  const { workspace } = await requireSession();
  const client = await createClient();
  const { data } = await client
    .from("credentials")
    .select("*")
    .eq("workspace_id", workspace.id)
    .order("name")
    .throwOnError();
  return (
    <>
      <PageHeader
        title="Подключения"
        description="Токены хранятся в Supabase Vault. После сохранения их можно только заменить."
      />
      <Credentials editable={["owner", "admin"].includes(workspace.role)} items={data} />
    </>
  );
}
