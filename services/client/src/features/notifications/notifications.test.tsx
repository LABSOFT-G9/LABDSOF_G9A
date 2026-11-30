import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ApiError } from "@/shared/lib/errors";
import { stubNotificationApi } from "@/test/fakes";
import { notification } from "@/test/notification-fixtures";
import { renderApp } from "@/test/render-app";

/** US-10-02: the in-app inbox and the top bar's bell, through the whole app (router, guards, mock adapters). */

const signInAs = (persona: string) => localStorage.setItem("bmc-mock-persona", persona);
const bell = (unread: RegExp | string) => screen.findByRole("link", { name: unread });
const inbox = async () => {
  await screen.findByRole("heading", { level: 1, name: "Notifications" });
  return screen.findByRole("list", { name: "Notifications" });
};

describe("the inbox, over the mock Notification service", () => {
  it("shows the unread count on the bell and the caller's own notifications, newest first", async () => {
    signInAs("resident-a1");
    const user = userEvent.setup();
    renderApp("/dashboard");

    await user.click(await bell("Notifications, 2 unread"));
    const list = await inbox();
    const items = within(list).getAllByRole("listitem");
    expect(items).toHaveLength(20);

    // The booking, with its window, then the triage, with what was decided, marked important.
    expect(items[0]).toHaveTextContent("A visit was booked for an issue you follow.");
    expect(items[0]).toHaveTextContent("Visit:");
    expect(items[0]).toHaveTextContent("Unread");
    expect(items[1]).toHaveTextContent("An issue you follow was triaged.");
    expect(items[1]).toHaveTextContent("Category:Electrical");
    expect(items[1]).toHaveTextContent("Urgency:High");
    expect(items[1]).toHaveTextContent("Important");
    expect(items[2]).not.toHaveTextContent("Unread");

    // By keyboard: on the last page the button goes away, so the first new notification takes the focus.
    screen.getByRole("button", { name: "Show more" }).focus();
    await user.keyboard("{Enter}");
    await waitFor(() => expect(within(list).getAllByRole("listitem")).toHaveLength(23));
    expect(screen.queryByRole("button", { name: "Show more" })).not.toBeInTheDocument();
    await waitFor(() => expect(within(list).getAllByRole("listitem")[20]).toHaveFocus());
  });

  it("opens the issue a notification is about and marks it read", async () => {
    signInAs("resident-a1");
    const user = userEvent.setup();
    renderApp("/notifications");
    const list = await inbox();

    // The second item: the unread triage of "Entrance hall" (the third is an older, read one).
    const triaged = within(list).getAllByRole("listitem")[1]!;
    await user.click(within(triaged).getByRole("link", { name: "An issue you follow was triaged." }));
    await screen.findByRole("heading", { level: 1, name: "Entrance hall" });
    expect(await bell("Notifications, 1 unread")).toBeInTheDocument();
  });

  it("marks one read by keyboard, then all, and says how many", async () => {
    signInAs("resident-a1");
    const user = userEvent.setup();
    renderApp("/notifications");
    await inbox();

    const markOne = screen.getByRole("button", { name: "Mark as read: A visit was booked for an issue you follow." });
    markOne.focus();
    await user.keyboard("{Enter}");
    expect(await bell("Notifications, 1 unread")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Mark as read: A visit was booked for an issue you follow." }),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Mark all as read" }));
    expect(await screen.findByText("Marked 1 as read.")).toBeInTheDocument();
    expect(await bell("Notifications")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("button", { name: "Mark all as read" })).not.toBeInTheDocument());
    expect(screen.queryByText("Unread")).not.toBeInTheDocument();
  });

  it("shows another person only their own, and no link where there is no page to open", async () => {
    signInAs("contractor");
    renderApp("/notifications");
    const list = await inbox();
    const items = within(list).getAllByRole("listitem");
    expect(items).toHaveLength(1);
    expect(items[0]).toHaveTextContent("You have a new work request: Roof terrace.");
    expect(within(list).queryByRole("link")).not.toBeInTheDocument();
    expect(list).not.toHaveTextContent("triaged");
  });
});

describe("the inbox, with a stubbed service", () => {
  it("links only to pages of this app, and shows the service's title for a template it does not know", async () => {
    signInAs("resident-a1");
    const notifications = stubNotificationApi({
      unreadCount: async () => ({ unread: 3 }),
      list: async () => ({
        items: [
          notification({ id: "n1", link: "https://evil.test/issues/0199f2a1-0000-7000-8000-000000002001" }),
          notification({ id: "n2", link: "//evil.test/x", templateKey: "issue.resolved", params: { issueId: "x" } }),
          notification({ id: "n3", templateKey: "issue.archived", title: "An issue was archived.", link: null }),
        ],
        nextBefore: null,
      }),
    });
    renderApp("/notifications", { services: { notifications } });
    const list = await inbox();
    expect(within(list).queryByRole("link")).not.toBeInTheDocument();
    expect(list).toHaveTextContent("An issue you follow was triaged.");
    expect(list).toHaveTextContent("An issue you follow was resolved.");
    expect(list).toHaveTextContent("An issue was archived.");
  });

  it("shows the empty state", async () => {
    signInAs("resident-a1");
    const notifications = stubNotificationApi({
      unreadCount: async () => ({ unread: 0 }),
      list: async () => ({ items: [], nextBefore: null }),
    });
    renderApp("/notifications", { services: { notifications } });
    expect(await screen.findByText("No notifications yet")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Mark all as read" })).not.toBeInTheDocument();
  });

  it("keeps the rest of the app working while the service is down", async () => {
    signInAs("resident-a1");
    // What nginx answers on /api/notifications while Traefik does not route the service (a 404, not retried).
    const down = () => Promise.reject(new ApiError(404, "UNKNOWN_ERROR", "The request failed (HTTP 404).", "c-1"));
    const notifications = stubNotificationApi({ unreadCount: vi.fn(down), list: vi.fn(down) });
    const user = userEvent.setup();
    renderApp("/reports", { services: { notifications } });

    // The reports still load, and the bell still opens the inbox, without a count.
    await screen.findByRole("heading", { level: 1, name: "Reports" });
    await user.click(await bell("Notifications"));
    await screen.findByRole("heading", { level: 1, name: "Notifications" });
    expect(await screen.findByRole("button", { name: "Try again" })).toBeInTheDocument();
  });

  it("explains when a notification could not be marked read", async () => {
    signInAs("resident-a1");
    const notifications = stubNotificationApi({
      unreadCount: async () => ({ unread: 1 }),
      list: async () => ({ items: [notification()], nextBefore: null }),
      markRead: async () => {
        throw new ApiError(404, "NOT_FOUND", "Not found.", "c-2");
      },
    });
    const user = userEvent.setup();
    renderApp("/notifications", { services: { notifications } });
    await inbox();
    await user.click(screen.getByRole("button", { name: /^Mark as read/ }));
    expect(await screen.findByText("It could not be marked as read. Try again.")).toBeInTheDocument();
  });
});
