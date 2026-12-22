// Загрузка корневого .env.local для служебных скриптов.
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

export const ROOT = resolve(import.meta.dirname, "..", "..");

/** project_id из config.jsonc: по нему Supabase CLI называет контейнеры локального стека. */
export function localProjectId() {
  const config = readFileSync(resolve(ROOT, "supabase", "config.jsonc"), "utf8");
  const id = /^\s*"project_id":\s*"([A-Za-z0-9_-]+)"/m.exec(config)?.[1];
  if (!id) throw new Error("В supabase/config.jsonc не найден project_id.");
  return id;
}

export function loadRootEnv() {
  for (const name of [".env.local", ".env"]) {
    const file = resolve(ROOT, name);
    if (existsSync(file)) process.loadEnvFile(file);
  }
}

export function requireEnv(name, hint) {
  const value = process.env[name]?.trim();
  if (!value) {
    console.error(`\n✖ Не задана переменная ${name}.${hint ? `\n  ${hint}` : ""}\n`);
    process.exit(1);
  }
  return value;
}
