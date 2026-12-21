import { describe, expect, it } from "vitest";
import { greeting } from "./format";
import { formatOffset } from "./data/timezone-format";

describe("greeting", () => {
  // 03:30 UTC = 08:30 в Алматы (UTC+5) и 22:30 предыдущего дня в Нью-Йорке.
  const instant = new Date("2026-12-21T03:30:00Z");

  it("учитывает часовой пояс пользователя", () => {
    expect(greeting(instant, "Asia/Almaty")).toBe("Доброе утро");
    expect(greeting(instant, "America/New_York")).toBe("Добрый вечер");
    expect(greeting(instant, "UTC")).toBe("Доброй ночи");
  });
});

describe("formatOffset", () => {
  it.each([
    ["06:00:00", "UTC+06:00"],
    ["-03:30:00", "UTC−03:30"],
    ["00:00:00", "UTC+00:00"],
    ["5:45:00", "UTC+05:45"],
  ])("%s → %s", (input, expected) => {
    expect(formatOffset(input)).toBe(expected);
  });
});
