import "server-only";
import { APP_ERROR_MESSAGES, apiErrorBodySchema, isAppErrorCode, type AppErrorCode } from "@flowforge/contracts";
import { getPublicEnv } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";

type Issue = { code: string; message?: string | undefined; nodeId?: string | undefined; path?: string | undefined };

/** Ошибка Edge Function `api` в формате { error: { code, message, issues, requestId } }. */
export class ApiError extends Error {
  readonly code: AppErrorCode;
  readonly status: number;
  readonly issues: Issue[];
  readonly requestId: string | undefined;

  constructor(code: AppErrorCode, message: string, status: number, issues: Issue[] = [], requestId?: string) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
    this.issues = issues;
    this.requestId = requestId;
  }
}

/**
 * Вызов команды Edge Function `api` от имени текущего пользователя.
 * Токен берётся из cookie сессии на сервере и в браузер не передаётся;
 * функция сама проверяет его подпись.
 */
export async function callApi<T>(
  path: `/${string}`,
  body: unknown,
  options: { idempotencyKey?: string; method?: "POST" | "PATCH" | "DELETE" } = {},
): Promise<T> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new ApiError("UNAUTHENTICATED", APP_ERROR_MESSAGES.UNAUTHENTICATED, 401);

  const env = getPublicEnv();
  let response: Response;
  try {
    response = await fetch(`${env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/api${path}`, {
      method: options.method ?? "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        apikey: env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
        "Content-Type": "application/json",
        ...(options.idempotencyKey ? { "Idempotency-Key": options.idempotencyKey } : {}),
      },
      body: JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new ApiError("SERVICE_UNAVAILABLE", APP_ERROR_MESSAGES.SERVICE_UNAVAILABLE, 503);
  }

  const payload: unknown = await response.json().catch(() => null);
  if (response.ok) return payload as T;

  const parsed = apiErrorBodySchema.safeParse(payload);
  if (!parsed.success) {
    const code: AppErrorCode = response.status >= 500 ? "SERVICE_UNAVAILABLE" : "INTERNAL";
    throw new ApiError(code, APP_ERROR_MESSAGES[code], response.status);
  }
  const { error } = parsed.data;
  const code = isAppErrorCode(error.code) ? error.code : "INTERNAL";
  throw new ApiError(code, error.message, response.status, error.issues, error.requestId);
}
