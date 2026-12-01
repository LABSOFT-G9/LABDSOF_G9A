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

const EnvSchema = z
  .object({
    VITE_ADAPTERS: AdapterModeSchema.default("mock"),
    VITE_MOCK_LATENCY_MS: z.coerce.number().int().min(0).max(10_000).default(300),
    VITE_LOGIN_URI: edgePath.default("/oidc/login"),
    VITE_LOGOUT_URI: edgePath.default("/logout"),
    VITE_AUTH_DISABLED: z
      .enum(["true", "false"])
      .default("false")
      .transform((value) => value === "true"),
  })
  // Skipping sign-in is a design aid over synthetic personas, never something a build against the real API can do.
  .refine((e) => !e.VITE_AUTH_DISABLED || e.VITE_ADAPTERS === "mock", {
    message: "VITE_AUTH_DISABLED=true needs VITE_ADAPTERS=mock",
    path: ["VITE_AUTH_DISABLED"],
  });

export interface AppConfig {
  /** Which adapters the composition root wires by default. */
  readonly adapters: AdapterMode;
  readonly mockLatencyMs: number;
  readonly loginUri: string;
  readonly logoutUri: string;
  /** Mock only: skip the login page and start as the first persona (`npm run dev:design`). */
  readonly authDisabled: boolean;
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
  return {
    adapters: e.VITE_ADAPTERS,
    mockLatencyMs: e.VITE_MOCK_LATENCY_MS,
    loginUri: e.VITE_LOGIN_URI,
    logoutUri: e.VITE_LOGOUT_URI,
    authDisabled: e.VITE_AUTH_DISABLED,
    dev: env.DEV === true,
  };
}
