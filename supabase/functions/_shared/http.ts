import {
  APP_ERROR_MESSAGES,
  APP_ERROR_STATUS,
  isAppErrorCode,
  type AppErrorCode,
  type ApiErrorBody,
  type Json,
} from "@flowforge/contracts";

export const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, idempotency-key, x-client-info",
  "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
};

type Issue = NonNullable<ApiErrorBody["error"]["issues"]>[number];

/** Ожидаемая ошибка запроса: превращается в ответ { error: {...} } с нужным статусом. */
export class HttpError extends Error {
  readonly code: AppErrorCode;
  readonly issues: Issue[] | undefined;
  readonly status: number;

  constructor(code: AppErrorCode, message?: string, issues?: Issue[]) {
    super(message ?? APP_ERROR_MESSAGES[code]);
    this.code = code;
    this.issues = issues;
    this.status = APP_ERROR_STATUS[code];
  }
}

export function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, "Content-Type": "application/json; charset=utf-8", ...headers },
  });
}

export function errorResponse(error: HttpError, requestId: string): Response {
  const body: ApiErrorBody = {
    error: {
      code: error.code,
      message: error.message,
      ...(error.issues ? { issues: error.issues } : {}),
      requestId,
    },
  };
  return json(body, error.status, { "X-Request-Id": requestId });
}

type PostgrestLikeError = { message: string; details?: string | null; code?: string };

/** Ошибка функции PostgreSQL: код приложения в message, понятный текст в details. */
export function fromDbError(error: PostgrestLikeError): HttpError {
  if (isAppErrorCode(error.message)) return new HttpError(error.message, error.details || undefined);
  if (error.code === "42501") return new HttpError("FORBIDDEN");
  return new HttpError("INTERNAL");
}

const MAX_BODY_BYTES = 640 * 1024;

/** Читает JSON-тело с ограничением размера. */
export async function readJson(req: Request): Promise<unknown> {
  const declared = Number(req.headers.get("content-length") ?? "0");
  if (declared > MAX_BODY_BYTES) throw new HttpError("PAYLOAD_TOO_LARGE");
  const text = await req.text();
  if (text.length > MAX_BODY_BYTES) throw new HttpError("PAYLOAD_TOO_LARGE");
  if (text.trim() === "") return {};
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError("VALIDATION_FAILED", "Тело запроса должно быть JSON.");
  }
}

export function bearerToken(req: Request): string | null {
  const header = req.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(header);
  return match?.[1]?.trim() || null;
}

/** Значение получено из JSON.parse и проверено Zod, поэтому сериализуется без потерь. */
export function asJson(value: unknown): Json {
  return value as Json;
}
