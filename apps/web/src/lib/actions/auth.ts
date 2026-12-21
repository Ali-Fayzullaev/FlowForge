"use server";

import { redirect } from "next/navigation";
import { loginInputSchema } from "@flowforge/contracts";
import { createClient } from "@/lib/supabase/server";
import { formValues, safeNextPath, zodErrorState, type FormState } from "@/lib/errors";

/** Вход по email и паролю. Открытая регистрация отключена (ТЗ, раздел 2.1). */
export async function signIn(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = loginInputSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  });
  if (!parsed.success) return { ...zodErrorState(parsed.error), values: formValues(formData) };

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);

  if (error) {
    if (error.status === 429 || error.code === "over_request_rate_limit") {
      return {
        status: "error",
        message: "Слишком много попыток входа. Подождите минуту и повторите.",
        values: formValues(formData),
      };
    }
    if (error.code === "invalid_credentials" || error.status === 400) {
      return { status: "error", message: "Неверный email или пароль.", values: formValues(formData) };
    }
    return {
      status: "error",
      message: "Сервис входа временно недоступен. Повторите попытку.",
      values: formValues(formData),
    };
  }

  // Первый вход ведёт сразу на /setup, минуя каркас кабинета.
  const { data: context } = await supabase.rpc("get_session_context");
  const onboarded =
    typeof context === "object" && context !== null && "onboarded" in context && context.onboarded === true;
  if (!onboarded) redirect("/setup");

  redirect(safeNextPath(formData.get("next")) as "/dashboard");
}

/** Выход завершает текущую сессию (только эту вкладку/устройство). */
export async function signOut(): Promise<void> {
  const supabase = await createClient();
  await supabase.auth.signOut({ scope: "local" });
  redirect("/login");
}
