import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { IssueProgress } from "@/features/issues/issue-progress";

describe("IssueProgress", () => {
  it("bar: says the state and the step in words", () => {
    render(<IssueProgress state="scheduled" />);
    const bar = screen.getByRole("progressbar", { name: "Progress" });
    expect(bar).toHaveAttribute("aria-valuenow", "5");
    expect(bar).toHaveAttribute("aria-valuetext", "Scheduled, step 5 of 8");
  });

  it("steps: marks done, current and upcoming steps in text", () => {
    render(<IssueProgress state="triaged" variant="steps" />);
    const steps = screen.getAllByRole("listitem");
    expect(steps).toHaveLength(8);
    expect(steps[0]).toHaveTextContent("Received, done");
    expect(steps[2]).toHaveAttribute("aria-current", "step");
    expect(steps[2]).toHaveTextContent("Triaged, now");
    expect(steps[7]).toHaveTextContent("Resolved, to come");
  });

  it("a cancelled issue says it left the path", () => {
    render(<IssueProgress state="cancelled" variant="steps" />);
    expect(screen.getByText(/Cancelled: this issue left the path/)).toBeInTheDocument();
    expect(screen.queryByRole("listitem", { current: "step" })).toBeNull();
  });
});
