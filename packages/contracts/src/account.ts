import { z } from "zod";

/**
 * Входы команд учётной записи и настроек (ТЗ, разделы 2.1 и 10.1).
 * Одни и те же схемы проверяют форму в браузере и данные на сервере.
 */

export const MIN_PASSWORD_LENGTH = 8;
export const RETENTION_DAYS = [1, 7, 30] as const;

const email = z
  .string({ error: "Введите email." })
  .trim()
  .toLowerCase()
  .min(1, "Введите email.")
  .pipe(z.email({ error: "Проверьте формат email." }));

const displayName = z
  .string({ error: "Введите имя." })
  .trim()
  .min(1, "Введите имя.")
  .max(80, "Имя должно быть не длиннее 80 символов.");

/** IANA-зона. Существование зоны окончательно проверяет PostgreSQL. */
export const timezoneSchema = z
  .string({ error: "Выберите часовой пояс." })
  .trim()
  .min(1, "Выберите часовой пояс.")
  .max(64)
  .regex(/^(UTC|[A-Za-z_]+(\/[A-Za-z0-9_+\-]+){1,2})$/, "Выберите часовой пояс из списка.");

const newPassword = z
  .string()
  .min(MIN_PASSWORD_LENGTH, `Пароль должен содержать не меньше ${MIN_PASSWORD_LENGTH} символов.`)
  .max(72, "Пароль должен быть не длиннее 72 символов.");

export const loginInputSchema = z.object({
  email,
  password: z.string().min(1, "Введите пароль."),
});
export type LoginInput = z.infer<typeof loginInputSchema>;

export const setupInputSchema = z.object({
  displayName,
  timezone: timezoneSchema,
});
export type SetupInput = z.infer<typeof setupInputSchema>;

export const profileSettingsSchema = z.object({
  displayName,
  timezone: timezoneSchema,
});
export type ProfileSettingsInput = z.infer<typeof profileSettingsSchema>;

export const workspaceSettingsSchema = z.object({
  workspaceId: z.uuid(),
  name: z.string().trim().min(1, "Введите название.").max(80, "Название должно быть не длиннее 80 символов."),
  timezone: timezoneSchema,
  retentionDays: z.coerce
    .number()
    .refine((v) => (RETENTION_DAYS as readonly number[]).includes(v), "Срок хранения может быть 1, 7 или 30 дней."),
  storePayloads: z.boolean(),
});
export type WorkspaceSettingsInput = z.infer<typeof workspaceSettingsSchema>;

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, "Введите действующий пароль."),
    newPassword,
    confirmPassword: z.string(),
  })
  .refine((v) => v.newPassword === v.confirmPassword, {
    path: ["confirmPassword"],
    message: "Пароли не совпадают.",
  })
  .refine((v) => v.newPassword !== v.currentPassword, {
    path: ["newPassword"],
    message: "Новый пароль должен отличаться от действующего.",
  });
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

/** Роли пространства (ТЗ, раздел 2.2). */
export const WORKSPACE_ROLES = ["owner", "admin", "editor", "viewer"] as const;
export type WorkspaceRole = (typeof WORKSPACE_ROLES)[number];

export const ROLE_LABELS: Record<WorkspaceRole, string> = {
  owner: "Владелец",
  admin: "Администратор",
  editor: "Редактор",
  viewer: "Наблюдатель",
};

/** Ответ функции get_session_context. */
export const sessionContextSchema = z.object({
  userId: z.uuid(),
  email: z.string().nullable(),
  displayName: z.string().nullable(),
  timezone: z.string().nullable(),
  onboarded: z.boolean(),
  workspace: z
    .object({
      id: z.uuid(),
      name: z.string(),
      timezone: z.string(),
      retentionDays: z.number().int(),
      storePayloads: z.boolean(),
      role: z.enum(WORKSPACE_ROLES),
    })
    .nullable(),
});
export type SessionContext = z.infer<typeof sessionContextSchema>;
