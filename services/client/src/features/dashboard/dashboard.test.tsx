import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import type { DispatchApi } from "@/ports/dispatch-api";
import { ApiError } from "@/shared/lib/errors";
import { assignment } from "@/test/dispatch-fixtures";
import { stubDispatchApi, stubNotificationApi } from "@/test/fakes";
import { renderApp } from "@/test/render-app";

const signIn = (persona: string) => localStorage.setItem("bmc-mock-persona", persona);

describe("dashboard", () => {
  it("gives an administrator the building's figures, what needs attention and the floors", async () => {
    signIn("administrator-a");
    renderApp("/dashboard");

    const tiles = await screen.findByRole("region", { name: "Synthetic Building A" });
    for (const label of [
      "Open issues",
      "Awaiting triage",
      "Urgent",
      "Under way",
      "Resolved",
      "Typical age",
      "Time to triage",
      "Time to close",
    ]) {
      expect(within(tiles).getByText(label)).toBeInTheDocument();
    }
    expect(screen.getByRole("heading", { name: "Needs attention" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Where issues are" })).toBeInTheDocument();
    // Without WebGL the floors are a list of buttons; choosing one lists its open issues.
    await userEvent.click(screen.getByRole("button", { name: /Basement -1/ }));
    const floor = await screen.findByRole("heading", { name: "Open issues on Basement -1" });
    expect(
      within(floor.parentElement!)
        .getAllByRole("link")
        .map((link) => link.textContent),
    ).toContain("Garage level -1");
  });

  it("counts the open issues whose floor is not known, so the floors add up to the open ones", async () => {
    signIn("administrator-a");
    renderApp("/dashboard");

    const tiles = await screen.findByRole("region", { name: "Synthetic Building A" });
    const open = Number(within(tiles).getByText("Open issues").nextElementSibling!.textContent);
    const count = (row: HTMLElement) => Number.parseInt(within(row).getByText(/^\d+ open issues?$/).textContent, 10);
    // "Stairwell" names no floor.
    const unplaced = count(screen.getByText("Floor not known").parentElement!);
    const placed = screen.getAllByRole("button", { name: /\d+ open issues?$/ }).map(count);
    expect(unplaced).toBeGreaterThan(0);
    expect(placed.reduce((sum, n) => sum + n, unplaced)).toBe(open);
  });

  it("gives a resident their building, their floor and their latest issues", async () => {
    signIn("resident-a1");
    renderApp("/dashboard");

    expect(await screen.findByRole("heading", { name: "Latest issues" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Report a fault" })).toHaveAttribute("href", "/reports/new");
    // Unit 2B is on floor 2: the floor list marks it.
    expect(screen.getByText("Floor 2").closest("li")).toHaveAttribute("aria-current", "location");
    expect(screen.queryByText("Needs attention")).not.toBeInTheDocument();
  });

  it("gives a contractor their requests, no building", async () => {
    signIn("contractor");
    renderApp("/dashboard");

    expect(await screen.findByRole("heading", { name: "Your requests" })).toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: "Latest requests" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "All requests" })).toHaveAttribute("href", "/requests");
    expect(screen.queryByText("You are not a member of any building yet.")).not.toBeInTheDocument();
  });

  /** What the HTTP adapter makes of `/me` for someone with no building: it cannot say who is a contractor (#80). */
  describe("for someone with no building, over HTTP", () => {
    const NO_BUILDING = "You are not a member of any building yet.";
    const session = {
      sub: "synthetic-user",
      name: "Synthetic Person",
      email: null,
      memberships: [],
      platformRoles: [],
      contractor: null,
    };
    const renderWith = (listAssignments: DispatchApi["listAssignments"]) =>
      renderApp("/dashboard", {
        services: {
          auth: { me: async () => session, login: async () => undefined, logout: async () => undefined },
          dispatch: stubDispatchApi({ listAssignments }),
          notifications: stubNotificationApi({ unreadCount: async () => ({ unread: 0 }) }),
        },
      });

    it("says they have no building when they have no requests either", async () => {
      renderWith(async () => ({ items: [] }));

      expect(await screen.findByText(NO_BUILDING)).toBeInTheDocument();
      expect(screen.queryByRole("heading", { name: "Your requests" })).not.toBeInTheDocument();
      expect(screen.queryByText("The requests sent to you.")).not.toBeInTheDocument();
    });

    it("shows their requests when they have some", async () => {
      renderWith(async () => ({ items: [assignment()] }));

      expect(await screen.findByRole("heading", { name: "Your requests" })).toBeInTheDocument();
      expect(screen.getByText("The requests sent to you.")).toBeInTheDocument();
      expect(screen.queryByText(NO_BUILDING)).not.toBeInTheDocument();
    });

    it("offers to try again, and claims nothing, when the requests cannot be read", async () => {
      renderWith(() => Promise.reject(new ApiError(403, "FORBIDDEN", "Not allowed"))); // a 4xx is not retried

      expect(await screen.findByRole("button", { name: "Try again" })).toBeInTheDocument();
      expect(screen.queryByText(NO_BUILDING)).not.toBeInTheDocument();
      expect(screen.queryByRole("heading", { name: "Your requests" })).not.toBeInTheDocument();
    });
  });
});
