import { describe, expect, it } from "vitest";
import { readConfig } from "@/app/config";

describe("readConfig", () => {
  it("defaults to mock adapters and the placeholder edge paths", () => {
    expect(readConfig({})).toEqual({
      adapters: "mock",
      siteMode: "full",
      mockLatencyMs: 300,
      loginUri: "/oidc/login",
      logoutUri: "/logout",
      devSignIn: false,
      dev: false,
    });
  });

  it("reads the variables, treating empty values as unset", () => {
    const config = readConfig({
      VITE_ADAPTERS: "http",
      VITE_MOCK_LATENCY_MS: "",
      VITE_LOGIN_URI: "/oidc/start",
      DEV: true,
    });
    expect(config).toMatchObject({ adapters: "http", mockLatencyMs: 300, loginUri: "/oidc/start", dev: true });
  });

  it("allows dev sign-in only on the dev server", () => {
    expect(readConfig({ VITE_ADAPTERS: "http", VITE_DEV_SIGN_IN: "true", DEV: true }).devSignIn).toBe(true);
  });

  it("reads the landing-only site mode", () => {
    expect(readConfig({ VITE_SITE_MODE: "landing" }).siteMode).toBe("landing");
  });

  it.each([
    { VITE_ADAPTERS: "graphql" },
    { VITE_SITE_MODE: "demo" },
    { VITE_SITE_MODE: "landing", VITE_DEV_SIGN_IN: "true", DEV: true },
    { VITE_LOGIN_URI: "https://idp.test/login" },
    { VITE_LOGOUT_URI: "//x" },
    { VITE_LOGIN_URI: "/sign-in" },
    { VITE_DEV_SIGN_IN: "yes", DEV: true },
    { VITE_DEV_SIGN_IN: "true" },
  ])("fails loudly on %o", (env) => {
    expect(() => readConfig(env)).toThrow(/Invalid client configuration/);
  });
});
