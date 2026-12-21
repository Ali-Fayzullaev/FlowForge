"use server";

import { createClient as createIsolatedClient } from "@supabase/supabase-js";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import {
  changePasswordSchema,
  profileSettingsSchema,
  setupInputSchema,
  workspaceSettingsSchema,
} from "@flowforge/contracts";
import { getPublicEnv } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";
import { dbErrorState, formValues, zodErrorState, type FormState } from "@/lib/errors";

/** Первичная настройка после первого входа: имя и часовой пояс. */
export async function completeSetup(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = setupInputSchema.safeParse({
    displayName: formData.get("displayName"),
    timezone: formData.get("timezone"),
  });
  if (!parsed.success) return { ...zodErrorState(parsed.error), values: formValues(formData) };

  const supabase = await createClient();
  const { error } = await supabase.rpc("complete_setup", {
    p_display_name: parsed.data.displayName,
    p_timezone: parsed.data.timezone,
  });
  if (error) return { ...dbErrorState(error), values: formValues(formData) };

  redirect("/dashboard");
}

export async function updateProfile(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = profileSettingsSchema.safeParse({
    displayName: formData.get("displayName"),
    timezone: formData.get("timezone"),
  });
  if (!parsed.success) return { ...zodErrorState(parsed.error), values: formValues(formData) };

  const supabase = await createClient();
  const { error } = await supabase.rpc("update_settings", {
    p_display_name: parsed.data.displayName,
    p_timezone: parsed.data.timezone,
  });
  if (error) return { ...dbErrorState(error), values: formValues(formData) };

  revalidatePath("/", "layout");
  return { status: "success", message: "Профиль сохранён." };
}

export async function updateWorkspace(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = workspaceSettingsSchema.safeParse({
    workspaceId: formData.get("workspaceId"),
    name: formData.get("name"),
    timezone: formData.get("timezone"),
    retentionDays: formData.get("retentionDays"),
    storePayloads: formData.get("storePayloads") === "on",
  });
  if (!parsed.success) return { ...zodErrorState(parsed.error), values: formValues(formData) };

  // Роль Owner или Admin проверяет функция БД — интерфейсу не доверяем.
  const supabase = await createClient();
  const { error } = await supabase.rpc("update_settings", {
    p_workspace_id: parsed.data.workspaceId,
    p_workspace_name: parsed.data.name,
    p_workspace_timezone: parsed.data.timezone,
    p_retention_days: parsed.data.retentionDays,
    p_store_payloads: parsed.data.storePayloads,
  });
  if (error) return { ...dbErrorState(error), values: formValues(formData) };

  revalidatePath("/", "layout");
  return { status: "success", message: "Настройки пространства сохранены." };
}

/**
 * Смена пароля с подтверждением действующего (ТЗ, раздел 2.1).
 * Действующий пароль проверяется отдельным клиентом без сохранения сессии,
 * новый пароль устанавливается из этой же свежей сессии.
 */
export async function changePassword(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = changePasswordSchema.safeParse({
    currentPassword: formData.get("currentPassword"),
    newPassword: formData.get("newPassword"),
    confirmPassword: formData.get("confirmPassword"),
  });
  if (!parsed.success) return { ...zodErrorState(parsed.error), values: formValues(formData) };

  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const email = claims?.claims?.email;
  if (typeof email !== "string") return { status: "error", message: "Сессия истекла. Войдите снова." };

  const env = getPublicEnv();
  const verifier = createIsolatedClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });

  const { error: verifyError } = await verifier.auth.signInWithPassword({
    email,
    password: parsed.data.currentPassword,
  });
  if (verifyError) {
    return {
      status: "error",
      message: "Действующий пароль указан неверно.",
      fieldErrors: { currentPassword: "Неверный пароль." },
    };
  }

  const { error } = await verifier.auth.updateUser({ password: parsed.data.newPassword });
  await verifier.auth.signOut({ scope: "local" });

  if (error) {
    if (error.code === "weak_password") {
      return {
        status: "error",
        fieldErrors: { newPassword: "Пароль слишком простой." },
        message: "Выберите более надёжный пароль.",
      };
    }
    return { status: "error", message: "Не удалось сменить пароль. Повторите попытку." };
  }

  return { status: "success", message: "Пароль изменён." };
}
