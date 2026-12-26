// @vitest-environment node
import { describe, expect, it } from "vitest";
import { signInAs, signOutCookies } from "../dev/dev-sign-in";

const EDGE = "http://edge.test";
const KC = `${EDGE}/auth/realms/bmc`;

/** The edge and Keycloak, hop by hop, as the local stack answers them. */
function fakeStack({ acceptPassword = "pw" } = {}) {
  const calls: { url: string; cookie: string; body?: string }[] = [];
  const reply = (status: number, headers: [string, string][] = [], body = "") =>
    new Response(body, { status, headers: new Headers(headers) });
  const fetcher = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const cookie = (init?.headers as Record<string, string>)?.cookie ?? "";
    calls.push({ url, cookie, body: init?.body ? String(init.body) : undefined });
    if (url === `${EDGE}/oidc/login`)
      return reply(302, [
        ["location", `${KC}/protocol/openid-connect/auth?state=s`],
        ["set-cookie", "TraefikOidcAuth.CodeVerifier=v; Path=/; HttpOnly"],
        ["set-cookie", "TraefikOidcAuth.BrowserBinding=b; Path=/; HttpOnly; Domain=edge.test"],
      ]);
    if (url.startsWith(`${KC}/protocol/openid-connect/auth`))
      return reply(
        200,
        [["set-cookie", "AUTH_SESSION_ID=k; Path=/auth/realms/bmc/"]],
        `<form id="kc-form-login" onsubmit="x" action="${KC}/login-actions/authenticate?session_code=1&amp;tab_id=2" method="post">`,
      );
    if (url.startsWith(`${KC}/login-actions/authenticate`))
      return new URLSearchParams(String(init?.body)).get("password") === acceptPassword
        ? reply(302, [["location", `${EDGE}/oidc/callback?code=c`]])
        : reply(200, [], "Invalid username or password.");
    if (url.startsWith(`${EDGE}/oidc/callback`))
      return reply(302, [
        ["location", "/"],
        ["set-cookie", "TraefikOidcAuth.Session.1=s1; Path=/; HttpOnly; SameSite=Strict"],
        ["set-cookie", "TraefikOidcAuth.CodeVerifier=; Path=/; Max-Age=0"],
      ]);
    return reply(404);
  }) as typeof fetch;
  return { fetcher, calls };
}

describe("dev sign-in", () => {
  it("runs the real sign-in and returns only the edge's cookies, without Domain", async () => {
    const { fetcher, calls } = fakeStack();
    const cookies = await signInAs("synthetic.resident.a1@bmc.example", { target: EDGE, password: "pw", fetcher });

    expect(cookies).toEqual([
      "TraefikOidcAuth.CodeVerifier=v; Path=/; HttpOnly",
      "TraefikOidcAuth.BrowserBinding=b; Path=/; HttpOnly",
      "TraefikOidcAuth.Session.1=s1; Path=/; HttpOnly; SameSite=Strict",
      "TraefikOidcAuth.CodeVerifier=; Path=/; Max-Age=0",
    ]);
    const form = calls.find((c) => c.url.includes("login-actions"));
    expect(form?.url).toBe(`${KC}/login-actions/authenticate?session_code=1&tab_id=2`);
    expect(form?.cookie).toContain("AUTH_SESSION_ID=k");
    expect(new URLSearchParams(form?.body).get("username")).toBe("synthetic.resident.a1@bmc.example");
    // The callback carries the PKCE verifier set at the start, like a browser would.
    expect(calls.at(-1)?.cookie).toContain("TraefikOidcAuth.CodeVerifier=v");
  });

  it("signs in as synthetic accounts only, and only with a password", async () => {
    const { fetcher, calls } = fakeStack();
    await expect(signInAs("someone@example.com", { target: EDGE, password: "pw", fetcher })).rejects.toThrow(
      /not a synthetic account/,
    );
    await expect(
      signInAs("synthetic.resident.a1@bmc.example", { target: EDGE, password: undefined, fetcher }),
    ).rejects.toThrow(/BMC_SYNTHETIC_USER_PASSWORD/);
    expect(calls).toHaveLength(0);
  });

  it("says so when Keycloak refuses the account", async () => {
    const { fetcher } = fakeStack();
    await expect(
      signInAs("synthetic.resident.a1@bmc.example", { target: EDGE, password: "wrong", fetcher }),
    ).rejects.toThrow(/refused the account/);
  });

  it("signs out by expiring the edge's cookies only", () => {
    expect(signOutCookies("TraefikOidcAuth.Session.1=a; theme=dark; TraefikOidcAuth.Session.Chunks=2")).toEqual([
      "TraefikOidcAuth.Session.1=; Path=/; Max-Age=0; HttpOnly; SameSite=Strict",
      "TraefikOidcAuth.Session.Chunks=; Path=/; Max-Age=0; HttpOnly; SameSite=Strict",
    ]);
    expect(signOutCookies(undefined)).toEqual([]);
  });
});
