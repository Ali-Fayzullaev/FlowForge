import { z } from "zod";

/**
 * Публичная конфигурация браузера: только URL Supabase и publishable key
 * (ТЗ, раздел 11.1). Обращение к process.env.NEXT_PUBLIC_* записано явно,
 * чтобы Next.js встроил значения в клиентскую сборку.
 */
const publicEnvSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.url({
    error: "NEXT_PUBLIC_SUPABASE_URL не задан. Заполните .env.local в корне репозитория (см. .env.example).",
  }),
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z
    .string({
      error: "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY не задан. Заполните .env.local в корне репозитория.",
    })
    .min(20, "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY выглядит неполным."),
});

export type PublicEnv = z.infer<typeof publicEnvSchema>;

let cached: PublicEnv | undefined;

/** Установка на этом компьютере, а не с облачным Supabase. */
export function isLocalInstall(): boolean {
  return ["localhost", "127.0.0.1"].includes(new URL(getPublicEnv().NEXT_PUBLIC_SUPABASE_URL).hostname);
}

export function getPublicEnv(): PublicEnv {
  cached ??= publicEnvSchema.parse({
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  });
  return cached;
}
