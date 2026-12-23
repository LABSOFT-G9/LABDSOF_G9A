import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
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
});
