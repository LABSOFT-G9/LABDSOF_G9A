import { PERSONAS } from "@/adapters/mock/data";
import type { MockRuntime } from "@/adapters/mock/runtime";
import type { AuthSession, DevPersonas, Session } from "@/ports/auth-session";

const STORAGE_KEY = "bmc-mock-persona";

export interface MockIdentity {
  current(): Session | null;
}

/**
 * Remembers the chosen persona in localStorage (no token, no secret: a persona id), so a reload keeps it. With a
 * `fallbackPersonaId` (sign-in disabled), nobody chosen means that persona, so there is never a signed-out state.
 */
export function createMockIdentity(
  storage: Pick<Storage, "getItem" | "setItem" | "removeItem"> = localStorage,
  fallbackPersonaId: string | null = null,
) {
  const read = () => {
    try {
      return storage.getItem(STORAGE_KEY);
    } catch {
      return null;
    }
  };
  const currentPersona = () => {
    const id = read() ?? fallbackPersonaId;
    return PERSONAS.find((p) => p.id === id) ?? null;
  };
  return {
    current: (): Session | null => currentPersona()?.session ?? null,
    currentId: (): string | null => currentPersona()?.id ?? null,
    set(personaId: string | null) {
      try {
        if (personaId) storage.setItem(STORAGE_KEY, personaId);
        else storage.removeItem(STORAGE_KEY);
      } catch {
        // Storage blocked (private mode): the persona lasts until the next reload.
      }
    },
  };
}

export type MockIdentityStore = ReturnType<typeof createMockIdentity>;

/** Sign-in without Keycloak: the session is whichever synthetic persona was chosen on the login page. */
export function mockAuthSession(identity: MockIdentityStore, runtime: MockRuntime): AuthSession & DevPersonas {
  return {
    // Not subject to ?mockFail: a failing session check would hide the whole app instead of showing a page's error.
    me: async () => {
      await runtime.wait();
      return identity.current();
    },
    async login() {
      identity.set(PERSONAS[0]!.id);
    },
    async logout() {
      identity.set(null);
    },
    list: () => PERSONAS.map(({ id, label, description }) => ({ id, label, description })),
    currentId: () => identity.currentId(),
    async signInAs(personaId) {
      if (!PERSONAS.some((p) => p.id === personaId)) throw new Error(`Unknown persona: ${personaId}`);
      identity.set(personaId);
    },
  };
}
