// Capture the application with an isolated synthetic workspace. Login is never recorded.
import { chromium, expect } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { execFileSync } from "node:child_process";
import { setTimeout as wait } from "node:timers/promises";
import setup from "../tests/e2e/global-setup.ts";
import lead from "../examples/lead-routing.json" with { type: "json" };
import retry from "../examples/http-retry.json" with { type: "json" };
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
if (url !== "http://127.0.0.1:55321") throw Error("Local Supabase required");
const ci = JSON.parse(
  execFileSync("gh", ["run", "view", process.env.CI_RUN_ID, "--json", "jobs,headSha,conclusion"], { encoding: "utf8" }),
);
if (ci.conclusion !== "success") throw Error("Expected successful CI");
const cleanup = await setup();
const browser = await chromium.launch();
const baseURL = "http://127.0.0.1:3315";
try {
  const email = process.env.E2E_OWNER_EMAIL,
    password = process.env.E2E_OWNER_PASSWORD,
    workspaceId = process.env.E2E_WORKSPACE;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const db = createClient(url, key, { auth: { persistSession: false } });
  const { data, error } = await db.auth.signInWithPassword({ email, password });
  if (error) throw error;
  await createClient(url, process.env.SUPABASE_SECRET_KEY)
    .from("profiles")
    .update({ display_name: "Алия", timezone: "Asia/Almaty", onboarded_at: new Date().toISOString() })
    .eq("user_id", data.user.id)
    .throwOnError();
  const api = async (path, body) => {
    const response = await fetch(url + "/functions/v1/api/workflows" + path, {
      method: "POST",
      headers: {
        authorization: "Bearer " + data.session.access_token,
        apikey: key,
        "Idempotency-Key": crypto.randomUUID(),
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
    });
    if (!response.ok) throw Error("API " + response.status);
    return response.json();
  };
  async function publish(graph, name) {
    const { id } = await api("", { workspaceId, name, graph });
    await api("/" + id + "/publish", { expectedRevision: 1 });
    return { id, ...(await api("/" + id + "/state", { action: "activate" })) };
  }
  const hook = await publish(
    { ...lead, nodes: [{ ...lead.nodes[0], type: "webhook", config: {} }, ...lead.nodes.slice(1)] },
    "Заявка с сайта",
  );
  const http = await publish(retry, retry.name);
  const auth = await browser.newPage({ baseURL });
  await auth.goto("/login");
  await auth.getByLabel("Email").fill(email);
  await auth.getByLabel("Пароль").fill(password);
  await auth.getByRole("button", { name: "Войти" }).click();
  await auth.waitForURL("**/dashboard");
  await auth.goto("/workflows");
  const size = { width: 1440, height: 900 };
  const context = await browser.newContext({
    baseURL,
    locale: "ru-RU",
    timezoneId: "Asia/Almaty",
    viewport: size,
    storageState: await auth.context().storageState(),
    recordVideo: { dir: "backups/video", size },
  });
  const page = await context.newPage();
  page.setDefaultTimeout(18000);
  async function card(kicker, title, lines, ms) {
    await page.setContent(
      `<!doctype html><html lang="ru"><style>body{margin:0;color:#17222c;background:#faf9f7;font:28px/1.6 "Segoe UI",sans-serif}main{padding:120px 130px}small{color:#d95309;letter-spacing:3px;font-weight:700}h1{font-size:64px;line-height:1.1;letter-spacing:-2.2px;margin:40px 0 48px}p{margin:14px 0;background:white;padding:20px 32px;border-left:5px solid #ef600c;border-radius:8px;box-shadow:0 6px 24px #4a37210a}</style><main><small></small><h1></h1></main></html>`,
    );
    await page.evaluate(
      ({ kicker, title, lines }) => {
        document.querySelector("small").textContent = "FLOWFORGE    /    " + kicker;
        document.querySelector("h1").textContent = title;
        for (const l of lines) {
          const p = document.createElement("p");
          p.textContent = l;
          document.querySelector("main").append(p);
        }
      },
      { kicker, title, lines },
    );
    await wait(ms);
  }
  await card(
    "01    /    ОБРАБОТКА ЗАЯВКИ",
    "Какие заявки требуют срочного ответа?",
    ["От 100 000 ₸  →  срочная заявка", "Меньшие бюджеты  →  обычная запись в журнале"],
    5500,
  );
  await page.goto("/workflows");
  await page.getByTestId("import-input").setInputFiles("examples/lead-routing.json");
  await page.getByTestId("node-priority").click();
  await page.getByRole("button", { name: "Вписать схему" }).click();
  await wait(7600);
  for (const [budget, message] of [
    [120000, "Срочная заявка"],
    [99999, "Обычная заявка"],
  ]) {
    await page.getByRole("button", { name: "Тест", exact: true }).click();
    await page.getByLabel("Входной JSON").fill(JSON.stringify({ ...lead.nodes[0].config.sample, budget }, null, 2));
    await wait(3600);
    await page.getByRole("button", { name: "Запустить тест" }).click();
    const result = page.getByRole("region", { name: "Результат теста" });
    await expect(result).toContainText(message, { timeout: 20000 });
    await wait(5700);
    await result.locator("summary").last().click();
    await wait(3200);
  }
  await page.goto("about:blank");
  await card(
    "02    /    WEBHOOK",
    "Что будет, если сайт отправит заявку дважды?",
    ["Один ключ события · одинаковая сумма и номер заявки", "Два запроса к локальной функции hook"],
    4800,
  );
  async function send() {
    const r = await fetch(url + "/functions/v1/hook/" + hook.publicId, {
      method: "POST",
      headers: {
        "X-FlowForge-Secret": hook.secret,
        "Content-Type": "application/json",
        "Idempotency-Key": "website-lead-42",
      },
      body: JSON.stringify(lead.nodes[0].config.sample),
    });
    if (!r.ok) throw Error("Webhook " + r.status);
    const event = await r.json();
    return { ...event, status: r.status };
  }
  const one = await send(),
    two = await send();
  if (!two.duplicate || one.executionId !== two.executionId) throw Error("Duplicate event");
  await card(
    "02    /    ОТВЕТЫ SUPABASE",
    "Один запуск для двух запросов",
    [one, two].map(
      (e) => "HTTP " + e.status + "   ·   duplicate = " + e.duplicate + "   ·   " + e.executionId.slice(0, 8),
    ),
    5700,
  );
  await page.goto("/executions?workflowId=" + hook.id);
  await wait(3600);
  await page.locator('a[href="/executions/' + one.executionId + '"]').click();
  await wait(5300);
  await page.goto("about:blank");
  await card(
    "03    /    ПОВТОРЫ HTTP",
    "Приёмник временно недоступен",
    ["Первые два запроса вернут 503. Третий вернёт 200.", "Повторяем безопасный GET через 5 и 20 секунд."],
    4400,
  );
  const { executionId } = await api("/" + http.id + "/run", { input: { id: "L-42" } });
  await page.goto("/executions/" + executionId);
  await expect(page.getByText("Продолжим в", { exact: false })).toBeVisible({ timeout: 16000 });
  await wait(7100);
  await page.mouse.wheel(0, 370);
  await wait(4700);
  await page.mouse.wheel(0, -370);
  await page.goto("/executions?workflowId=" + http.id);
  await wait(4200);
  await page.locator('a[href="/executions/' + executionId + '"]').click();
  await expect(page.getByText("GET /retry · 200", { exact: true })).toBeVisible({ timeout: 40000 });
  await page.mouse.wheel(0, 640);
  await wait(5500);
  await page.goto("about:blank");
  await card(
    "04    /    ИСПОЛНЕНИЕ",
    "Как работает Supabase",
    [
      "Edge Function api  →  PostgreSQL  →  очередь pgmq",
      "Cron  →  runner  →  попытки и результаты шагов",
      "Realtime  →  журнал запусков  →  повтор на сохранённом входе",
    ],
    7900,
  );
  await card(
    "04    /    GITHUB ACTIONS",
    "Проверки пройдены · " + ci.headSha.slice(0, 7),
    ci.jobs.map((j) => "✓   " + j.name),
    7000,
  );
  await context.close();
  await page.video().saveAs("backups/demo.webm");
  console.log("backups/demo.webm");
} finally {
  await browser.close();
  await cleanup();
}
