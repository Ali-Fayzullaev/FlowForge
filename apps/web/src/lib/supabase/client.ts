import { createBrowserClient } from "@supabase/ssr";
import type { Database } from "@flowforge/contracts";
import { getPublicEnv } from "@/lib/env";

/** Клиент Supabase для клиентских компонентов. Доступ ограничен RLS. */
export function createClient() {
  const env = getPublicEnv();
  return createBrowserClient<Database>(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY);
}
