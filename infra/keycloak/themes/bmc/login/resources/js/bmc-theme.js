// Applies the theme and colour palette chosen in the BMC app before the first
// paint, and wires the theme button. Same keys and rules as the web client's
// public/theme-init.js and src/shared/theme.tsx: Keycloak is served on the
// app's origin, so it reads the same localStorage.
(function () {
  var root = document.documentElement;
  var query = window.matchMedia("(prefers-color-scheme: dark)");

  function saved() {
    try {
      var value = localStorage.getItem("bmc-theme");
      return value === "light" || value === "dark" ? value : null;
    } catch (e) {
      return null;
    }
  }

  function apply(dark) {
    // pf-v5-theme-dark: PatternFly's own dark tokens, under BMC's (css/bmc.css).
    root.classList.toggle("dark", dark);
    root.classList.toggle("pf-v5-theme-dark", dark);
    root.style.colorScheme = dark ? "dark" : "light";
  }

  try {
    var palette = localStorage.getItem("bmc-palette");
    if (palette === "ocean" || palette === "forest" || palette === "sunset") {
      root.setAttribute("data-palette", palette);
    }
  } catch (e) {}

  apply(saved() === "dark" || (saved() === null && query.matches));
  query.addEventListener("change", function (event) {
    if (saved() === null) apply(event.matches);
  });

  // The button flips between light and dark and saves the choice for the app
  // too, like the app's own toggle ("follow the system" is in its Settings).
  document.addEventListener("DOMContentLoaded", function () {
    var button = document.getElementById("bmc-theme-toggle");
    if (!button) return;
    button.addEventListener("click", function () {
      var dark = !root.classList.contains("dark");
      try {
        localStorage.setItem("bmc-theme", dark ? "dark" : "light");
      } catch (e) {}
      apply(dark);
    });
  });
})();
