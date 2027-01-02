import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import type { IssueState, ReportSummary } from "@/contracts/issue";
import { stubIssueApi } from "@/test/fakes";
import { renderApp } from "@/test/render-app";

const BUILDING_A = "0199f2a0-0000-7000-8000-00000000b001";
const report = (n: number, areaLabel: string, state: IssueState): ReportSummary => ({
  reportId: `r${n}`,
  issueId: `i${n}`,
  buildingId: BUILDING_A,
  areaId: `a${n}`,
  areaLabel,
  source: "resident",
  authoredByMe: false,
  submittedAt: `2026-11-2${n}T10:00:00Z`,
  issue: { state, version: 1 },
});
const REPORTS = [
  report(1, "Garage level -1", "received"),
  report(2, "Entrance hall", "scheduled"),
  report(3, "Unit 2B", "resolved"),
];
const services = {
  issues: stubIssueApi({ listReports: async () => ({ items: REPORTS, page: 0, size: 20, hasMore: false }) }),
};

describe("reports list", () => {
  it("filters by stage, searches by area, and clears both", async () => {
    const user = userEvent.setup();
    localStorage.setItem("bmc-mock-persona", "administrator-a");
    renderApp("/reports", { services });

    const filters = await screen.findByRole("group", { name: "Show reports" });
    const all = within(filters).getByRole("button", { name: /^All/ });
    expect(all).toHaveAttribute("aria-pressed", "true");
    const total = screen.getAllByRole("link").filter((l) => l.getAttribute("href")?.startsWith("/reports/r")).length;

    expect(total).toBe(3);
    await user.click(within(filters).getByRole("button", { name: /^Waiting/ }));
    expect(screen.getAllByRole("link").filter((l) => l.getAttribute("href")?.startsWith("/reports/r"))).toHaveLength(1);
    expect(screen.getByText("1 of 3 reports")).toBeInTheDocument();
    await user.click(within(filters).getByRole("button", { name: /^Closed/ }));
    expect(screen.getByRole("link", { name: "Unit 2B" })).toBeInTheDocument();
    await user.click(all);

    await user.type(screen.getByRole("searchbox", { name: "Search by area" }), "no such area");
    expect(screen.getByText("No report matches")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(screen.getByText("3 reports")).toBeInTheDocument();
    expect(screen.getByRole("searchbox", { name: "Search by area" })).toHaveValue("");
  });

  it("shows each report's floor, read from its area", async () => {
    localStorage.setItem("bmc-mock-persona", "administrator-a");
    renderApp("/reports", { services });
    const link = await screen.findAllByRole("link", { name: "Garage level -1" });
    expect(link[0]!.closest("li")).toHaveTextContent("Basement -1");
  });
});
