import { describe, expect, it } from "vitest";
import { jsonByteLength, utf8ByteLength } from "./bytes.ts";

describe("utf8ByteLength", () => {
  it("считает байты UTF-8", () => {
    expect(utf8ByteLength("")).toBe(0);
    expect(utf8ByteLength("abc")).toBe(3);
    expect(utf8ByteLength("Алия")).toBe(8);
    expect(utf8ByteLength("₸")).toBe(3);
    expect(utf8ByteLength("😀")).toBe(4);
    // Одиночный суррогат кодируется как U+FFFD — 3 байта.
    expect(utf8ByteLength("\ud800x")).toBe(4);
  });

  it("считает размер JSON", () => {
    expect(jsonByteLength({ a: "я" })).toBe(10);
    expect(jsonByteLength(undefined)).toBe(4);
  });
});
