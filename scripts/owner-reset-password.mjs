// pnpm owner:reset-password — локальное восстановление пароля администратором (ТЗ, раздел 2.1).
import { createAdminClient, findUserByEmail, MIN_PASSWORD } from "./lib/admin.mjs";
import { ask, askHidden } from "./lib/prompt.mjs";

const admin = createAdminClient();

const email = (await ask("Email учётной записи: ")).toLowerCase();
const user = await findUserByEmail(admin, email);
if (!user) {
  console.error("✖ Учётная запись не найдена.");
  process.exit(1);
}

const password = await askHidden(`Новый пароль (не короче ${MIN_PASSWORD} символов): `);
if (password.length < MIN_PASSWORD) {
  console.error(`✖ Пароль должен содержать не меньше ${MIN_PASSWORD} символов.`);
  process.exit(1);
}
if ((await askHidden("Повторите пароль: ")) !== password) {
  console.error("✖ Пароли не совпадают.");
  process.exit(1);
}

const { error } = await admin.auth.admin.updateUserById(user.id, { password });
if (error) {
  console.error(`✖ Не удалось сменить пароль: ${error.message}`);
  process.exit(1);
}
console.log("✔ Пароль обновлён. Действующие сессии завершатся при следующем обновлении токена.");
