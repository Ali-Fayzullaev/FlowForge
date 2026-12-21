// Загрузка корневого .env.local для служебных скриптов.
import { existsSync } from "node:fs";
import { resolve } from "node:path";

export const ROOT = resolve(import.meta.dirname, "..", "..");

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
