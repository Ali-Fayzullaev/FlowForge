import { defineConfig, devices } from "@playwright/test";

// Отдельный порт позволяет запускать независимые наборы одновременно.
const PORT = Number(process.env.E2E_PORT ?? 3314);
const isCI = Boolean(process.env.CI);

/**
 * Браузерные сценарии (ТЗ, раздел 13.1). Требуют запущенного локального
 * Supabase. Глобальная подготовка создаёт тестового владельца.
 */
export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: false,
  workers: 1,
  forbidOnly: isCI,
  retries: isCI ? 1 : 0,
  reporter: isCI ? [["github"], ["./tests/e2e/ci-report.ts"]] : [["list"]],
  globalSetup: "./tests/e2e/global-setup.ts",
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    locale: "ru-RU",
    timezoneId: "Asia/Almaty",
    // Traces contain session cookies and one-time webhook secrets. Keep them local.
    trace: isCI ? "off" : "retain-on-failure",
    screenshot: isCI ? "off" : "only-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `pnpm --filter @flowforge/web exec next ${isCI || process.env.E2E_PRODUCTION ? "start" : "dev"} --port ${PORT}`,
    url: `http://127.0.0.1:${PORT}/login`,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
