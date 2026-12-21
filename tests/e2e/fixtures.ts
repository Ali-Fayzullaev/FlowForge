import { createClient } from "@supabase/supabase-js";
import { expect, type Page } from "@playwright/test";

export const OWNER = {
  email: process.env.E2E_OWNER_EMAIL ?? "demo-owner@flowforge.test",
  password: process.env.E2E_OWNER_PASSWORD ?? "demo-password-2026",
};

/** Клиент service_role для подготовки данных. Только локальный Supabase. */
export function localAdmin() {
  try {
    process.loadEnvFile(".env.local");
  } catch {
    // В CI переменные приходят из окружения.
  }
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const secret = process.env.SUPABASE_SECRET_KEY;
  if (!url || !secret) throw new Error("Для E2E нужны NEXT_PUBLIC_SUPABASE_URL и SUPABASE_SECRET_KEY.");
  const host = new URL(url).hostname;
  if (host !== "127.0.0.1" && host !== "localhost") {
    throw new Error(`E2E изменяют данные и запускаются только на локальном Supabase, а не на ${host}.`);
  }
  return createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });
}

/** Владелец с пройденной настройкой и пустым пространством. */
export async function prepareOnboardedOwner() {
  const admin = localAdmin();
  const { data: list, error } = await admin.auth.admin.listUsers({ perPage: 200 });
  if (error) throw error;
  const user = list.users.find((u) => u.email === OWNER.email);
  if (!user) throw new Error("Тестовый владелец не найден: проверьте global-setup.");

  const { error: profileError } = await admin
    .from("profiles")
    .update({ onboarded_at: new Date().toISOString(), display_name: "Алия", timezone: "Asia/Almaty" })
    .eq("user_id", user.id);
  if (profileError) throw profileError;

  const { data: membership, error: memberError } = await admin
    .from("workspace_members")
    .select("workspace_id")
    .eq("user_id", user.id)
    .single();
  if (memberError) throw memberError;

  if (membership.workspace_id !== process.env.E2E_WORKSPACE)
    throw new Error("Ожидалось изолированное тестовое пространство.");
  const { error: cleanupError } = await admin.from("workflows").delete().eq("workspace_id", membership.workspace_id);
  if (cleanupError) throw cleanupError;
}

export async function signIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(OWNER.email);
  await page.getByLabel("Пароль").fill(OWNER.password);
  await page.getByRole("button", { name: "Войти" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
}
