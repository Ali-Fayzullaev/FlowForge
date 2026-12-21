import { MAX_PAYLOAD_BYTES } from "@flowforge/contracts";
import { httpSchema, telegramSchema } from "@flowforge/node-catalog";
import { type Db } from "./supabase.ts";
import { supabaseUrl } from "./env.ts";
import { type StepResult } from "@flowforge/engine";

export class DeliveryError extends Error {
  constructor(
    readonly code: string,
    readonly uncertain = false,
    readonly retryable = false,
    readonly retryAfter = 0,
  ) {
    super(code);
  }
}
const telegramToken = /^\d{5,20}:[A-Za-z0-9_-]{20,100}$/;
const github = "https://api.github.com";
function botUrl(secret: string, action: "getMe" | "sendMessage") {
  if (!telegramToken.test(secret)) throw new DeliveryError("CONNECTION_INVALID");
  return "https://api.telegram.org/bot" + secret + "/" + action;
}
function clean(value: unknown, secret: string, depth = 0): unknown {
  if (depth > 24) return null;
  if (typeof value === "string") return secret ? value.replaceAll(secret, "[скрыто]") : value;
  if (Array.isArray(value)) return value.map((v) => clean(v, secret, depth + 1));
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value)
        .filter(
          ([k]) =>
            !/authorization|token|secret|password|cookie|api[_-]?key/i.test(k) && (!secret || !k.includes(secret)),
        )
        .map(([k, v]) => [k, clean(v, secret, depth + 1)]),
    );
  return value;
}
async function request(
  url: URL | string,
  method: "GET" | "POST",
  headers: Record<string, string>,
  body: unknown,
  secret: string,
) {
  const safe = method === "GET";
  try {
    const response = await fetch(url, {
      method,
      headers,
      body: safe ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(10000),
      redirect: "manual",
    });
    const { status } = response;
    if (!response.ok) {
      await response.body?.cancel();
      const after = response.headers.get("retry-after") ?? "";
      const seconds = Number(after) || Math.ceil((Date.parse(after) - Date.now()) / 1000) || 0;
      throw new DeliveryError(
        status >= 300 && status < 400 ? "REDIRECT_BLOCKED" : "HTTP_" + status,
        !safe && status >= 500,
        safe && (status === 429 || status >= 500),
        status === 429 ? Math.min(7200, Math.max(0, Math.ceil(seconds))) : 0,
      );
    }
    const reader = response.body?.getReader();
    let bytes = 0,
      text = "";
    const decoder = new TextDecoder();
    while (reader) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_PAYLOAD_BYTES) {
        await reader.cancel();
        throw new DeliveryError("OUTPUT_TOO_LARGE", !safe);
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
    let content: unknown = text || null;
    if (text && response.headers.get("content-type")?.includes("json")) content = JSON.parse(text);
    const result = { status, body: clean(content, secret) };
    if (new TextEncoder().encode(JSON.stringify(result)).length > MAX_PAYLOAD_BYTES)
      throw new DeliveryError("OUTPUT_TOO_LARGE", !safe);
    return result;
  } catch (err) {
    if (err instanceof DeliveryError) throw err;
    const timeout = err instanceof Error && ["TimeoutError", "AbortError"].includes(err.name);
    throw new DeliveryError(timeout ? "HTTP_TIMEOUT" : "DELIVERY_FAILED", !safe, safe && timeout);
  }
}
function auth(secret: string) {
  return { "User-Agent": "FlowForge", Authorization: "Bearer " + secret, "Content-Type": "application/json" };
}
export async function checkCredential(provider: string, value: string) {
  if (provider === "telegram") await request(botUrl(value, "getMe"), "GET", {}, null, value);
  else await request(github + "/user", "GET", auth(value), null, value);
}
type Lease = { attemptId: string; leaseToken: string; attemptNo: number };
export async function deliver(db: Db, job: Lease, config: unknown, step: StepResult): Promise<StepResult> {
  const spec = step.output as Record<string, unknown>;
  const http = spec.service ? httpSchema.parse(config) : null;
  const local = http?.service === "receiver";
  let secret = "";
  if (!local) {
    const { data, error } = await db.rpc("runner_credential", { p_attempt: job.attemptId, p_lease: job.leaseToken });
    if (error || !data) throw new DeliveryError("CONNECTION_INVALID");
    secret = data;
  }
  if (!http) {
    const { chatId } = telegramSchema.parse(config);
    const response = await request(
      botUrl(secret, "sendMessage"),
      "POST",
      { "Content-Type": "application/json" },
      { chat_id: chatId, text: spec.text },
      secret,
    );
    const body = response.body as { ok: boolean; result?: { message_id: number; date: number } } | null;
    if (!body?.ok || !body.result) throw new DeliveryError("DELIVERY_FAILED", true);
    return {
      port: "next",
      output: { messageId: body.result.message_id, sentAt: new Date(body.result.date * 1000).toISOString() },
      details: { message: "Отправлено в Telegram" },
    };
  }
  if (local && !supabaseUrl().startsWith("http://")) throw new DeliveryError("RECEIVER_DISABLED");
  // Путь проверен по точному списку пар метод/путь. Имя хоста не берётся из схемы.
  const url = new URL((local ? supabaseUrl() + "/functions/v1/receiver" : github) + http.path);
  for (const [k, v] of Object.entries(spec.params as Record<string, unknown>)) {
    if (typeof v === "object" && v !== null) throw new DeliveryError("TYPE_MISMATCH");
    url.searchParams.set(k, String(v));
  }
  const headers: Record<string, string> = local
    ? { "x-attempt": String(job.attemptNo), "Content-Type": "application/json" }
    : auth(secret);
  const output = await request(url, http.method, headers, spec.body, secret);
  return { port: "next", output, details: { message: http.method + " " + http.path + " · " + output.status } };
}
