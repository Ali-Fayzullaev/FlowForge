import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@flowforge/contracts";
import { publishableKey, serviceKey, supabaseUrl } from "./env.ts";

export type Db = SupabaseClient<Database>;

const noSession = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };

/** Клиент service_role: только для команд, которые сами проверяют роль пользователя. */
export function adminClient(): Db {
  return createClient<Database>(supabaseUrl(), serviceKey(), noSession);
}

/** Клиент от имени пользователя: чтение через RLS. */
export function userClient(accessToken: string): Db {
  return createClient<Database>(supabaseUrl(), publishableKey(), {
    ...noSession,
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
  });
}
