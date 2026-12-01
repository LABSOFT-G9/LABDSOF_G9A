import type { BuildingRole, PlatformRole } from "@/contracts/issue";

/** One building the signed-in person belongs to, and their role there. */
export interface SessionMembership {
  readonly membershipId: string;
  readonly buildingId: string;
  readonly buildingName: string;
  /** Not in the Issue service's `/me` yet, so always `null` over HTTP. */
  readonly unit: string | null;
  readonly role: BuildingRole;
}

/**
 * Who is signed in, as the client sees it. Built from the Issue service's `GET /me` (`ProfileSchema`) by the auth
 * adapter, which carries `email` and `platformRoles` since EN-02-04 (#139). `/me` never says whether the person is a
 * contractor (that belongs to Dispatch, #80), so over HTTP `contractor` is `null`; the mock personas fill it so those
 * screens can be built.
 */
export interface Session {
  /** The identity provider's subject; the Issue service calls it `userId`. */
  readonly sub: string;
  readonly name: string;
  readonly email: string | null;
  readonly memberships: readonly SessionMembership[];
  readonly platformRoles: readonly PlatformRole[];
  readonly contractor: { readonly id: string; readonly status: "pending" | "active" | "suspended" } | null;
}

/**
 * The authentication facade (ADR-005, ADR-009). The browser never holds a token: with the BFF at the edge, the
 * session is an HttpOnly cookie the client cannot read, so all it can do is ask who it is and navigate.
 */
export interface AuthSession {
  /** The signed-in user, or `null` when there is no session. Throws `NetworkError`/`ApiError` when it cannot tell. */
  me(): Promise<Session | null>;
  /**
   * Start a sign-in that returns to `returnTo` (a same-origin path). The HTTP adapter leaves the page and its
   * promise never settles, so code after `await login()` runs only with adapters that stay (the mock).
   */
  login(returnTo: string): Promise<void>;
  /** End the session. Like `login`, the HTTP adapter leaves the page and never settles. */
  logout(): Promise<void>;
}

/** A synthetic user to sign in as. Mock adapter only: there is no such thing with a real identity provider. */
export interface Persona {
  readonly id: string;
  /** The account's subject (the seed's user id), to tell which persona is signed in. */
  readonly sub: string;
  readonly label: string;
  readonly description: string;
}

/**
 * Present with the mock adapters, or with dev sign-in over the local stack (`npm run dev:stack`): lets the login page
 * and the account menu offer the synthetic personas.
 */
export interface DevPersonas {
  list(): readonly Persona[];
  signInAs(personaId: string): Promise<void>;
}
