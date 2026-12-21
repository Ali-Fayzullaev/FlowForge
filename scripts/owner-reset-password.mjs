// pnpm owner:reset-password — локальное восстановление пароля администратором (ТЗ, раздел 2.1).
import { createAdminClient, findUserByEmail, MIN_PASSWORD } from "./lib/admin.mjs";
import { ask, askHidden } from "./lib/prompt.mjs";

class ScriptError extends Error {}

async function main() {
  const admin = createAdminClient();

  const email = (await ask("Email учётной записи: ")).toLowerCase();
  const user = await findUserByEmail(admin, email);
  if (!user) {
    throw new ScriptError("Учётная запись не найдена.");
  }

  const password = await askHidden(`Новый пароль (не короче ${MIN_PASSWORD} символов): `);
  if (password.length < MIN_PASSWORD) {
    throw new ScriptError(`Пароль должен содержать не меньше ${MIN_PASSWORD} символов.`);
  }
  if ((await askHidden("Повторите пароль: ")) !== password) {
    throw new ScriptError("Пароли не совпадают.");
  }

  const { error } = await admin.auth.admin.updateUserById(user.id, { password });
  if (error) {
    throw new ScriptError(`Не удалось сменить пароль: ${error.message}`);
  }
  console.log("✔ Пароль обновлён. Действующие сессии завершатся при следующем обновлении токена.");
}

main().catch((error) => {
  console.error(`✖ ${error instanceof ScriptError ? error.message : (error?.stack ?? error)}`);
  process.exitCode = 1;
});
