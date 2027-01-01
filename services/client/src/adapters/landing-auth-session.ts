import type { AuthSession } from "@/ports/auth-session";

/**
 * The landing-only site (VITE_SITE_MODE=landing) has no identity provider behind it: nobody is ever signed in, and
 * nothing is sent anywhere. The login page links to the live site and the local steps instead.
 */
export const landingAuthSession: AuthSession = {
  me: async () => null,
  login: async () => undefined,
  logout: async () => undefined,
};
