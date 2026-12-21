import { expect, test, type Locator, type Page } from "@playwright/test";
import { prepareOnboardedOwner, signIn } from "./fixtures";

// Этап 3: визуальный редактор (матрица приёмки, A03–A05).
test.describe.configure({ mode: "serial" });
test.use({ viewport: { width: 1440, height: 900 } });

test.beforeAll(async () => {
  await prepareOnboardedOwner();
});

const canvas = (page: Page) => page.getByLabel("Холст процесса");
const node = (page: Page, id: string) => page.getByTestId(`node-${id}`);
const saveStatus = (page: Page) => page.getByTestId("save-status");

async function waitSaved(page: Page) {
  await expect(saveStatus(page)).toHaveText("Сохранено", { timeout: 10_000 });
}

/** Координаты блоков в системе холста: transform узла не зависит от масштаба и сдвига вида. */
async function positions(page: Page) {
  return page
    .locator(".react-flow__node")
    .evaluateAll((els) =>
      Object.fromEntries(els.map((el) => [el.getAttribute("data-id"), (el as HTMLElement).style.transform])),
    );
}

async function dragBy(page: Page, target: Locator, dx: number, dy: number) {
  const box = await target.boundingBox();
  if (!box) throw new Error("Блок не на экране.");
  await page.mouse.move(box.x + 40, box.y + 20);
  await page.mouse.down();
  await page.mouse.move(box.x + 40 + dx, box.y + 20 + dy, { steps: 8 });
  await page.mouse.up();
}

/** Список процессов после гидратации: до неё кнопки создания выключены. */
async function openList(page: Page) {
  await page.goto("/workflows");
  await expect(page.getByRole("button", { name: "Новый процесс", exact: true })).toBeEnabled();
}

async function openNewWorkflow(page: Page) {
  await openList(page);
  await page.getByRole("button", { name: "Новый процесс", exact: true }).click();
  await expect(page).toHaveURL(/\/workflows\/[0-9a-f-]{36}$/);
  await expect(canvas(page)).toBeVisible();
}

test("A03: сборка, перемещение, дублирование и отмена сохраняются после обновления", async ({ page }) => {
  await signIn(page);
  await openNewWorkflow(page);
  await expect(page.getByText("Схема пуста")).toBeVisible();

  await page.getByRole("button", { name: /^Вручную/ }).click();
  await expect(node(page, "manual")).toBeVisible();
  // Второй блок запуска добавить нельзя.
  await expect(page.getByRole("button", { name: /^Вручную/ })).toBeDisabled();

  const box = await canvas(page).boundingBox();
  if (!box) throw new Error("Холст не на экране.");
  await page
    .getByRole("button", { name: /^Журнал/ })
    .dragTo(canvas(page), { targetPosition: { x: box.width / 2 + 260, y: box.height / 2 + 80 } });
  await expect(node(page, "log")).toBeVisible();

  await node(page, "manual")
    .locator(".react-flow__handle.source")
    .dragTo(node(page, "log").locator(".react-flow__handle.target"));
  await expect(page.locator(".react-flow__edge")).toHaveCount(1);

  await node(page, "log").click();
  await page.getByLabel("Название шага").fill("Записать заявку");
  await page.getByLabel("Сообщение").fill("Заявка {{input.id}}");
  await expect(node(page, "log")).toContainText("Записать заявку");

  await dragBy(page, node(page, "log"), 120, 60);
  await page.keyboard.press("Control+d");
  await expect(node(page, "log_2")).toBeVisible();
  await page.keyboard.press("Control+z");
  await expect(node(page, "log_2")).toHaveCount(0);

  await waitSaved(page);
  const before = await positions(page);
  expect(Object.keys(before).sort()).toEqual(["log", "manual"]);

  await page.reload();
  await expect(node(page, "log")).toContainText("Записать заявку");
  await expect(page.locator(".react-flow__edge")).toHaveCount(1);
  expect(await positions(page)).toEqual(before);
});

test("A04: схема с замечаниями не публикуется, замечание ведёт к блоку", async ({ page }) => {
  await signIn(page);
  await openList(page);
  const graph = {
    schemaVersion: 1,
    name: "Схема с ошибками",
    nodes: [
      { id: "start", type: "manual", version: 1, position: { x: 0, y: 0 }, config: { sample: {} } },
      { id: "second", type: "manual", version: 1, position: { x: 0, y: 200 }, config: { sample: {} } },
      { id: "a", type: "log", version: 1, position: { x: 300, y: 0 }, config: { message: "A" } },
      { id: "b", type: "log", version: 1, position: { x: 600, y: 0 }, config: { message: "B" } },
      {
        id: "orphan",
        type: "log",
        version: 1,
        name: "Оторванный",
        position: { x: 300, y: 300 },
        config: { message: "?" },
      },
    ],
    edges: [
      { id: "e1", from: "start", port: "next", to: "a" },
      { id: "e2", from: "a", port: "next", to: "b" },
      { id: "e3", from: "b", port: "next", to: "a" },
    ],
  };
  await page.getByTestId("import-input").setInputFiles({
    name: "broken.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(graph)),
  });
  await expect(page).toHaveURL(/\/workflows\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("textbox", { name: "Название процесса" })).toHaveValue("Схема с ошибками");

  await page.getByRole("button", { name: "Опубликовать" }).click();
  await expect(page.getByText("Исправьте замечания перед публикацией.")).toBeVisible();
  const issues = page.getByRole("region", { name: "Проверка схемы" });
  await expect(issues).toBeVisible();
  await expect(issues.getByRole("button")).not.toHaveCount(0);

  await issues
    .getByRole("button", { name: /Оторванный/ })
    .first()
    .click();
  await expect(page.getByLabel("Название шага")).toHaveValue("Оторванный");
});

