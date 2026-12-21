// Клиент Supabase с секретным ключом. Используется только в локальных скриптах.
import { createClient } from "@supabase/supabase-js";
import { loadRootEnv, requireEnv } from "./env.mjs";

export function createAdminClient() {
  loadRootEnv();
  const url = requireEnv(
    "NEXT_PUBLIC_SUPABASE_URL",
    "Запустите `pnpm setup:local` или заполните .env.local по образцу .env.example.",
  );
  const key = requireEnv(
    "SUPABASE_SECRET_KEY",
    "Секретный ключ выводит `supabase status` (локально) или раздел API Keys в панели Supabase.",
  );
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

export async function findUserByEmail(admin, email) {
  const target = email.toLowerCase();
  for (let page = 1; page < 100; page += 1) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw error;
    const user = data.users.find((u) => u.email?.toLowerCase() === target);
    if (user) return user;
    if (data.users.length < 200) return null;
  }
  return null;
}

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const MIN_PASSWORD = 8;
