// pnpm owner:init — создание владельца установки (ТЗ, раздел 2.1).
//
// Открытая регистрация отключена. Скрипт создаёт учётную запись через
// Auth Admin API, затем функция admin_bootstrap_owner в одной транзакции
// закрепляет владельца, создаёт личное пространство и членство Owner.
// Повторный запуск восстанавливает недостающие записи и не меняет пароль.
//
// Неинтерактивный режим (CI, демо-стенд): FLOWFORGE_OWNER_EMAIL и FLOWFORGE_OWNER_PASSWORD.
import { createAdminClient, findUserByEmail, EMAIL_RE, MIN_PASSWORD } from "./lib/admin.mjs";
import { ask, askHidden } from "./lib/prompt.mjs";

class ScriptError extends Error {}

async function main() {
  const admin = createAdminClient();
  console.log("\nFlowForge · создание владельца установки\n");

  const email = (process.env.FLOWFORGE_OWNER_EMAIL ?? (await ask("Email владельца: "))).trim().toLowerCase();
  if (!EMAIL_RE.test(email)) throw new ScriptError("Неверный формат email.");

  const { data: ownerId, error: ownerError } = await admin.rpc("admin_installation_owner");
  if (ownerError)
    throw new ScriptError(`Не удалось проверить установку: ${ownerError.message}. Применены ли миграции?`);

  let user = await findUserByEmail(admin, email);

  // Отказываем до создания учётной записи, чтобы не оставлять лишних пользователей.
  if (ownerId && ownerId !== user?.id) {
    throw new ScriptError("У установки уже есть другой владелец. Второго владельца создать нельзя.");
  }

  if (user) {
    console.log("• Учётная запись уже существует. Пароль сохраняется без изменений.");
  } else {
    const password =
      process.env.FLOWFORGE_OWNER_PASSWORD ?? (await askHidden(`Пароль (не короче ${MIN_PASSWORD} символов): `));
    if (password.length < MIN_PASSWORD)
      throw new ScriptError(`Пароль должен содержать не меньше ${MIN_PASSWORD} символов.`);
    if (!process.env.FLOWFORGE_OWNER_PASSWORD && (await askHidden("Повторите пароль: ")) !== password) {
      throw new ScriptError("Пароли не совпадают.");
    }
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (error) throw new ScriptError(`Не удалось создать пользователя: ${error.message}`);
    user = data.user;
    console.log("• Учётная запись создана.");
  }

  const { data, error } = await admin.rpc("admin_bootstrap_owner", { p_user_id: user.id });
  if (error) {
    throw new ScriptError(
      error.message === "INSTALLATION_ALREADY_OWNED"
        ? "У установки уже есть другой владелец. Второго владельца создать нельзя."
        : `Не удалось закрепить владельца: ${error.message}`,
    );
  }

  console.log(
    data.created
      ? "✔ Владелец установки закреплён, личное пространство создано."
      : "✔ Записи владельца проверены и восстановлены.",
  );
  console.log("\nОткройте приложение и войдите с этим email. После входа укажите имя и часовой пояс.\n");
}

main().catch((error) => {
  console.error(`✖ ${error instanceof ScriptError ? error.message : (error?.stack ?? error)}`);
  process.exitCode = 1;
});
