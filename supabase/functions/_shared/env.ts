/**
 * Ключи, которые Supabase передаёт в Edge Functions. Новые проекты получают
 * SUPABASE_SECRET_KEYS и SUPABASE_PUBLISHABLE_KEYS (JSON), старые — легаси-ключи.
 */
function fromKeySet(name: string): string | undefined {
  const raw = Deno.env.get(name);
  if (!raw) return undefined;
  try {
    const parsed = JSON.parse(raw) as Record<string, string>;
    return parsed.default ?? Object.values(parsed)[0];
  } catch {
    return undefined;
  }
}

function required(value: string | undefined, name: string): string {
  if (!value) throw new Error(`Не задана переменная окружения ${name}.`);
  return value;
}

export function supabaseUrl(): string {
  return required(Deno.env.get("SUPABASE_URL"), "SUPABASE_URL");
}

export function serviceKey(): string {
  return required(
    fromKeySet("SUPABASE_SECRET_KEYS") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),
    "SUPABASE_SECRET_KEYS",
  );
}

export function publishableKey(): string {
  return required(
    fromKeySet("SUPABASE_PUBLISHABLE_KEYS") ?? Deno.env.get("SUPABASE_ANON_KEY"),
    "SUPABASE_PUBLISHABLE_KEYS",
  );
}
