import { describe, expect, it, vi } from "vitest";
import type { HttpClient } from "@/adapters/http/client";
import { httpDevSignIn, syntheticAccount } from "@/adapters/http/dev-sign-in";
import type { AuthSession } from "@/ports/auth-session";

const persona = { id: "administrator-a", sub: "s", label: "Administrator A", description: "" };

describe("http dev sign-in", () => {
  it("maps a persona to its seeded Keycloak account", () => {
    expect(syntheticAccount("resident-a1")).toBe("synthetic.resident.a1@bmc.example");
    expect(syntheticAccount("platform-staff")).toBe("synthetic.platform.staff@bmc.example");
  });

  it("signs in and out through the dev server, keeping the edge's /me", async () => {
    const request = vi.fn().mockResolvedValue(undefined);
    const http = { request, get: vi.fn() } as unknown as HttpClient;
    const me = vi.fn().mockResolvedValue(null);
    const edge: AuthSession = { me, login: vi.fn(), logout: vi.fn() };
    const { auth, devPersonas } = httpDevSignIn(http, edge, [persona]);

    await devPersonas.signInAs("administrator-a");
    expect(request).toHaveBeenCalledWith("POST", "/dev-sign-in", {
      body: { username: "synthetic.administrator.a@bmc.example" },
    });
    await auth.logout();
    expect(request).toHaveBeenLastCalledWith("POST", "/dev-sign-in/logout");
    expect(edge.logout).not.toHaveBeenCalled();
    expect(auth.me).toBe(me);
    await expect(devPersonas.signInAs("nobody")).rejects.toThrow(/Unknown persona/);
  });
});
