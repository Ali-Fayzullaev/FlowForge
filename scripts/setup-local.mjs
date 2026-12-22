// pnpm setup:local — подготовка локальной установки (ТЗ, раздел 12.1).
//
// 1. Проверяет Docker.
// 2. Запускает локальный Supabase и применяет миграции (данные сохраняются).
// 3. Проверяет доступность Auth, БД и расширений.
// 4. Создаёт .env.local с локальными ключами, если его ещё нет.
//    Существующий файл не перезаписывается без флага --write-env.
import { execSync } from "node:child_process";
import { copyFileSync, existsSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { localProjectId, ROOT } from "./lib/env.mjs";
import { configureRunner } from "./lib/runner.mjs";

const writeEnv = process.argv.includes("--write-env");
const run = (cmd, opts = {}) => execSync(cmd, { cwd: ROOT, encoding: "utf8", ...opts });
const step = (text) => console.log(`\n▸ ${text}`);
const fail = (text, hint) => {
  console.error(`\n✖ ${text}${hint ? `\n  ${hint}` : ""}\n`);
  process.exitCode = 1;
};

async function main() {
  console.log("FlowForge · локальная установка");

  step("Проверяем Docker");
  try {
    run("docker info --format {{.ServerVersion}}", { stdio: ["ignore", "pipe", "ignore"] });
    console.log("  ✔ Docker запущен");
  } catch {
    return fail("Docker недоступен.", "Запустите Docker Desktop и повторите команду.");
  }

  step("Запускаем Supabase (первый запуск скачивает образы, это займёт несколько минут)");
  try {
    run("pnpm exec supabase start", { stdio: "inherit" });
  } catch {
    return fail(
      "Supabase не запустился.",
      "Если порт занят другим проектом, остановите его или измените порты в supabase/config.jsonc.",
    );
  }

  step("Применяем новые миграции");
  run("pnpm exec supabase migration up", { stdio: "inherit" });

  step("Читаем параметры подключения");
  const status = JSON.parse(run("pnpm exec supabase status -o json", { stdio: ["ignore", "pipe", "ignore"] }));
  const apiUrl = status.API_URL;
  const publishable = status.PUBLISHABLE_KEY ?? status.ANON_KEY;
  const secret = status.SECRET_KEY ?? status.SERVICE_ROLE_KEY;
  if (!apiUrl || !publishable || !secret) return fail("Не удалось получить ключи локального Supabase.");

  step("Проверяем сервисы");
  const checks = [
    ["Auth", `${apiUrl}/auth/v1/health`, { apikey: publishable }],
    ["Data API", `${apiUrl}/rest/v1/`, { apikey: publishable }],
  ];
  for (const [name, url, headers] of checks) {
    try {
      const res = await fetch(url, { headers, signal: AbortSignal.timeout(5000) });
      console.log(`  ${res.ok ? "✔" : "✖"} ${name}: HTTP ${res.status}`);
    } catch {
      console.log(`  ✖ ${name}: нет ответа (${url})`);
    }
  }
  const extensions = run(
    `docker exec supabase_db_${localProjectId()} psql -U postgres -tAc "select string_agg(name, ',') from pg_available_extensions where name in ('pgmq','pg_cron','pg_net','supabase_vault')"`,
    { stdio: ["ignore", "pipe", "ignore"] },
  ).trim();
  for (const ext of ["pgmq", "pg_cron", "pg_net", "supabase_vault"]) {
    console.log(`  ${extensions.includes(ext) ? "✔" : "✖"} расширение ${ext}`);
  }

  step("Настраиваем вызов runner из БД");
  try {
    const { url } = await configureRunner({ apiUrl, secretKey: secret });
    console.log(`  ✔ адрес и ключ runner записаны в Vault (${url})`);
  } catch (error) {
    console.log(`  ✖ runner не настроен: ${error.message}`);
  }

  step("Переменные окружения");
  const envFile = resolve(ROOT, ".env.local");
  const content = [
    "# Сгенерировано `pnpm setup:local` для локального Supabase.",
    `NEXT_PUBLIC_SUPABASE_URL=${apiUrl}`,
    `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=${publishable}`,
    "# [только скрипты] Не используйте в клиентском коде.",
    `SUPABASE_SECRET_KEY=${secret}`,
    "",
  ].join("\n");

  if (existsSync(envFile) && !writeEnv) {
    console.log("  • .env.local уже существует и не изменён.");
    console.log("    Чтобы переключиться на локальный Supabase, запустите `pnpm setup:local --write-env`");
    console.log("    (текущий файл сохранится как .env.local.backup).");
  } else {
    if (existsSync(envFile)) copyFileSync(envFile, `${envFile}.backup`);
    writeFileSync(envFile, content);
    console.log("  ✔ .env.local записан");
  }

  console.log(`
✔ Локальная установка готова.

  Studio:      ${status.STUDIO_URL ?? "—"}
  Приложение:  http://localhost:3300 (после \`pnpm dev\`)

Дальше:
  pnpm owner:init   — создать владельца установки
  pnpm dev          — запустить приложение
`);
}

await main();
