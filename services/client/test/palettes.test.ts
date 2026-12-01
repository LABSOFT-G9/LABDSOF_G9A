// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/*
 * Every colour palette keeps WCAG AA (4.5:1) between a primary action and its text, in light and dark (NFR-07).
 * Reads the tokens straight from styles.css, so a palette edited by hand cannot ship below the bar.
 */
const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");

/** OKLCH → linear sRGB → WCAG relative luminance (Björn Ottosson's OKLab matrices). */
function luminance(oklch: string): number {
  const [L, C, H] = oklch
    .replace(/oklch\(|\)/g, "")
    .trim()
    .split(/\s+/)
    .map(Number) as [number, number, number];
  const a = C * Math.cos((H * Math.PI) / 180);
  const b = C * Math.sin((H * Math.PI) / 180);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const clamp = (v: number) => Math.min(1, Math.max(0, v));
  const r = clamp(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s);
  const g = clamp(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s);
  const bl = clamp(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s);
  return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
}

const contrast = (x: string, y: string) => {
  const [hi, lo] = [luminance(x), luminance(y)].sort((p, q) => q - p) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
};

/** Each `selector { … }` block that sets both --primary and --primary-foreground. */
const blocks = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
  .map(([, selector, body]) => ({
    selector: selector!.trim().replace(/\s+/g, " "),
    primary: body!.match(/--primary:\s*(oklch\([^)]*\))/)?.[1],
    foreground: body!.match(/--primary-foreground:\s*(oklch\([^)]*\))/)?.[1],
  }))
  .filter((b) => b.primary && b.foreground);

describe("colour palettes", () => {
  it("finds the default, the dark theme and both variants of every palette", () => {
    expect(blocks.length).toBe(2 + 4 * 2);
  });

  it.each(blocks)("$selector: primary on its foreground is at least 4.5:1", ({ primary, foreground }) => {
    expect(contrast(primary!, foreground!)).toBeGreaterThanOrEqual(4.5);
  });

  it("the luminance maths is right: white on black is 21:1", () => {
    expect(contrast("oklch(1 0 0)", "oklch(0 0 0)")).toBeCloseTo(21, 0);
  });
});
