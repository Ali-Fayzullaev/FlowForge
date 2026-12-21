// Проверка типов Edge Functions в Deno: каждая папка supabase/functions/<имя>
// с index.ts проверяется со своей картой импортов deno.json.
import { execSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "./lib/env.mjs";

const DENO = "deno@2.5.6";
const dir = join(ROOT, "supabase", "functions");
const functions = readdirSync(dir, { withFileTypes: true })
  .filter((d) => d.isDirectory() && !d.name.startsWith("_") && existsSync(join(dir, d.name, "index.ts")))
  .map((d) => d.name);

let failed = false;
for (const name of functions) {
  const cwd = join(dir, name);
  try {
    // Команда собрана из констант, пользовательского ввода в ней нет.
    execSync(`pnpm dlx ${DENO} check --quiet --config deno.json index.ts`, { cwd, stdio: "inherit" });
    console.log(`✔ ${name}`);
  } catch {
    console.error(`✖ ${name}`);
    failed = true;
  }
}
process.exitCode = failed ? 1 : 0;
