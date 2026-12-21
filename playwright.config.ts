import { defineConfig, devices } from "@playwright/test";

const PORT = 3314;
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
  reporter: isCI ? [["github"], ["html", { open: "never" }]] : [["list"]],
  globalSetup: "./tests/e2e/global-setup.ts",
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    locale: "ru-RU",
    timezoneId: "Asia/Almaty",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `pnpm --filter @flowforge/web exec next ${isCI || process.env.E2E_PRODUCTION ? "start" : "dev"} --port ${PORT}`,
    url: `http://127.0.0.1:${PORT}/login`,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
