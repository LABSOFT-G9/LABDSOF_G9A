import { describe, expect, it, vi } from "vitest";
import { createHttpClient } from "@/adapters/http/client";
import { httpNotificationApi } from "@/adapters/http/notification-api";
import { ContractError } from "@/shared/lib/errors";
import { notification } from "@/test/notification-fixtures";

function setup(body: unknown, status = 200) {
  const fetcher = vi.fn(async () =>
    status === 204 ? new Response(null, { status }) : Response.json(body, { status }),
  );
  return { api: httpNotificationApi(createHttpClient("", fetcher)), fetcher };
}

const lastCall = (fetcher: ReturnType<typeof setup>["fetcher"]) => {
  const [url, init] = fetcher.mock.lastCall as unknown as [string, RequestInit];
  return { url, init, headers: new Headers(init.headers) };
};

describe("httpNotificationApi (US-10 inbox)", () => {
  it("lists the inbox under the edge prefix, with the page size and the cursor", async () => {
    const page = { items: [notification()], nextBefore: "0199f2a5-0000-7000-8000-000000000001" };
    const { api, fetcher } = setup(page);
    await expect(api.list({ limit: 20, before: "n/1" })).resolves.toEqual(page);
    const { url, init, headers } = lastCall(fetcher);
    expect(url).toBe("/api/notifications/notifications?limit=20&before=n%2F1");
    expect(init.method).toBe("GET");
    // A read carries no CSRF header.
    expect(headers.get("X-BMC-CSRF")).toBeNull();
  });

  it("asks for the first page without a cursor", async () => {
    const { api, fetcher } = setup({ items: [], nextBefore: null });
    await api.list({});
    expect(lastCall(fetcher).url).toBe("/api/notifications/notifications");
  });

  it("refuses a priority it does not know, instead of guessing", async () => {
    const { api } = setup({ items: [{ ...notification(), priority: "urgent" }], nextBefore: null });
    await expect(api.list({})).rejects.toBeInstanceOf(ContractError);
  });

  it("reads the unread count", async () => {
    const { api, fetcher } = setup({ unread: 3 });
    await expect(api.unreadCount()).resolves.toEqual({ unread: 3 });
    expect(lastCall(fetcher).url).toBe("/api/notifications/notifications/unread-count");
  });

  it("marks one read with the CSRF header, and accepts the 204", async () => {
    const { api, fetcher } = setup(null, 204);
    await expect(api.markRead("n/1")).resolves.toBeUndefined();
    const { url, init, headers } = lastCall(fetcher);
    expect(url).toBe("/api/notifications/notifications/n%2F1/read");
    expect(init.method).toBe("POST");
    expect(headers.get("X-BMC-CSRF")).toBe("1");
    expect(init.body).toBeNull();
  });

  it("marks all read and reads how many changed", async () => {
    const { api, fetcher } = setup({ marked: 2 });
    await expect(api.markAllRead()).resolves.toEqual({ marked: 2 });
    const { url, headers } = lastCall(fetcher);
    expect(url).toBe("/api/notifications/notifications/read-all");
    expect(headers.get("X-BMC-CSRF")).toBe("1");
  });
});
