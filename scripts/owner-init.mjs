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

const admin = createAdminClient();

console.log("\nFlowForge · создание владельца установки\n");

const email = (process.env.FLOWFORGE_OWNER_EMAIL ?? (await ask("Email владельца: "))).trim().toLowerCase();
if (!EMAIL_RE.test(email)) {
  console.error("✖ Неверный формат email.");
  process.exit(1);
}

let user = await findUserByEmail(admin, email);

if (user) {
  console.log("• Учётная запись уже существует. Пароль сохраняется без изменений.");
} else {
  const password = process.env.FLOWFORGE_OWNER_PASSWORD ?? (await askHidden(`Пароль (не короче ${MIN_PASSWORD} символов): `));
  if (password.length < MIN_PASSWORD) {
    console.error(`✖ Пароль должен содержать не меньше ${MIN_PASSWORD} символов.`);
    process.exit(1);
  }
  if (!process.env.FLOWFORGE_OWNER_PASSWORD) {
    const confirm = await askHidden("Повторите пароль: ");
    if (confirm !== password) {
      console.error("✖ Пароли не совпадают.");
      process.exit(1);
    }
  }
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error) {
    console.error(`✖ Не удалось создать пользователя: ${error.message}`);
    process.exit(1);
  }
  user = data.user;
  console.log("• Учётная запись создана.");
}

const { data, error } = await admin.rpc("admin_bootstrap_owner", { p_user_id: user.id });
if (error) {
  if (error.message === "INSTALLATION_ALREADY_OWNED") {
    console.error("✖ У установки уже есть другой владелец. Второго владельца создать нельзя.");
  } else {
    console.error(`✖ Не удалось закрепить владельца: ${error.message}`);
  }
  process.exit(1);
}

console.log(data.created ? "✔ Владелец установки закреплён, личное пространство создано." : "✔ Записи владельца проверены и восстановлены.");
console.log("\nОткройте приложение и войдите с этим email. После входа укажите имя и часовой пояс.\n");