test("A05: сохранение одной ревизии из двух вкладок даёт конфликт без потери правок", async ({ page, context }) => {
  await signIn(page);
  await openNewWorkflow(page);
  const url = page.url();
  const other = await context.newPage();
  await other.goto(url);
  await expect(canvas(other)).toBeVisible();

  const nameA = page.getByRole("textbox", { name: "Название процесса" });
  await nameA.fill("Версия вкладки A");
  await nameA.press("Enter");
  await waitSaved(page);

  await other.getByRole("button", { name: /^Журнал/ }).click();
  const dialog = other.getByRole("dialog", { name: "Схему изменили в другой вкладке" });
  await expect(dialog).toBeVisible({ timeout: 10_000 });
  await expect(saveStatus(other)).toHaveText("Конфликт версий");

  await dialog.getByRole("button", { name: "Сохранить мою копию" }).click();
  await expect(other).toHaveURL(/\/workflows\/[0-9a-f-]{36}$/);
  await expect(other).not.toHaveURL(url);
  await expect(other.getByRole("textbox", { name: "Название процесса" })).toHaveValue("Новый процесс (копия)");
  await expect(node(other, "log")).toBeVisible();

  // Вкладка A ничего не потеряла.
  await page.reload();
  await expect(page.getByRole("textbox", { name: "Название процесса" })).toHaveValue("Версия вкладки A");
  await expect(node(page, "log")).toHaveCount(0);
});

test("A05: после конфликта можно загрузить свежую версию", async ({ page, context }) => {
  await signIn(page);
  await openNewWorkflow(page);
  const other = await context.newPage();
  await other.goto(page.url());
  await expect(canvas(other)).toBeVisible();

  await page.getByRole("button", { name: /^Вручную/ }).click();
  await waitSaved(page);

  await other.getByRole("button", { name: /^Журнал/ }).click();
  const dialog = other.getByRole("dialog", { name: "Схему изменили в другой вкладке" });
  await expect(dialog).toBeVisible({ timeout: 10_000 });
  await dialog.getByRole("button", { name: "Загрузить свежую версию" }).click();
  await expect(dialog).toBeHidden();
  await expect(node(other, "manual")).toBeVisible();
  await expect(node(other, "log")).toHaveCount(0);
  await expect(saveStatus(other)).toHaveText("Сохранено");
});

test("список процессов: поиск, переименование, архив и восстановление", async ({ page }) => {
  await signIn(page);
  await openList(page);
  const list = page.getByRole("list", { name: "Список процессов" });
  await expect(list.getByRole("listitem")).not.toHaveCount(0);

  await page.getByRole("searchbox", { name: "Найти процесс по названию" }).fill("вкладки a");
  await expect(list.getByRole("listitem")).toHaveCount(1);
  const row = list.getByRole("listitem").first();

  await row.getByRole("button", { name: /Действия с процессом/ }).click();
  await page.getByRole("menuitem", { name: "Переименовать" }).click();
  await page.getByRole("dialog").getByLabel("Название").fill("Заявки с сайта");
  await page.getByRole("dialog").getByRole("button", { name: "Сохранить" }).click();
  await expect(page.getByText("Название сохранено")).toBeVisible();

  await page.getByRole("searchbox", { name: "Найти процесс по названию" }).fill("заявки");
  await expect(list.getByText("Заявки с сайта")).toBeVisible();
  await list.getByRole("button", { name: /Действия с процессом «Заявки с сайта»/ }).click();
  await page.getByRole("menuitem", { name: "В архив" }).click();
  await expect(page.getByText("Процесс перенесён в архив")).toBeVisible();
  await expect(list).toHaveCount(0);

  await page.getByRole("tab", { name: /Архив/ }).click();
  await expect(page.getByRole("list", { name: "Список процессов" }).getByText("Заявки с сайта")).toBeVisible();
  await page.getByRole("button", { name: /Действия с процессом «Заявки с сайта»/ }).click();
  await page.getByRole("menuitem", { name: "Восстановить" }).click();
  await expect(page.getByText("Процесс восстановлен")).toBeVisible();
});
