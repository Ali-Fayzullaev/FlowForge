// Снимки интерфейса для README: временное пространство в локальной базе, вымышленные данные.
// Нужны локальный стек и production-сборка на порту 3319. Пространство удаляется в конце.
import { chromium, expect } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { setTimeout as wait } from "node:timers/promises";
import setup from "../tests/e2e/global-setup.ts";
import lead from "../examples/lead-routing.json" with { type: "json" };
import vip from "../examples/order-vip.json" with { type: "json" };
import city from "../examples/order-filter.json" with { type: "json" };
import shift from "../examples/schedule.json" with { type: "json" };

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
if (url !== "http://127.0.0.1:55321") throw Error("Local Supabase required");
const baseURL = "http://127.0.0.1:3319";
const cleanup = await setup();
const browser = await chromium.launch();
try {
  const workspace = process.env.E2E_WORKSPACE;
  const admin = createClient(url, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
  const { data: member } = await admin
    .from("workspace_members")
    .select("user_id")
    .eq("workspace_id", workspace)
    .single()
    .throwOnError();
  const actor = member.user_id;
  await admin
    .from("profiles")
    .update({ display_name: "Алия", timezone: "Asia/Almaty", onboarded_at: new Date().toISOString() })
    .eq("user_id", actor)
    .throwOnError();
  const rpc = async (name, args) => (await admin.rpc(name, { p_actor_id: actor, ...args }).throwOnError()).data;
  async function publish(graph, name) {
    const { id } = await rpc("api_create_workflow", { p_workspace_id: workspace, p_name: name, p_graph: graph });
    await rpc("api_publish_workflow", { p_workflow_id: id, p_expected_revision: 1 });
    await rpc("api_set_workflow_state", { p_workflow_id: id, p_action: "activate" });
    return id;
  }
  const start = async (id, input) =>
    (
      await rpc("api_start_execution", {
        p_workflow_id: id,
        p_input: input,
        p_idempotency_key: "shot-" + crypto.randomUUID(),
      })
    ).executionId;
  await publish(shift, "Начало смены по будням");
  const orders = await publish(vip, "Магазин · Обычные и VIP-заказы");
  const delivery = await publish(city, "Магазин · Доставка в Алматы");
  const leads = await publish(lead, "Обработка заявки");
  const ids = [
    await start(orders, { id: "O-41", amount: 45000 }),
    await start(delivery, { id: "O-42", city: "Алматы" }),
    await start(leads, { id: "L-40", name: "Данияр", budget: 80000 }),
    await start(leads, { id: "L-41", name: "Тимур", budget: "120000" }),
    await start(orders, { id: "O-43", amount: 180000 }),
    await start(delivery, { id: "O-44", city: "Астана" }),
    await start(leads, { id: "L-42", name: "Алия", budget: 120000 }),
  ];
  for (let i = 0; i < 80; i++) {
    const { data } = await admin.from("executions").select("finished_at").in("id", ids).throwOnError();
    if (data.every((r) => r.finished_at)) break;
    if (i === 79) throw Error("Запуски не завершились");
    await wait(500);
  }

  const page = await browser.newPage({
    baseURL,
    locale: "ru-RU",
    timezoneId: "Asia/Almaty",
    colorScheme: "light",
    viewport: { width: 1440, height: 860 },
  });
  const shot = (name) => page.screenshot({ path: "docs/screenshots/" + name + ".png", animations: "disabled" });
  await page.goto("/login", { waitUntil: "networkidle" });
  await page.getByLabel("Пароль").fill(process.env.E2E_OWNER_PASSWORD);
  await page.getByLabel("Email").fill(process.env.E2E_OWNER_EMAIL);
  await page.getByRole("button", { name: "Войти" }).click();
  await page.waitForURL("**/dashboard");
  const open = async (path) => {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 20000 });
    await wait(1500);
  };
  await open("/dashboard");
  await shot("dashboard");
  await open("/workflows");
  await shot("workflows");
  await open("/executions");
  await shot("history");
  await open("/executions/" + ids.at(-1));
  await shot("execution");

  await page.goto("/workflows/" + leads);
  await page.getByTestId("node-priority").click({ timeout: 20000 });
  await page.getByRole("button", { name: "Тест", exact: true }).click();
  await page.getByRole("button", { name: "Запустить тест" }).click();
  const result = page.getByRole("region", { name: "Результат теста" });
  await expect(result).toContainText("Срочная заявка L-42 от Алия", { timeout: 20000 });
  await page.getByRole("button", { name: "Вписать схему" }).click();
  await wait(5000);
  await shot("editor");
  await page.emulateMedia({ colorScheme: "dark" });
  await wait(800);
  await shot("editor-dark");
  console.log("Снимки сохранены в docs/screenshots");
} finally {
  await browser.close();
  await cleanup();
}
