import { expect, test } from "@playwright/test";
import { OWNER } from "./fixtures";

test.describe.configure({ mode: "serial" });

test("неавторизованный пользователь попадает на вход с адресом возврата", async ({ page }) => {
  await page.goto("/settings");
  await expect(page).toHaveURL(/\/login\?next=%2Fsettings$/);
  await expect(page.getByRole("heading", { name: "Вход в FlowForge" })).toBeVisible();
});

test("ошибки входа понятны и не стирают email", async ({ page }) => {
  await page.goto("/login");
  await page.getByRole("button", { name: "Войти" }).click();
  await expect(page.getByText("Введите email.")).toBeVisible();

  await page.getByLabel("Email").fill(OWNER.email);
  await page.getByLabel("Пароль").fill("неверный-пароль");
  await page.getByRole("button", { name: "Войти" }).click();
  await expect(page.locator("form [role=alert]")).toHaveText("Неверный email или пароль.");
  await expect(page.getByLabel("Email")).toHaveValue(OWNER.email);
});

test("первый вход: настройка профиля, кабинет, настройки и выход", async ({ page }) => {
  await page.goto("/login?next=%2Fsettings");
  await page.getByLabel("Email").fill(OWNER.email);
  await page.getByLabel("Пароль").fill(OWNER.password);
  await page.getByRole("button", { name: "Войти" }).click();

  // Первый вход ведёт на /setup, часовой пояс определяется по браузеру.
  await expect(page).toHaveURL(/\/setup$/);
  await expect(page.getByRole("combobox", { name: "Часовой пояс" })).toContainText("Asia / Almaty", { timeout: 20000 });

  await page.getByRole("button", { name: "Продолжить" }).click();
  await expect(page.getByText("Введите имя.")).toBeVisible();

  await page.getByLabel("Как вас зовут").fill("Алия");
  await page.getByRole("button", { name: "Продолжить" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Алия");
  const summary = page.getByRole("region", { name: "Сводка пространства" });
  await expect(summary).toContainText("Включено процессов");
  await expect(summary).toContainText("Нет данных");

  // Настройки профиля сохраняются на сервере и переживают перезагрузку.
  await page.getByRole("link", { name: "Настройки" }).first().click();
  await expect(page.getByRole("heading", { name: "Настройки", level: 1 })).toBeVisible();
  const profile = page.getByRole("region", { name: "Профиль" });
  await profile.getByLabel("Имя").fill("Алия Сериккызы");
  await profile.getByRole("button", { name: "Сохранить профиль" }).click();
  await expect(profile.getByRole("status")).toHaveText("Профиль сохранён.");
  await page.reload();
  await expect(page.getByRole("region", { name: "Профиль" }).getByLabel("Имя")).toHaveValue("Алия Сериккызы");

  // Срок хранения истории — только допустимые значения.
  const workspace = page.getByRole("region", { name: "Рабочее пространство" });
  await workspace.getByText("30 дней").click();
  await workspace.getByRole("button", { name: "Сохранить пространство" }).click();
  await expect(workspace.getByRole("status")).toHaveText("Настройки пространства сохранены.");

  // Смена пароля требует действующий пароль.
  const password = page.getByRole("region", { name: "Пароль" });
  await password.getByLabel("Действующий пароль").fill("неверный-пароль");
  await password.getByLabel("Новый пароль", { exact: true }).fill("new-password-2026");
  await password.getByLabel("Повторите новый пароль").fill("new-password-2026");
  await password.getByRole("button", { name: "Сменить пароль" }).click();
  await expect(password.getByText("Неверный пароль.")).toBeVisible();

  // Выход завершает сессию: защищённые страницы снова требуют вход.
  await page.getByRole("button", { name: "Выйти из аккаунта" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login\?next=%2Fdashboard$/);
});

test("тема переключается и сохраняется", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill(OWNER.email);
  await page.getByLabel("Пароль").fill(OWNER.password);
  await page.getByRole("button", { name: "Войти" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);

  await page
    .getByRole("button", { name: /Меню учётной записи/ })
    .first()
    .click();
  await page.getByRole("radio", { name: "Тёмная тема" }).click();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await page.keyboard.press("Escape");
  await page.reload();
  await expect(page.locator("html")).toHaveClass(/dark/);
});
