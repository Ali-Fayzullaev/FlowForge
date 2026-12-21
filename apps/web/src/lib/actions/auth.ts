"use server";

import { redirect } from "next/navigation";
import { loginInputSchema } from "@flowforge/contracts";
import { createClient } from "@/lib/supabase/server";
import { safeNextPath, zodErrorState, type FormState } from "@/lib/errors";

/** Вход по email и паролю. Открытая регистрация отключена (ТЗ, раздел 2.1). */
export async function signIn(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = loginInputSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  });
  if (!parsed.success) return zodErrorState(parsed.error);

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);

  if (error) {
    if (error.status === 429 || error.code === "over_request_rate_limit") {
      return { status: "error", message: "Слишком много попыток входа. Подождите минуту и повторите." };
    }
    if (error.code === "invalid_credentials" || error.status === 400) {
      return { status: "error", message: "Неверный email или пароль." };
    }
    return { status: "error", message: "Сервис входа временно недоступен. Повторите попытку." };
  }

  redirect(safeNextPath(formData.get("next")) as "/dashboard");
}

/** Выход завершает текущую сессию (только эту вкладку/устройство). */
export async function signOut(): Promise<void> {
  const supabase = await createClient();
  await supabase.auth.signOut({ scope: "local" });
  redirect("/login");
}
