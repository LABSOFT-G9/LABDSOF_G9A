import { describe, expect, it } from "vitest";
import { createMockIdentity } from "@/adapters/mock/auth-session";
import { mockNotificationApi } from "@/adapters/mock/notification-api";
import { createMockRuntime } from "@/adapters/mock/runtime";
import type { ApiError } from "@/shared/lib/errors";

const runtime = createMockRuntime({ latencyMs: 0, allowFailures: false, readSearch: () => "" });
const now = new Date("2026-11-28T12:00:00Z");
const clock = { now: () => now };

function world(persona: string | null = "resident-a1") {
  const identity = createMockIdentity();
  identity.set(persona);
  return { api: mockNotificationApi(identity, runtime, clock, true), identity };
}

const rejection = (promise: Promise<unknown>) =>
  promise.then(
    () => null,
    (error: ApiError) => error,
  );

describe("mockNotificationApi (same rules as the Notification service)", () => {
  it("lists only the caller's own notifications, newest first, paged by cursor", async () => {
    const { api } = world();
    const first = await api.list({ limit: 20 });
    expect(first.items).toHaveLength(20);
    expect(first.items[0]).toMatchObject({ templateKey: "booking.confirmed", read: false });
    const times = first.items.map((n) => Date.parse(n.createdAt));
    expect(times).toEqual([...times].sort((a, b) => b - a));
    expect(first.nextBefore).toBe(first.items.at(-1)!.id);

    const second = await api.list({ limit: 20, before: first.nextBefore! });
    expect(second.items.length).toBeGreaterThan(0);
    expect(second.nextBefore).toBeNull();
    expect(second.items.map((n) => n.id)).not.toContain(first.items[0]!.id);
    // The answer never carries the recipient.
    expect(second.items[0]).not.toHaveProperty("recipientId");
  });

  it("does not let a cursor from another inbox reach it", async () => {
    const contractor = await world("contractor").api.list({});
    const { api } = world("administrator-b");
    const page = await api.list({ before: contractor.items[0]!.id });
    expect(page.items.map((n) => n.templateKey)).toEqual(["intervention.completed"]);
  });

  it("counts the unread, marks one read once and keeps the first readAt", async () => {
    const { api } = world();
    await expect(api.unreadCount()).resolves.toEqual({ unread: 2 });
    const [latest] = (await api.list({})).items;
    await api.markRead(latest!.id);
    await api.markRead(latest!.id);
    await expect(api.unreadCount()).resolves.toEqual({ unread: 1 });
    const again = (await api.list({})).items[0]!;
    expect(again).toMatchObject({ read: true, readAt: now.toISOString() });
  });

  it("answers 404 for another user's notification, as for an unknown one", async () => {
    const theirs = (await world("contractor").api.list({})).items[0]!;
    const { api } = world();
    await expect(rejection(api.markRead(theirs.id))).resolves.toMatchObject({ status: 404 });
    await expect(rejection(api.markRead("0199f2a5-0000-7000-8000-ffffffffffff"))).resolves.toMatchObject({
      status: 404,
    });
  });

  it("marks all read and says how many changed", async () => {
    const { api } = world();
    await expect(api.markAllRead()).resolves.toEqual({ marked: 2 });
    await expect(api.markAllRead()).resolves.toEqual({ marked: 0 });
    await expect(api.unreadCount()).resolves.toEqual({ unread: 0 });
  });

  it("answers 401 without a session", async () => {
    const { api } = world(null);
    await expect(rejection(api.list({}))).resolves.toMatchObject({ status: 401 });
    await expect(rejection(api.unreadCount())).resolves.toMatchObject({ status: 401 });
  });
});
