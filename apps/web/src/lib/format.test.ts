import { describe, expect, it } from "vitest";
import { durationBetween, formatDateTime, formatDuration, greeting } from "./format";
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

describe("formatDuration", () => {
  it("выбирает единицы", () => {
    expect(formatDuration(340)).toBe("340 мс");
    expect(formatDuration(2400)).toBe("2,4 с");
    expect(formatDuration(192_000)).toBe("3 мин 12 с");
    expect(formatDuration(120_000)).toBe("2 мин");
    expect(formatDuration(-1)).toBe("—");
  });

  it("считает длительность только при обеих датах", () => {
    expect(durationBetween("2026-12-21T16:00:00Z", "2026-12-21T16:00:01.5Z")).toBe(1500);
    expect(durationBetween("2026-12-21T16:00:00Z", null)).toBeNull();
  });
});

describe("formatDateTime", () => {
  it("показывает время в зоне пользователя", () => {
    expect(formatDateTime("2026-12-21T16:05:36Z", "Asia/Almaty", true)).toMatch(/21 дек.*21:05:36/);
    expect(formatDateTime("2026-12-21T16:05:36Z", "UTC")).toMatch(/16:05$/);
  });
});
