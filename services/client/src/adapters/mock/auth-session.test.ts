import { describe, expect, it } from "vitest";
import { createMockIdentity, mockAuthSession } from "@/adapters/mock/auth-session";
import { createMockRuntime } from "@/adapters/mock/runtime";

const memoryStorage = () => {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
  };
};

describe("mock identity", () => {
  it("is signed out until a persona is chosen", () => {
    const identity = createMockIdentity(memoryStorage());
    expect(identity.current()).toBeNull();
    identity.set("administrator-a");
    expect(identity.currentId()).toBe("administrator-a");
  });

  it("with sign-in disabled, falls back to the given persona and returns to it on sign-out", async () => {
    const identity = createMockIdentity(memoryStorage(), "resident-a1");
    const auth = mockAuthSession(identity, createMockRuntime({ latencyMs: 0, allowFailures: false }));
    expect(auth.currentId()).toBe("resident-a1");
    await auth.signInAs("contractor");
    expect((await auth.me())?.contractor).not.toBeNull();
    await auth.logout();
    expect(auth.currentId()).toBe("resident-a1");
    expect(await auth.me()).not.toBeNull();
  });
});
