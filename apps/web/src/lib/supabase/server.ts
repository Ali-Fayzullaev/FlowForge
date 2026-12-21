import "server-only";
import { createServerClient } from "@supabase/ssr";
import type { Database } from "@flowforge/contracts";
import { io } from "next/cache";
import { cookies } from "next/headers";
import { getPublicEnv } from "@/lib/env";

/**
 * Клиент Supabase для серверных компонентов, Server Actions и Route Handlers.
 * Работает от имени пользователя из cookie: RLS и проверки в функциях БД
 * применяются так же, как для браузера.
 */
export async function createClient() {
  const cookieStore = await cookies();
  // Клиент Auth читает текущее время (срок токена). С Cache Components это
  // работа только во время запроса: io() приостанавливает её при пререндере.
  await io();
  const env = getPublicEnv();

  return createServerClient<Database>(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options);
          }
        } catch {
          // Вызов из серверного компонента: cookie обновит proxy.ts.
        }
      },
    },
  });
}
