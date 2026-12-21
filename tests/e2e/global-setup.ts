import { createClient } from "@supabase/supabase-js";

/** Каждый прогон получает отдельное пространство без доступа к пользовательским процессам. */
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

  const email = "test-" + crypto.randomUUID() + "@flowforge.test";
  const password = crypto.randomUUID();
  const {
    data: { user },
    error,
  } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error || !user) throw error ?? new Error("Не удалось создать тестовую учётную запись.");
  const workspace = crypto.randomUUID();
  async function cleanup() {
    await admin.from("workspaces").delete().eq("id", workspace).throwOnError();
    const { error } = await admin.auth.admin.deleteUser(user!.id);
    if (error) throw error;
  }
  try {
    await admin.from("profiles").insert({ user_id: user.id }).throwOnError();
    await admin.from("workspaces").insert({ id: workspace, name: "Моё пространство" }).throwOnError();
    await admin
      .from("workspace_members")
      .insert({ user_id: user.id, workspace_id: workspace, role: "owner" })
      .throwOnError();
    process.env.E2E_OWNER_EMAIL = email;
    process.env.E2E_OWNER_PASSWORD = password;
    process.env.E2E_WORKSPACE = workspace;
    return cleanup;
  } catch (e) {
    await cleanup();
    throw e;
  }
}
