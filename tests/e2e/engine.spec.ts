import { checkContract } from "./openapi";
import { test, expect, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { localAdmin, OWNER, prepareOnboardedOwner, signIn } from "./fixtures";
import delayed from "../../examples/order-delay.json";
import filter from "../../examples/order-filter.json";
import { executionDetailsSchema } from "../../packages/contracts/src/execution";

test.use({ viewport: { width: 1600, height: 960 } });
test.beforeAll(prepareOnboardedOwner);
test.setTimeout(110_000);

async function load(page: Page, file: string) {
  await page.goto("/workflows");
  await expect(page.getByRole("button", { name: "Новый процесс", exact: true })).toBeEnabled();
  await page.getByTestId("import-input").setInputFiles("examples/" + file + ".json");
  await expect(page.getByTestId("node-start")).toBeVisible({ timeout: 20_000 });
}
async function launch(page: Page, input?: unknown, step = false) {
  await page.getByRole("button", { name: step ? "Проверить шаг" : "Тест", exact: true }).click();
  if (input) await page.getByLabel("Входной JSON").fill(JSON.stringify(input));
  const region = page.getByRole("region", { name: "Результат теста" });
  const before = await region
    .getByRole("link")
    .getAttribute("href", { timeout: 100 })
    .catch(() => null);
  await page.getByRole("button", { name: "Запустить тест" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0, { timeout: 15000 });
  await expect(region.getByRole("link")).toBeVisible();
  if (before) await expect(region.getByRole("link")).not.toHaveAttribute("href", before);
  return region;
}

test("A06 · импорт и пять наборов данных, изолированный тест и A04", async ({ page }) => {
  await signIn(page);
  await load(page, "lead-routing");
  for (const [budget, message] of [
    [120000, "Срочная заявка L-42 от Алия"],
    [100000, "Срочная заявка L-42 от Алия"],
    [99999, "Обычная заявка L-42"],
    ["120000", "TYPE_MISMATCH"],
    [undefined, "MISSING_FIELD"],
  ] as const) {
    const details = await launch(page, { id: "L-42", name: "Алия", budget });
    await expect(details).toContainText(message, { timeout: 20000 });
    await expect(details.locator("details")).toHaveCount(typeof budget === "number" ? 4 : budget ? 3 : 2);
  }
  await page.getByTestId("node-priority").click();
  const result = await launch(page, { budget: 100000 }, true);
  await expect(result).toContainText("Да", { timeout: 15000 });
  await expect(result.locator("details")).toHaveCount(1);
  await page.getByTestId("node-standard").click();
  await page.getByLabel("Сообщение", { exact: true }).fill("{{steps.urgent.output.id}}");
  await expect(page.getByLabel("Замечания")).toContainText("не выполняется");
  await page.getByRole("button", { name: "Опубликовать" }).click();
  await expect(page.getByText("Исправьте замечания перед публикацией.")).toBeVisible();
});

test("VIP и обычный заказ, выбор полей предыдущего шага", async ({ page }) => {
  await signIn(page);
  await load(page, "order-vip");
  await page.getByTestId("node-priority").click();
  await page.getByRole("button", { name: "Переменная" }).first().click();
  await page.getByRole("button", { name: "steps.prepare.output.amount", exact: true }).click();
  await expect(page.getByLabel("Что сравнить", { exact: true })).toHaveValue("{{steps.prepare.output.amount}}");
  const region = await launch(page);
  await expect(region).toContainText("VIP-заказ O-42", { timeout: 20000 });
  await page.getByRole("button", { name: "Вписать схему" }).click();
  await expect(page.getByText("Процесс импортирован как черновик")).toHaveCount(0);
  await page.waitForTimeout(450);
  if (process.env.FLOWFORGE_SCREENSHOT) await page.screenshot({ path: "docs/screenshots/automation.png" });
  await expect(await launch(page, { id: "O-43", amount: 500 })).toContainText("Обычный заказ O-43", { timeout: 20000 });
});

async function api() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;
  const db = createClient(url, key, { auth: { persistSession: false } });
  const { data, error } = await db.auth.signInWithPassword(OWNER);
  if (error) throw error;
  async function command(path: string, body: unknown, method = "POST", request = crypto.randomUUID()) {
    const response = await fetch(url + "/functions/v1/api/" + path, {
      method,
      headers: {
        "content-type": "application/json",
        authorization: "Bearer " + data.session!.access_token,
        apikey: key,
        "Idempotency-Key": request,
      },
      body: JSON.stringify(body),
    });
    const json = await response.json();
    checkContract("api/" + path, method, body, response.status, json);
    expect(response.ok, JSON.stringify(json.error)).toBe(true);
    return json;
  }
  async function details(id: string) {
    const { data, error } = await db.rpc("get_execution_details", { p_execution_id: id });
    if (error) throw error;
    return executionDetailsSchema.parse(data);
  }
  async function until(id: string, status: string) {
    await expect
      .poll(async () => (await details(id)).status, { timeout: 65000, intervals: [250, 500, 1000] })
      .toBe(status);
    return details(id);
  }
  async function create(graph: unknown) {
    const workflow = await command("workflows", { workspaceId: process.env.E2E_WORKSPACE, name: "Магазин", graph });
    return "workflows/" + workflow.id + "/";
  }
  return { db, command, until, create, details };
}
test("A07, A15 · версии на паузе и отмена до пробуждения", async () => {
  const { create, command, until, details } = await api();
  const graph = structuredClone(delayed);
  graph.nodes[1]!.config.seconds = 8;
  const path = await create(graph);
  await command(path + "publish", { expectedRevision: 1 });
  await command(path + "state", { action: "activate" });
  const run = async () => (await command(path + "run", { input: graph.nodes[0]!.config.sample })).executionId;
  const external = await create({
    ...graph,
    nodes: [
      ...graph.nodes.slice(0, 2),
      { ...graph.nodes[2], type: "http", config: { service: "receiver", method: "GET", path: "/ok" } },
    ],
  });
  await command(external + "publish", { expectedRevision: 1 });
  await command(external + "state", { action: "activate" });
  const stopHttp = (await command(external + "run", { input: {} })).executionId;
  const first = await run(),
    stop = await run();
  await until(stopHttp, "waiting");
  await command("executions/" + stopHttp + "/cancel", {});
  await until(first, "waiting");
  await until(stop, "waiting");
  await command("executions/" + stop + "/cancel", {});
  graph.nodes[2]!.config.message = "Версия 2";
  graph.nodes[1]!.config.seconds = 1;
  await command(path.slice(0, -1), { graph, expectedRevision: 1 }, "PATCH");
  await command(path + "publish", { expectedRevision: 2 });
  const second = await run();
  const newer = await until(second, "succeeded");
  expect(newer.versionNumber).toBe(2);
  expect(newer.attempts.at(-1)?.note?.message).toBe("Версия 2");
  const older = await until(first, "succeeded");
  expect(older.versionNumber).toBe(1);
  expect(older.attempts.at(-1)?.note?.message).toContain("O-42");
  expect(Date.parse(older.finishedAt!) - Date.parse(older.createdAt)).toBeGreaterThanOrEqual(8000);
  const http = await details(stopHttp);
  expect(http.status).toBe("cancelled");
  expect(http.attempts.map((a) => a.nodeType)).toEqual(["manual", "delay"]);
  const cancelled = await details(stop);
  expect(cancelled.status).toBe("cancelled");
  expect(cancelled.attempts.map((a) => a.nodeType)).toEqual(["manual", "delay"]);
});
test("A20 · город, остановка filtered и идемпотентный повтор", async () => {
  const { create, command, until } = await api();
  const path = await create(filter);
  const execute = async (city: string) =>
    until(
      (await command(path + "test", { expectedRevision: 1, input: { id: "O-23", city } })).executionId,
      "succeeded",
    );
  const yes = await execute("Алматы");
  expect(yes.attempts.at(-1)?.note?.message).toContain("Алматы");
  const no = await execute("Астана");
  expect(no.outcome).toBe("filtered");
  expect(no.attempts).toHaveLength(2);
  const key = crypto.randomUUID();
  const retry = () => command("executions/" + no.id + "/retry", { confirm: true }, "POST", key);
  const [a, b] = await Promise.all([retry(), retry()]);
  expect(a.executionId).toBe(b.executionId);
  expect(a.executionId).not.toBe(no.id);
  const copy = await until(a.executionId, "succeeded");
  expect(copy.retryOf).toBe(no.id);
  expect(copy.outcome).toBe("filtered");
  expect(copy.trigger).toEqual(no.trigger);
});

test("A08, A09, A22 · одновременная доставка, ротация, лимит", async () => {
  const { create, command, until } = await api();
  const path = await create({
    ...filter,
    nodes: [{ ...filter.nodes[0], type: "webhook", config: {} }, ...filter.nodes.slice(1)],
  });
  await command(path + "publish", { expectedRevision: 1 });
  const hook = await command(path + "state", { action: "activate" });
  expect(typeof hook.secret).toBe("string");
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL + "/functions/v1/hook/" + hook.publicId;
  const send = async (secret: string, city = "Алматы", key = "event-001") => {
    const r = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Idempotency-Key": key, "X-FlowForge-Secret": secret },
      body: JSON.stringify({ id: "O-1", city }),
    });
    const result = await r.json();
    checkContract("hook/" + hook.publicId, "POST", { id: "O-1", city }, r.status, result);
    return { status: r.status, body: result };
  };
  const results = await Promise.all(Array.from({ length: 20 }, () => send(hook.secret)));
  expect(results.map((r) => r.status)).toEqual(Array(20).fill(202));
  expect(new Set(results.map((r) => r.body.executionId)).size).toBe(1);
  expect(results.filter((r) => !r.body.duplicate)).toHaveLength(1);
  expect((await until(results[0]!.body.executionId, "succeeded")).attempts).toHaveLength(3);
  expect((await send(hook.secret, "Астана")).status).toBe(409);
  const rotated = await command(path + "webhook/rotate", { confirm: true });
  expect((await send(hook.secret)).status).toBe(404);
  await command(path + "state", { action: "deactivate" });
  expect((await send(rotated.secret)).status).toBe(404);
  await command(path + "state", { action: "activate" });
  for (let i = 0; i < 4; i++) await Promise.all(Array.from({ length: 10 }, () => send(rotated.secret)));
  expect((await send(rotated.secret, "Алматы", "event-002")).status).toBe(429);
  await expect
    .poll(async () => (await send(rotated.secret, "Алматы", "event-002")).status, { timeout: 75000, intervals: [5000] })
    .toBe(202);
});
test("A10 · планировщик с закрытой вкладкой и три даты предпросмотра", async ({ page, context }) => {
  test.setTimeout(145000);
  await signIn(page);
  const { db, create, command, details } = await api();
  const time = new Date(Date.now() + 75000).toISOString().slice(11, 16);
  const config = { time, timezone: "UTC", weekdays: [1, 2, 3, 4, 5, 6, 7] };
  const { dates } = await command("schedules/preview", config);
  expect(dates).toHaveLength(3);
  const path = await create({
    schemaVersion: 1,
    nodes: [
      { ...filter.nodes[0], type: "schedule", config },
      { ...filter.nodes[2], config: { message: "Сводка {{input.timezone}}" } },
    ],
    edges: [{ id: "e", from: "start", to: "done", port: "next" }],
  });
  await page.goto("/" + path.slice(0, -1));
  await page.getByTestId("node-start").click();
  await page.getByRole("button", { name: "Ближайшие запуски" }).click();
  await expect(page.getByLabel("Параметры").locator("time")).toHaveCount(3);
  await command(path + "publish", { expectedRevision: 1 });
  await command(path + "state", { action: "activate" });
  await page.close();
  const runs = async () =>
    (await db.from("executions").select("id,status").eq("workflow_id", path.split("/")[1]!).throwOnError()).data!;
  await expect.poll(async () => (await runs())[0]?.status, { timeout: 110000, intervals: [2000] }).toBe("succeeded");
  const records = await runs();
  expect(records).toHaveLength(1);
  const execution = await details(records[0]!.id);
  expect(Date.parse(execution.startedAt!) - Date.parse(dates[0])).toBeLessThan(90000);
  expect(Date.parse((execution.trigger as { scheduledAt: string }).scheduledAt)).toBe(Date.parse(dates[0]));
  const again = await context.newPage();
  await again.goto("/executions/" + execution.id);
  await expect(again.getByText("Сводка UTC")).toBeVisible();
});

