// Applies the saved or system theme, and the saved colour palette, before the first paint. Same rules and keys as
// src/shared/theme.tsx.
(function () {
  try {
    var palette = localStorage.getItem("bmc-palette");
    if (palette === "ocean" || palette === "forest" || palette === "sunset") {
      document.documentElement.setAttribute("data-palette", palette);
    }
    var saved = localStorage.getItem("bmc-theme");
    var dark = saved === "dark" || (saved !== "light" && matchMedia("(prefers-color-scheme: dark)").matches);
    if (dark) document.documentElement.classList.add("dark");
    document.documentElement.style.colorScheme = dark ? "dark" : "light";
    // An explicit choice also sets the browser/status-bar colour (the media-scoped pair covers "system").
    if (saved === "light" || saved === "dark") {
      document.querySelectorAll('meta[name="theme-color"]').forEach(function (meta) {
        meta.setAttribute("content", dark ? "#0a0a0a" : "#ffffff");
      });
    }
  } catch (e) {}
})();
