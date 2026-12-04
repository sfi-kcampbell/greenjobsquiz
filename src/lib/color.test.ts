import { describe, expect, it } from "vitest";
import { accentBackground, contrastRatio, mixOver, parseHex, readableShade } from "./color";

describe("color helpers", () => {
  it("parses and mixes hex colors", () => {
    expect(parseHex("#2F6690")).toEqual([47, 102, 144]);
    expect(parseHex("teal")).toBeNull();
    expect(mixOver("#000000", 0.15)).toBe("#d9d9d9");
    expect(mixOver("#ff0000", 0)).toBe("#ffffff");
  });

  it("measures WCAG contrast", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 0);
    expect(contrastRatio("#ffffff", "#ffffff")).toBe(1);
  });

  it("keeps dark colors and darkens light ones until text is readable on the tinted button", () => {
    expect(readableShade("#1f4d2b")).toBe("#1f4d2b");
    const yellow = readableShade("#f2c200");
    expect(yellow).not.toBe("#f2c200");
    expect(contrastRatio(yellow, accentBackground("#f2c200"))).toBeGreaterThanOrEqual(4.5);
    // Same hue: each channel scaled by the same factor.
    const [r, g] = parseHex(yellow)!;
    expect(g / r).toBeCloseTo(0xc2 / 0xf2, 1);
  });
});
