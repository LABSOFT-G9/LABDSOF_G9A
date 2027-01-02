import tailwindcss from "@tailwindcss/vite";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv, type ProxyOptions } from "vite";
import { VitePWA } from "vite-plugin-pwa";
import { devSignIn } from "./dev/dev-sign-in.ts";

/**
 * The Content-Security-Policy of the deployed app. nginx.conf serves the same string (test/static.test.ts checks
 * they match); `vite preview` sends it too, so a CSP violation shows up locally, not only in the Docker image.
 * Not on `npm run dev`: Vite's dev server needs inline scripts for hot reload.
 */
const CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; manifest-src 'self'; worker-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'";

/** Paths answered by the edge (Traefik + its OIDC plugin, ADR-004/005), never by the SPA or its service worker. */
const EDGE_PATHS = ["/api", "/oidc", "/logout", "/auth"];

export default defineConfig(({ mode }) => {
  // `API_PROXY_TARGET` has no VITE_ prefix on purpose: it configures the dev server and never reaches the bundle.
  const env = loadEnv(mode, import.meta.dirname, "");
  const target = env.API_PROXY_TARGET || "http://localhost:80";
  // Dev sign-in (`npm run dev:stack`): the seeded accounts' shared password, from the stack's own .env at the
  // repository root (or the client's .env.local). Read by the dev server only; no VITE_ prefix, never bundled.
  const synthetic = loadEnv(mode, `${import.meta.dirname}/../..`, "BMC_SYNTHETIC_USER_PASSWORD");
  const password = env.BMC_SYNTHETIC_USER_PASSWORD || synthetic.BMC_SYNTHETIC_USER_PASSWORD;

  // Same origin for the browser: the edge's paths are proxied with the path kept, so its session cookie is
  // first-party and there is no CORS (ADR-005).
  const edge: ProxyOptions = { target, changeOrigin: false };
  const proxy: Record<string, ProxyOptions> = {
    ...Object.fromEntries(EDGE_PATHS.map((path) => [path, edge])),
  };

  return {
    resolve: { tsconfigPaths: true },
    plugins: [
      // File routes: writes src/routeTree.gen.ts (committed). Each route component is its own chunk.
      tanstackRouter({
        target: "react",
        routesDirectory: "./src/routes",
        generatedRouteTree: "./src/routeTree.gen.ts",
        autoCodeSplitting: true,
      }),
      react(),
      tailwindcss(),
      ...(env.VITE_DEV_SIGN_IN === "true" ? [devSignIn({ target, password })] : []),
      // Installable PWA, online only (ADR-011): the service worker precaches the app shell and static assets and
      // never touches API responses. Updates wait for the user ("prompt"), so a half-filled form is never lost.
      VitePWA({
        registerType: "prompt",
        injectRegister: false,
        includeAssets: ["favicon.ico", "favicon.svg", "apple-touch-icon-180x180.png", "theme-init.js"],
        manifest: {
          name: "BMC — Building Maintenance Coordinator",
          short_name: "BMC",
          description: "Report, triage and coordinate condominium faults.",
          start_url: "/",
          scope: "/",
          display: "standalone",
          background_color: "#ffffff",
          theme_color: "#0a0a0a",
          icons: [
            { src: "pwa-64x64.png", sizes: "64x64", type: "image/png" },
            { src: "pwa-192x192.png", sizes: "192x192", type: "image/png" },
            { src: "pwa-512x512.png", sizes: "512x512", type: "image/png" },
            { src: "maskable-icon-512x512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
          ],
        },
        workbox: {
          globPatterns: ["**/*.{js,css,html,svg,png,ico,woff2}"],
          // The 3D building (three.js, DEC-12) is ~240 kB gzipped and drawn on few pages: fetched when needed, never
          // part of every install.
          globIgnores: ["**/building-scene-*.js"],
          navigateFallback: "/index.html",
          // Navigations to the edge (sign-in, sign-out) must reach the network, not the cached shell.
          navigateFallbackDenylist: EDGE_PATHS.map((path) => new RegExp(`^${path}(/|$)`)),
          // No runtimeCaching: API responses are never cached (private data, no stale states).
          runtimeCaching: [],
          cleanupOutdatedCaches: true,
        },
      }),
    ],
    // Only the lazy 3D building chunk (three.js, DEC-12) passes 500 kB; the app's own chunks stay far below.
    build: { chunkSizeWarningLimit: 1000 },
    server: { port: 5173, proxy },
    preview: { port: 4173, proxy, headers: { "Content-Security-Policy": CSP } },
  };
});
