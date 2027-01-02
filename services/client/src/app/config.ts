import { z } from "zod";

// The CSP forbids eval (script-src 'self'), so zod must not try its `new Function` fast path.
z.config({ jitless: true });

const AdapterModeSchema = z.enum(["mock", "http"]);
export type AdapterMode = z.infer<typeof AdapterModeSchema>;

/**
 * Login and logout must be navigations the service worker lets reach the network: one of the edge prefixes in
 * vite.config.ts (EDGE_PATHS). Anything else would be answered by the cached app shell and sign-in would break.
 */
const edgePath = z
  .string()
  .regex(/^\/(api|oidc|logout|auth)(\/|\?|$)/, "must be a same-origin path under /oidc, /logout, /auth or /api");

const EnvSchema = z.object({
  VITE_ADAPTERS: AdapterModeSchema.default("mock"),
  VITE_MOCK_LATENCY_MS: z.coerce.number().int().min(0).max(10_000).default(300),
  VITE_LOGIN_URI: edgePath.default("/oidc/login"),
  VITE_LOGOUT_URI: edgePath.default("/logout"),
  VITE_DEV_SIGN_IN: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true"),
});

export interface AppConfig {
  /** Which adapters the composition root wires by default. */
  readonly adapters: AdapterMode;
  readonly mockLatencyMs: number;
  readonly loginUri: string;
  readonly logoutUri: string;
  /**
   * HTTP adapters with one-click sign-in as a seeded persona, through the dev server (`npm run dev:stack`,
   * dev/dev-sign-in.ts). Development builds only.
   */
  readonly devSignIn: boolean;
  /** A development build (`npm run dev`): enables ?mockFail. */
  readonly dev: boolean;
}

/** The only reader of `import.meta.env`. A bad value fails at start-up, loudly, instead of misbehaving later. */
export function readConfig(env: Record<string, unknown> = import.meta.env): AppConfig {
  // An empty variable means "use the default", as in a .env file with `KEY=`.
  const present = Object.fromEntries(Object.entries(env).filter(([, value]) => value !== "" && value !== undefined));
  const parsed = EnvSchema.safeParse(present);
  if (!parsed.success) throw new Error(`Invalid client configuration: ${z.prettifyError(parsed.error)}`);
  const e = parsed.data;
  const dev = env.DEV === true;
  // Only the dev server answers /dev-sign-in: a build with the flag would offer buttons that cannot work.
  if (e.VITE_DEV_SIGN_IN && !dev) throw new Error("Invalid client configuration: VITE_DEV_SIGN_IN needs `npm run dev`");
  return {
    adapters: e.VITE_ADAPTERS,
    mockLatencyMs: e.VITE_MOCK_LATENCY_MS,
    loginUri: e.VITE_LOGIN_URI,
    logoutUri: e.VITE_LOGOUT_URI,
    devSignIn: e.VITE_DEV_SIGN_IN,
    dev,
  };
}
