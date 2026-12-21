import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { sessionContextSchema, type SessionContext } from "@flowforge/contracts";
import { createClient } from "@/lib/supabase/server";

export type WorkspaceContext = NonNullable<SessionContext["workspace"]>;
export type ActiveSession = SessionContext & { workspace: WorkspaceContext };

/**
 * Контекст текущего пользователя. Один запрос к БД на рендер страницы
 * (React cache). Личность проверяется по подписи JWT через getClaims.
 */
export const getSessionContext = cache(async (): Promise<SessionContext | null> => {
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims?.sub) return null;

  const { data, error } = await supabase.rpc("get_session_context");
  if (error) {
    if (error.message === "UNAUTHENTICATED") return null;
    throw new Error("Не удалось загрузить данные учётной записи.", { cause: error });
  }
  return sessionContextSchema.parse(data);
});

/** Защищённые страницы: вход, членство в пространстве и пройденная настройка. */
export async function requireSession(): Promise<ActiveSession> {
  const session = await getSessionContext();
  if (!session) redirect("/login");
  if (!session.workspace) redirect("/no-access");
  if (!session.onboarded) redirect("/setup");
  return session as ActiveSession;
}
