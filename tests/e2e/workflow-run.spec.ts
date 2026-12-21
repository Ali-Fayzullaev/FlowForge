import { expect, test, type Page } from "@playwright/test";
import { prepareOnboardedOwner, signIn } from "./fixtures";

// Этап 2: первый процесс из пустого кабинета и запуск, который завершается на сервере
// без открытой вкладки (матрица приёмки, A03 и A06 — базовая часть).
test.describe.configure({ mode: "serial" });
// Обзор процесса с формой запуска показывается на экранах уже 1024 px; шире — редактор (editor.spec.ts).
test.use({ viewport: { width: 900, height: 1000 } });

test.beforeAll(async () => {
  await prepareOnboardedOwner();
});

let workflowUrl = "";

/** Открывает процесс и ждёт гидратации: до неё кнопка запуска выключена. */
async function openWorkflow(page: Page) {
  await page.goto(workflowUrl);
  await expect(page.getByRole("button", { name: "Запустить" })).toBeEnabled();
}

test("пустой кабинет предлагает создать первый процесс", async ({ page }) => {
  await signIn(page);
  await expect(page.getByRole("heading", { name: "Процессов пока нет" })).toBeVisible();

  await page.getByRole("button", { name: "Создать первый процесс" }).click();
  await expect(page).toHaveURL(/\/workflows\/[0-9a-f-]{36}$/);
  workflowUrl = page.url();

  await expect(page.getByRole("heading", { name: "Первый процесс" })).toBeVisible();
  await expect(page.getByText("Включён")).toBeVisible();
  const steps = page.getByRole("region", { name: "Шаги" }).getByRole("listitem");
  await expect(steps).toHaveCount(2);
  await expect(steps.nth(0)).toContainText("Запуск вручную");
  await expect(steps.nth(1)).toContainText("Записать в журнал");
});

test("запуск завершается на сервере, даже если вкладку закрыли", async ({ page, context }) => {
  await signIn(page);
  await openWorkflow(page);

  await page.getByLabel("Входные данные (JSON)").fill('{ "id": "L-77", "name": "Тимур" }');
  await page.getByRole("button", { name: "Запустить" }).click();
  await expect(page).toHaveURL(/\/executions\/[0-9a-f-]{36}$/);
  const executionUrl = page.url();

  // Вкладка закрывается сразу после постановки в очередь.
  await page.close();

  const again = await context.newPage();
  await again.goto(executionUrl);
  await expect(again.getByText("Новая заявка L-77 от Тимур")).toBeVisible({ timeout: 20_000 });
  const steps = again.getByRole("region", { name: "Шаги" }).getByRole("listitem");
  await expect(steps).toHaveCount(2);
  await expect(steps.getByText("Завершён")).toHaveCount(2);
  await expect(again.getByRole("heading", { level: 1 }).locator("..")).toContainText("Завершён");

  await again.goto(workflowUrl);
  await expect(again.getByRole("region", { name: "Запуски процесса" }).getByRole("link")).toHaveCount(1);
});

test("ошибка шага показывает блок и отсутствующее поле", async ({ page }) => {
  await signIn(page);
  await openWorkflow(page);

  await page.getByLabel("Входные данные (JSON)").fill('{ "id": "L-78" }');
  await page.getByRole("button", { name: "Запустить" }).click();
  await expect(page).toHaveURL(/\/executions\/[0-9a-f-]{36}$/);

  const alert = page.getByRole("alert").filter({ hasText: "Нет нужного поля" });
  await expect(alert).toBeVisible({ timeout: 20_000 });
  await expect(alert).toContainText("Шаг «Записать в журнал»: Нет поля input.name.");
});

test("некорректный JSON не отправляется на сервер", async ({ page }) => {
  await signIn(page);
  await openWorkflow(page);

  await page.getByLabel("Входные данные (JSON)").fill("{ id: 1 }");
  await page.getByRole("button", { name: "Запустить" }).click();
  await expect(page.getByText(/^Некорректный JSON/)).toBeVisible();
  await expect(page).toHaveURL(workflowUrl);
  await expect(page.getByLabel("Входные данные (JSON)")).toHaveValue("{ id: 1 }");
});

test("процесс можно выключить, и тогда запуск недоступен", async ({ page }) => {
  await signIn(page);
  await openWorkflow(page);

  await page.getByRole("button", { name: "Выключить" }).click();
  await expect(page.getByText("Процесс выключен.", { exact: false }).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Запустить" })).toBeDisabled();

  await page.getByRole("button", { name: "Включить" }).click();
  await expect(page.getByRole("button", { name: "Запустить" })).toBeEnabled();
});