test("A12, A13, A18 · ответы HTTP и потеря подтверждения", async () => {
  const { command, create, until } = await api();
  async function run(path: string, status: string, method = "GET") {
    const graph = {
      schemaVersion: 1,
      nodes: [
        filter.nodes[0],
        { ...filter.nodes[1], type: "http", config: { method, path, service: "receiver", params: {}, body: {} } },
      ],
      edges: [filter.edges[0]],
    };
    const base = await create(graph);
    await command(base + "publish", { expectedRevision: 1 });
    await command(base + "state", { action: "activate" });
    const ex = await command(base + "run", { input: {} });
    return until(ex.executionId, status);
  }
  const [ok, bad, large, redirect, post, rate] = await Promise.all([
    run("/retry", "succeeded"),
    run("/reject", "failed"),
    run("/large", "failed"),
    run("/redirect", "failed"),
    run("/lost", "uncertain", "POST"),
    run("/limit", "succeeded"),
  ]);
  expect(ok.attempts.slice(1).map((a) => a.errorCode)).toEqual(["HTTP_503", "HTTP_503", null]);
  expect(bad.attempts).toHaveLength(2);
  expect(bad.errorCode).toBe("HTTP_400");
  expect(large.errorCode).toBe("OUTPUT_TOO_LARGE");
  expect(redirect.errorCode).toBe("REDIRECT_BLOCKED");
  expect(post.attempts).toHaveLength(2);
  expect(rate.attempts[1]?.errorCode).toBe("HTTP_429");
});
test("A17, A19 · Vault и имитации без отправок", async () => {
  const { command, create, until } = await api();
  const workspaceId = process.env.E2E_WORKSPACE;
  const secret = crypto.randomUUID();
  const connection = await command("credentials", { workspaceId, provider: "telegram", name: "Тест", secret });
  expect(JSON.stringify(connection)).not.toContain(secret);
  const base = await create({
    schemaVersion: 1,
    nodes: [
      filter.nodes[0],
      { ...filter.nodes[1], type: "http", config: { service: "github", method: "GET", path: "/user" } },
      {
        ...filter.nodes[2],
        type: "telegram",
        config: { credentialId: connection.id, chatId: "@example", text: "Проверка {{trigger.id}}" },
      },
    ],
    edges: [filter.edges[0], { ...filter.edges[1], port: "next" }],
  });
  const { executionId } = await command(base + "test", { expectedRevision: 1, input: { id: 42 } });
  const result = await until(executionId, "succeeded");
  expect(result.attempts.slice(1).every((a) => a.note?.simulated)).toBe(true);
  expect(result.attempts[2]?.output).toMatchObject({ text: "Проверка 42" });
  expect(JSON.stringify(result)).not.toContain(secret);
});

