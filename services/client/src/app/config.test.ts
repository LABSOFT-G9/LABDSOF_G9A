import { describe, expect, it } from "vitest";
import { readConfig } from "@/app/config";

describe("readConfig", () => {
  it("defaults to mock adapters and the placeholder edge paths", () => {
    expect(readConfig({})).toEqual({
      adapters: "mock",
      mockLatencyMs: 300,
      loginUri: "/oidc/login",
      logoutUri: "/logout",
      authDisabled: false,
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

  it("disables sign-in only over the mock adapters", () => {
    expect(readConfig({ VITE_AUTH_DISABLED: "true" }).authDisabled).toBe(true);
    expect(readConfig({ VITE_AUTH_DISABLED: "false", VITE_ADAPTERS: "http" }).authDisabled).toBe(false);
  });

  it.each([
    { VITE_ADAPTERS: "graphql" },
    { VITE_LOGIN_URI: "https://idp.test/login" },
    { VITE_LOGOUT_URI: "//x" },
    { VITE_LOGIN_URI: "/sign-in" },
    { VITE_AUTH_DISABLED: "yes" },
    { VITE_AUTH_DISABLED: "true", VITE_ADAPTERS: "http" },
  ])("fails loudly on %o", (env) => {
    expect(() => readConfig(env)).toThrow(/Invalid client configuration/);
  });
});
