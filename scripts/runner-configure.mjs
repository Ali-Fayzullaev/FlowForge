// Настраивает вызов runner из БД: адрес Edge Function и новый внутренний ключ в Vault.
//
//   pnpm runner:configure            — проект из .env.local
//   pnpm runner:configure --local    — локальный стек (ключи из `supabase status`)
//   pnpm runner:configure --url URL  — явный адрес runner
//
// Каждый запуск выпускает новый ключ: команда подходит и для ротации.
import { execSync } from "node:child_process";
import { loadRootEnv, requireEnv } from "./lib/env.mjs";
import { configureRunner } from "./lib/runner.mjs";

const args = process.argv.slice(2);
const urlIndex = args.indexOf("--url");
const runnerUrl = urlIndex >= 0 ? args[urlIndex + 1] : undefined;

let apiUrl;
let secretKey;
if (args.includes("--local")) {
  const status = JSON.parse(
    execSync("pnpm exec supabase status -o json", { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }),
  );
  apiUrl = status.API_URL;
  secretKey = status.SECRET_KEY ?? status.SERVICE_ROLE_KEY;
} else {
  loadRootEnv();
  apiUrl = requireEnv("NEXT_PUBLIC_SUPABASE_URL");
  secretKey = requireEnv("SUPABASE_SECRET_KEY", "Секретный ключ нужен, чтобы записать настройки в Vault.");
}

try {
  const { url } = await configureRunner({ apiUrl, secretKey, runnerUrl });
  console.log(`✔ Runner настроен: ${url}\n  Ключ сохранён в Vault и в вывод не попадает.`);
} catch (error) {
  console.error(`✖ Не удалось настроить runner: ${error.message}`);
  process.exitCode = 1;
}