test("Подключение Vault и тест HTTP в браузере", async ({ page }) => {
  await signIn(page);
  await page.goto("/credentials");
  await page.getByRole("button", { name: "Добавить подключение" }).click();
  await page.getByLabel("Название", { exact: true }).fill("Demo GitHub");
  const token = crypto.randomUUID();
  await page.getByLabel("Токен", { exact: true }).fill(token);
  await page.getByRole("button", { name: "Сохранить", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Demo GitHub" })).toBeVisible();
  await expect(page.locator("body")).not.toContainText(token);
  await load(page, "http-retry");
  await page.getByTestId("node-filter").click();
  await expect(page.getByRole("combobox", { name: "Запрос", exact: true })).toHaveValue("GET /retry");
  const result = await launch(page);
  await expect(result).toContainText("Тестовый HTTP-запрос, отправки не было", { timeout: 15000 });
  await page.getByRole("combobox", { name: "Запрос", exact: true }).selectOption("GET /ok");
  await page.getByRole("button", { name: "Проверить шаг" }).click();
  await page.getByLabel("Реальная отправка только в этом тесте").check();
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Запустить тест" }).click();
  await expect(result).toContainText("GET /ok · 200", { timeout: 20000 });
});

test("A16 · журнал, опрос без WebSocket и восстановление подписки", async ({ page }) => {
  const { create, command, until } = await api();
  const path = await create(filter);
  const workflowId = path.split("/")[1]!;
  await signIn(page);
  let block = true;
  await page.routeWebSocket(/realtime.*websocket/, (socket) => {
    if (block) void socket.close({ code: 1011, reason: "test disconnect" });
    else socket.connectToServer();
  });
  await page.goto("/executions?workflowId=" + workflowId + "&source=test");
  await expect(page.getByText("Опрос каждые 5 с")).toBeVisible();
  const { executionId } = await command(path + "test", {
    expectedRevision: 1,
    input: { id: "HISTORY-1", city: "Алматы" },
  });
  await until(executionId, "succeeded");
  const link = page.locator('a[href="/executions/' + executionId + '"]');
  await expect(link).toContainText("Завершён", { timeout: 20000 });
  block = false;
  await expect(page.getByText("В реальном времени")).toBeVisible({ timeout: 40000 });
  await expect(link).toHaveCount(1);
  if (process.env.FLOWFORGE_HISTORY_SHOT) await page.screenshot({ path: "docs/screenshots/history.png" });
  await page.getByRole("combobox", { name: "Статус", exact: true }).selectOption("failed");
  await page.getByRole("button", { name: "Применить" }).click();
  await expect(page.getByRole("heading", { name: "Нет запусков" })).toBeVisible();
  await page.getByRole("combobox", { name: "Статус", exact: true }).selectOption("succeeded");
  await page.getByRole("button", { name: "Применить" }).click();
  await link.click();
  await expect(page.getByLabel("Снимок схемы")).toContainText("3 из 3");
  await page.getByText("Проверить черновик с этим входом").click();
  await expect(page.getByLabel("Входной JSON")).toHaveValue(/HISTORY-1/);
});

test("A02 · чужие данные закрыты в Data API, RPC, Edge и Realtime", async () => {
  const { command, create, db, until } = await api();
  const admin = localAdmin();
  const workspace = crypto.randomUUID();
  const account = { email: "reader-" + crypto.randomUUID() + "@flowforge.test", password: crypto.randomUUID() };
  const user = await admin.auth.admin.createUser({ ...account, email_confirm: true });
  if (!user.data.user) throw user.error;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;
  const foreign = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  try {
    await admin.from("workspaces").insert({ id: workspace, name: "B" }).throwOnError();
    await admin
      .from("workspace_members")
      .insert({ workspace_id: workspace, user_id: user.data.user.id, role: "owner" })
      .throwOnError();
    const session = await foreign.auth.signInWithPassword(account);
    if (session.error) throw session.error;
    const path = await create(filter);
    const id = path.split("/")[1]!;
    const credential = await command("credentials", {
      workspaceId: process.env.E2E_WORKSPACE,
      name: "A02-" + crypto.randomUUID(),
      provider: "github",
      secret: crypto.randomUUID(),
    });
    const events: string[] = [];
    async function subscribe(client: typeof db, tag: string) {
      const { data } = await client.auth.getSession();
      if (!data.session) throw Error("Session missing");
      await client.realtime.setAuth(data.session.access_token);
      await new Promise<void>((resolve, reject) => {
        client
          .channel("A02-" + tag)
          .on(
            "postgres_changes",
            { event: "INSERT", schema: "public", table: "executions", filter: "workflow_id=eq." + id },
            () => events.push(tag),
          )
          .subscribe((status) => {
            if (status === "SUBSCRIBED") resolve();
            if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") reject(new Error(status));
          });
      });
    }
    try {
      await Promise.all([subscribe(db, "own"), subscribe(foreign, "other")]);
      const { executionId } = await command(path + "test", { input: { city: "Астана" }, expectedRevision: 1 });
      await until(executionId, "succeeded");
      for (const [table, column, value] of [
        ["workflows", "id", id],
        ["credentials", "id", credential.id],
        ["executions", "id", executionId],
        ["step_attempts", "execution_id", executionId],
      ] as const) {
        expect((await foreign.from(table).select("*").eq(column, value).throwOnError()).data).toEqual([]);
      }
      expect((await foreign.rpc("get_execution_details", { p_execution_id: executionId })).error?.message).toBe(
        "NOT_FOUND",
      );
      for (const [route, payload] of [
        [path + "test", { expectedRevision: 1, input: {} }],
        ["executions/" + executionId + "/cancel", {}],
        ["credentials/" + credential.id + "/dependencies", { workspaceId: workspace }],
      ]) {
        const res = await fetch(url + "/functions/v1/api/" + route, {
          method: "POST",
          headers: {
            authorization: "Bearer " + session.data.session.access_token,
            apikey: key,
            "Content-Type": "application/json",
            "Idempotency-Key": crypto.randomUUID(),
          },
          body: JSON.stringify(payload),
        });
        expect([403, 404]).toContain(res.status);
      }
      await expect.poll(() => [...events], { timeout: 20000 }).toContain("own");
      expect(events).toEqual(["own"]);
    } finally {
      await Promise.all([db.removeAllChannels(), foreign.removeAllChannels()]);
    }
  } finally {
    await admin.from("workspaces").delete().eq("id", workspace).throwOnError();
    await admin.auth.admin.deleteUser(user.data.user.id);
  }
});

test("Клавиатура · вход, создание из примера, сохранение, тест и ошибка", async ({ page }) => {
  await page.goto("/login");
  const email = page.getByLabel("Email");
  await email.pressSequentially(OWNER.email);
  await email.press("Tab");
  const pass = page.getByLabel("Пароль");
  await expect(pass).toBeFocused();
  await pass.pressSequentially(OWNER.password);
  await pass.press("Enter");
  await expect(page).toHaveURL(/dashboard$/);
  const examples = page.getByRole("button", { name: "Примеры" });
  await expect(examples).toBeEnabled();
  async function tabTo(locator: ReturnType<Page["getByRole"]>) {
    for (let i = 0; i < 60; i++) {
      if (await locator.evaluate((el) => el === document.activeElement)) return;
      await page.keyboard.press("Tab");
    }
    await expect(locator).toBeFocused();
  }
  await tabTo(examples);
  await page.keyboard.press("Enter");
  await page.keyboard.press("Home");
  await page.keyboard.press("Enter");
  const name = page.getByRole("textbox", { name: "Название процесса" });
  await expect(name).toBeVisible();
  await tabTo(name);
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.insertText("Проверка с клавиатуры");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("save-status")).toHaveText("Сохранено", { timeout: 15000 });
  const start = page.getByRole("button", { name: "Тест", exact: true });
  await tabTo(start);
  await page.keyboard.press("Enter");
  const input = page.getByLabel("Входной JSON");
  await expect(input).toBeVisible();
  await tabTo(input);
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.insertText("{}");
  await tabTo(page.getByRole("button", { name: "Запустить тест" }));
  await page.keyboard.press("Enter");
  const result = page.getByRole("region", { name: "Результат теста" });
  await expect(result).toContainText("MISSING_FIELD", { timeout: 20000 });
  await tabTo(result.getByRole("link"));
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/executions\//);
  await expect(page.getByRole("alert").filter({ hasText: "Шаг" })).toBeVisible();
});
