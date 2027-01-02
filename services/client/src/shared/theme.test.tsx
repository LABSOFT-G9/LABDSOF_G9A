import { act, render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { type ThemeValue, ThemeProvider, useTheme } from "@/shared/theme";

function capture() {
  const seen: { current: ThemeValue | null } = { current: null };
  function Probe() {
    seen.current = useTheme();
    return null;
  }
  render(
    <ThemeProvider>
      <Probe />
    </ThemeProvider>,
  );
  return seen;
}

describe("colour palette", () => {
  it("defaults to graphite, with no attribute on <html>", () => {
    const theme = capture();
    expect(theme.current?.palette).toBe("graphite");
    expect(document.documentElement.dataset.palette).toBeUndefined();
  });

  it("applies and remembers a palette, and graphite clears it", () => {
    const theme = capture();
    act(() => theme.current?.setPalette("ocean"));
    expect(document.documentElement.dataset.palette).toBe("ocean");
    expect(localStorage.getItem("bmc-palette")).toBe("ocean");

    act(() => theme.current?.setPalette("graphite"));
    expect(document.documentElement.dataset.palette).toBeUndefined();
    expect(localStorage.getItem("bmc-palette")).toBeNull();
  });

  it("restores the saved palette and ignores an unknown one", () => {
    localStorage.setItem("bmc-palette", "forest");
    expect(capture().current?.palette).toBe("forest");
    localStorage.setItem("bmc-palette", "neon");
    expect(capture().current?.palette).toBe("graphite");
  });
});
