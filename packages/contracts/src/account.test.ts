import { describe, expect, it } from "vitest";
import {
  changePasswordSchema,
  loginInputSchema,
  setupInputSchema,
  timezoneSchema,
  workspaceSettingsSchema,
} from "./account.ts";

describe("loginInputSchema", () => {
  it("нормализует email", () => {
    const result = loginInputSchema.parse({ email: "  Owner@FlowForge.Test ", password: "x" });
    expect(result.email).toBe("owner@flowforge.test");
  });

  it("сообщает о неверном email по-русски", () => {
    const result = loginInputSchema.safeParse({ email: "owner", password: "x" });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe("Проверьте формат email.");
  });

  it("требует пароль", () => {
    expect(loginInputSchema.safeParse({ email: "a@b.co", password: "" }).success).toBe(false);
  });
});

describe("timezoneSchema", () => {
  it.each(["UTC", "Asia/Almaty", "America/Argentina/Buenos_Aires", "Etc/GMT+5"])("принимает %s", (tz) => {
    expect(timezoneSchema.safeParse(tz).success).toBe(true);
  });

  it.each(["", "Almaty", "Asia/Almaty; drop table", "../etc/passwd"])("отклоняет %j", (tz) => {
    expect(timezoneSchema.safeParse(tz).success).toBe(false);
  });
});

describe("setupInputSchema", () => {
  it("обрезает пробелы в имени и отклоняет пустое имя", () => {
    expect(setupInputSchema.parse({ displayName: "  Алия ", timezone: "Asia/Almaty" }).displayName).toBe("Алия");
    expect(setupInputSchema.safeParse({ displayName: "   ", timezone: "UTC" }).success).toBe(false);
  });

  it("ограничивает длину имени 80 символами", () => {
    expect(setupInputSchema.safeParse({ displayName: "я".repeat(81), timezone: "UTC" }).success).toBe(false);
  });
});

describe("workspaceSettingsSchema", () => {
  const base = {
    workspaceId: "5b0a5c7e-7d7a-4d36-9a0b-6f4f6a1d2c3e",
    name: "Пространство",
    timezone: "UTC",
    storePayloads: true,
  };

  it.each([1, 7, 30, "7"])("принимает срок хранения %j", (retentionDays) => {
    expect(workspaceSettingsSchema.safeParse({ ...base, retentionDays }).success).toBe(true);
  });

  it.each([0, 14, 365])("отклоняет срок хранения %j", (retentionDays) => {
    expect(workspaceSettingsSchema.safeParse({ ...base, retentionDays }).success).toBe(false);
  });
});

describe("changePasswordSchema", () => {
  it("требует совпадения подтверждения", () => {
    const result = changePasswordSchema.safeParse({
      currentPassword: "old-password",
      newPassword: "new-password",
      confirmPassword: "other",
    });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(["confirmPassword"]);
  });

  it("запрещает повторять действующий пароль", () => {
    const result = changePasswordSchema.safeParse({
      currentPassword: "same-password",
      newPassword: "same-password",
      confirmPassword: "same-password",
    });
    expect(result.success).toBe(false);
  });

  it("требует минимум 8 символов", () => {
    expect(
      changePasswordSchema.safeParse({ currentPassword: "a", newPassword: "short", confirmPassword: "short" }).success,
    ).toBe(false);
  });
});
