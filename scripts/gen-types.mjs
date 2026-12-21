// pnpm db:types — генерация типов TypeScript из локальной схемы БД (ТЗ, раздел 8.3).
import { execSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { ROOT } from "./lib/env.mjs";

const output = execSync("pnpm exec supabase gen types typescript --schema public", {
  cwd: ROOT,
  encoding: "utf8",
  stdio: ["ignore", "pipe", "inherit"],
});

const target = resolve(ROOT, "packages/contracts/src/database.types.ts");
writeFileSync(
  target,
  `// Сгенерировано командой \`pnpm db:types\`. Не редактируйте вручную.\n${output.replace(/\r\n/g, "\n")}`,
);
execSync(`pnpm exec prettier --write "${target}"`, { cwd: ROOT, stdio: "ignore" });
console.log("✔ Типы БД обновлены: packages/contracts/src/database.types.ts");
