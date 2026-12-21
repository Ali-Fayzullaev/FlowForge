import "server-only";
import type { TimezoneOption } from "@/components/forms/timezone-picker";
import { createClient } from "@/lib/supabase/server";
import { formatOffset } from "./timezone-format";

/** Список зон из PostgreSQL: те же правила, что использует сервер при проверке. */
export async function listTimezones(): Promise<TimezoneOption[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("list_timezones");
  if (error) throw new Error("Не удалось загрузить список часовых поясов.", { cause: error });
  return data.map((row) => ({ name: row.name, offset: formatOffset(row.utc_offset) }));
}
