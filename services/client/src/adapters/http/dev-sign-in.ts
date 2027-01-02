import type { HttpClient } from "@/adapters/http/client";
import type { AuthSession, DevPersonas, Persona } from "@/ports/auth-session";

/** The dev server's sign-in (dev/dev-sign-in.ts). Not under /api: the edge never sees it. */
const DEV_SIGN_IN = "/dev-sign-in";

/** Persona id → its Keycloak account in the synthetic seed: `resident-a1` → `synthetic.resident.a1@bmc.example`. */
export const syntheticAccount = (personaId: string) => `synthetic.${personaId.replaceAll("-", ".")}@bmc.example`;

/**
 * Over the local stack with `npm run dev:stack`: sign in as a seeded persona in one click. The dev server runs the
 * real Keycloak sign-in and sets the edge's session cookie, so `auth.me()` and every API call are genuine. Sign-out
 * drops that cookie through the dev server too, instead of a round trip through Keycloak that would land on the
 * stack's own copy of the app.
 */
export function httpDevSignIn(
  http: HttpClient,
  auth: AuthSession,
  personas: readonly Persona[],
): { auth: AuthSession; devPersonas: DevPersonas } {
  return {
    auth: {
      ...auth,
      async logout() {
        await http.request("POST", `${DEV_SIGN_IN}/logout`);
      },
    },
    devPersonas: {
      list: () => personas,
      async signInAs(personaId) {
        if (!personas.some((p) => p.id === personaId)) throw new Error(`Unknown persona: ${personaId}`);
        await http.request("POST", DEV_SIGN_IN, { body: { username: syntheticAccount(personaId) } });
      },
    },
  };
}
