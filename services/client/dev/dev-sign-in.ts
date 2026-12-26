import type { IncomingMessage, ServerResponse } from "node:http";
import type { Plugin } from "vite";

/*
 * Dev sign-in (`npm run dev:stack`): one click on a seeded persona signs in to the local stack, with no Keycloak form.
 *
 * The dev server runs the real sign-in for the browser: the edge's OIDC plugin (/oidc/login) → Keycloak's login form,
 * filled with the synthetic account and its shared password → /oidc/callback. It then hands the browser the edge's
 * session cookies, so every /api call afterwards is a genuine session with a genuine Keycloak token: the services
 * check it exactly as they do for a person who typed the password (ADR-005). Nothing in the services changes.
 *
 * Dev server only (`apply: "serve"`), never in a build or the Docker image. Only synthetic accounts, and the password
 * stays on the dev server: it never reaches the browser.
 */

export const DEV_SIGN_IN_PATH = "/dev-sign-in";
const SYNTHETIC_ACCOUNT = /^synthetic\.[a-z0-9.]+@bmc\.example$/;
/** The edge OIDC plugin's cookies (traefik-oidc-auth): the session, chunked, plus its binding and PKCE helpers. */
const EDGE_COOKIE = /^TraefikOidcAuth\./;
const CSRF_HEADER = "x-bmc-csrf";

export interface DevSignInOptions {
  /** The edge, as `API_PROXY_TARGET` (default http://localhost:80). */
  readonly target: string;
  /** `BMC_SYNTHETIC_USER_PASSWORD` from the repository's `.env`. */
  readonly password: string | undefined;
  readonly fetcher?: typeof fetch;
}

class SignInError extends Error {}

/** Follows the sign-in hop by hop, keeping cookies like a browser would (one host: the edge). */
function cookieJar() {
  const jar = new Map<string, string>();
  return {
    store(response: Response) {
      for (const header of response.headers.getSetCookie()) {
        const [pair = ""] = header.split(";");
        const at = pair.indexOf("=");
        const name = pair.slice(0, at).trim();
        const value = pair.slice(at + 1);
        if (!value || /max-age=0/i.test(header) || /expires=thu, 01 jan 1970/i.test(header)) jar.delete(name);
        else jar.set(name, value);
      }
    },
    header: () => [...jar].map(([name, value]) => `${name}=${value}`).join("; "),
  };
}

/** The edge's own cookies, for the dev server's origin: same name, value and path, no Domain. */
const forBrowser = (header: string) =>
  header
    .split(";")
    .map((part) => part.trim())
    .filter((part) => !/^domain=/i.test(part))
    .join("; ");

export async function signInAs(username: string, { target, password, fetcher = fetch }: DevSignInOptions) {
  if (!SYNTHETIC_ACCOUNT.test(username)) throw new SignInError(`not a synthetic account: ${username}`);
  if (!password) throw new SignInError("set BMC_SYNTHETIC_USER_PASSWORD in the repository's .env");

  const jar = cookieJar();
  const forwarded: string[] = [];
  const hop = async (url: string, init: RequestInit = {}) => {
    const response = await fetcher(url, {
      ...init,
      redirect: "manual",
      headers: { ...(init.headers as Record<string, string>), cookie: jar.header() },
    });
    jar.store(response);
    return response;
  };
  const next = (response: Response, base: string) => {
    const location = response.headers.get("location");
    if (!location) throw new SignInError(`expected a redirect from ${base}, got ${response.status}`);
    return new URL(location, base).href;
  };

  const start = `${target}/oidc/login`;
  const login = await hop(start);
  forwarded.push(...login.headers.getSetCookie());
  const formUrl = next(login, start);
  const form = await hop(formUrl);
  const action = (await form.text()).match(/<form[^>]*id="kc-form-login"[^>]*action="([^"]+)"/)?.[1];
  if (!action) throw new SignInError("Keycloak's login form was not found (is the local stack up?)");

  const submitted = await hop(action.replaceAll("&amp;", "&"), {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ username, password, credentialId: "" }),
  });
  if (submitted.status !== 302) throw new SignInError("Keycloak refused the account (wrong password, or not seeded?)");
  const callbackUrl = next(submitted, action);
  const callback = await hop(callbackUrl);
  if (callback.status >= 400) throw new SignInError(`the edge refused the callback (${callback.status})`);
  forwarded.push(...callback.headers.getSetCookie());

  const cookies = forwarded.filter((header) => EDGE_COOKIE.test(header)).map(forBrowser);
  if (!cookies.some((header) => /^TraefikOidcAuth\.Session/.test(header))) {
    throw new SignInError("the edge did not open a session");
  }
  return cookies;
}

/** Expires every edge cookie the browser sent, which ends its session here (Keycloak's session just times out). */
export const signOutCookies = (cookieHeader: string | undefined) =>
  (cookieHeader ?? "")
    .split(";")
    .map((pair) => pair.trim().split("=")[0] ?? "")
    .filter((name) => EDGE_COOKIE.test(name))
    .map((name) => `${name}=; Path=/; Max-Age=0; HttpOnly; SameSite=Strict`);

const readJson = async (req: IncomingMessage): Promise<unknown> => {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
};

const answer = (res: ServerResponse, status: number, detail?: string) => {
  if (detail) {
    res.statusCode = status;
    res.setHeader("content-type", "application/problem+json");
    res.end(JSON.stringify({ type: "about:blank", title: "Dev sign-in failed", status, detail }));
  } else {
    res.statusCode = status;
    res.end();
  }
};

export function devSignIn(options: DevSignInOptions): Plugin {
  return {
    name: "bmc-dev-sign-in",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use(DEV_SIGN_IN_PATH, (req, res) => {
        // POST with the app's custom header only: a cross-site form cannot send it, so no other page can sign you in.
        if (req.method !== "POST" || !req.headers[CSRF_HEADER]) return answer(res, 405, "POST from the app only");
        void (async () => {
          try {
            if (req.url === "/logout") {
              res.setHeader("set-cookie", signOutCookies(req.headers.cookie));
              return answer(res, 204);
            }
            const body = (await readJson(req)) as { username?: unknown };
            const cookies = await signInAs(String(body.username ?? ""), options);
            res.setHeader("set-cookie", cookies);
            answer(res, 204);
          } catch (error) {
            const known = error instanceof SignInError;
            server.config.logger.warn(`[dev-sign-in] ${error instanceof Error ? error.message : String(error)}`);
            answer(res, known ? 400 : 502, error instanceof Error ? error.message : "sign-in failed");
          }
        })();
      });
    },
  };
}
