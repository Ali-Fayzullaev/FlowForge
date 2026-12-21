import { createClient } from "@supabase/supabase-js";
import { OWNER } from "./fixtures";

/**
 * Готовит тестового владельца на локальной установке: создаёт учётную запись
 * при необходимости и сбрасывает первичную настройку профиля, чтобы сценарий
 * прошёл путь нового пользователя. Работает только с локальным Supabase.
 */
export default async function globalSetup() {
  for (const file of [".env.local"]) {
    try {
      process.loadEnvFile(file);
    } catch {
      // Файла может не быть в CI: переменные приходят из окружения.
    }
  }
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const secret = process.env.SUPABASE_SECRET_KEY;
  if (!url || !secret) throw new Error("Для E2E нужны NEXT_PUBLIC_SUPABASE_URL и SUPABASE_SECRET_KEY.");

  const host = new URL(url).hostname;
  if (host !== "127.0.0.1" && host !== "localhost") {
    throw new Error(`E2E изменяют данные и запускаются только на локальном Supabase, а не на ${host}.`);
  }

  const admin = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });

  const { data: list, error: listError } = await admin.auth.admin.listUsers({ perPage: 200 });
  if (listError) throw listError;
  let user = list.users.find((u) => u.email === OWNER.email);
  if (!user) {
    const { data, error } = await admin.auth.admin.createUser({
      email: OWNER.email,
      password: OWNER.password,
      email_confirm: true,
    });
    if (error) throw error;
    user = data.user;
  } else {
    const { error } = await admin.auth.admin.updateUserById(user.id, { password: OWNER.password });
    if (error) throw error;
  }

  const { error: bootstrapError } = await admin.rpc("admin_bootstrap_owner", { p_user_id: user.id });
  if (bootstrapError) throw new Error(`Не удалось закрепить тестового владельца: ${bootstrapError.message}`);

  const { error: resetError } = await admin
    .from("profiles")
    .update({ onboarded_at: null, display_name: null, timezone: null })
    .eq("user_id", user.id);
  if (resetError) throw resetError;
}
