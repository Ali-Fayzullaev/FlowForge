// Запись адреса и внутреннего ключа runner в Vault через admin_configure_runner.
import { randomBytes } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { localProjectId } from "./env.mjs";

const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "0.0.0.0"]);

/**
 * Адрес, по которому runner вызывается из контейнера БД. Для локального стека
 * 127.0.0.1 внутри контейнера указывает на сам контейнер, поэтому используется
 * внутренний адрес шлюза Kong в сети Docker.
 */
export function runnerUrlFor(apiUrl, projectId = localProjectId()) {
  const { hostname } = new URL(apiUrl);
  if (LOCAL_HOSTS.has(hostname)) return `http://supabase_kong_${projectId}:8000/functions/v1/runner`;
  return `${apiUrl.replace(/\/$/, "")}/functions/v1/runner`;
}

export async function configureRunner({ apiUrl, secretKey, runnerUrl }) {
  const admin = createClient(apiUrl, secretKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const key = randomBytes(32).toString("base64url");
  const url = runnerUrl ?? runnerUrlFor(apiUrl);
  const { error } = await admin.rpc("admin_configure_runner", { p_url: url, p_key: key });
  if (error) throw new Error(error.details || error.message);
  return { url };
}
