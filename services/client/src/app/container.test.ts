import { describe, expect, it, vi } from "vitest";
import { createContainer } from "@/app/container";
import { testConfig } from "@/test/render-app";
import { stubIssueApi } from "@/test/fakes";

describe("createContainer", () => {
  it("wires mock adapters and offers dev personas in mock mode", () => {
    const services = createContainer(testConfig, {}, {});
    expect(services.devPersonas?.list().map((p) => p.id)).toEqual([
      "resident-a1",
      "resident-a2",
      "resident-b1",
      "administrator-a",
      "administrator-b",
      "contractor",
      "platform-staff",
    ]);
  });

  it("wires HTTP adapters and no personas in http mode", () => {
    const services = createContainer({ ...testConfig, adapters: "http" }, {}, {});
    expect(services.devPersonas).toBeUndefined();
  });

  it("lets one port differ from the rest", async () => {
    const services = createContainer({ ...testConfig, adapters: "http" }, {}, { issues: "mock" });
    // Issues mocked while sign-in is real: no persona to filter by, so every synthetic issue is listed.
    await expect(services.issues.list({})).resolves.toMatchObject({ items: { length: 6 } });
    expect(services.devPersonas).toBeUndefined();
  });

  it("wires no sign-in and no network in landing mode, whatever the adapters say", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const services = createContainer({ ...testConfig, adapters: "http", siteMode: "landing" }, {}, { issues: "http" });
    expect(services.devPersonas).toBeUndefined();
    await expect(services.auth.me()).resolves.toBeNull();
    await services.auth.login("/dashboard");
    await expect(services.auth.me()).resolves.toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it("lets tests replace any port", async () => {
    const issues = stubIssueApi({ list: async () => ({ items: [], page: 0, size: 20, hasMore: false }) });
    expect(createContainer(testConfig, { issues }, {}).issues).toBe(issues);
  });
});
