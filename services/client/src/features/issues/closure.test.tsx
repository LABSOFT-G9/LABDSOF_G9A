import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { axe } from "vitest-axe";
import type { Issue } from "@/contracts/issue";
import { PROCESSING_POLL_MS } from "@/features/issues/api";
import { ApiError } from "@/shared/lib/errors";
import { booking, completion, intervention } from "@/test/dispatch-fixtures";
import { stubDispatchApi, stubIssueApi } from "@/test/fakes";
import { renderApp } from "@/test/render-app";

/** US-09-03, the part Issue serves (US-09-02): validating, closing, cancelling and reopening an issue. */

const UNIT_2B = "0199f2a1-0000-7000-8000-000000002003"; // Building A, scheduled, Resident A1's
const ROOF = "0199f2a1-0000-7000-8000-000000002004"; // Building B, in progress, booked at the calendar
const LAST_UPDATE = "2026-12-03T10:15:00Z";
const SLOW = { timeout: 3000 };

const signInAs = (persona: string) => localStorage.setItem("bmc-mock-persona", persona);
const cardOf = async (heading: string) =>
  (await screen.findByRole("heading", { name: heading })).closest("[data-slot=card]") as HTMLElement;
const announced = (card: HTMLElement, text: string) =>
  waitFor(() => expect(within(card).getByRole("status")).toHaveTextContent(text), SLOW);

function issue(overrides: Partial<Issue> = {}): Issue {
  return {
    issueId: UNIT_2B,
    buildingId: "0199f2a0-0000-7000-8000-00000000b001",
    buildingName: "Synthetic Building A",
    areaLabel: "Unit 2B",
    state: "awaiting_validation",
    version: 7,
    createdAt: "2026-11-30T09:00:00Z",
    triage: null,
    suggestion: null,
    ...overrides,
  };
}

/** Both services stubbed: Issue's view of the issue, and Dispatch's view of its intervention. */
function stubs(
  current: Issue,
  work: Parameters<typeof intervention>[0],
  rest: Parameters<typeof stubIssueApi>[0] = {},
) {
  const confirmed = booking({ state: "confirmed", source: "calendar", pendingAction: null });
  return {
    issues: stubIssueApi({
      getIssue: vi.fn(async () => current),
      getHistory: vi.fn(async () => ({
        items: [
          {
            sequence: 1,
            type: "intervention_started",
            visibility: "public" as const,
            actorRole: "contractor" as const,
            occurredAt: LAST_UPDATE,
          },
        ],
      })),
      ...rest,
    }),
    dispatch: stubDispatchApi({
      listInterventions: vi.fn(async () => ({ items: [intervention({ booking: confirmed, ...work })] })),
    }),
  };
}
const reported = { state: "completion_reported" as const, completions: [completion()] };

describe("the closure panel, for the building's administrator", () => {
  it("validates reported work, then reopens the issue", async () => {
    signInAs("administrator-a");
    const user = userEvent.setup();
    renderApp(`/issues/${UNIT_2B}`);
    const work = await cardOf("Work");
    const card = await cardOf("Closure");
    expect(within(card).queryByRole("button", { name: "Validate and close" })).not.toBeInTheDocument();

    await user.click(within(work).getByRole("button", { name: "Report completion for the contractor" }));
    await user.type(within(work).getByLabelText("What was done"), "Replaced the valve.");
    await user.type(within(work).getByLabelText("Why you report it"), "By phone.");
    await user.click(within(work).getByRole("button", { name: "Report completion" }));
    await announced(work, "Completion reported.");

    await user.click(await within(card).findByRole("button", { name: "Validate and close" }, SLOW));
    expect(within(card).getByLabelText("Reason (optional)")).toBeInTheDocument();
    await user.click(within(card).getByRole("button", { name: "Validate and close" }));
    await announced(card, "Work validated. The issue is resolved.");
    const history = await cardOf("History");
    await waitFor(() => expect(history).toHaveTextContent("Validated after the completion report"), SLOW);

    await user.click(within(card).getByRole("button", { name: "Reopen the issue" }));
    await user.selectOptions(within(card).getByLabelText("Why it is reopened"), "problem_returned");
    await user.type(within(card).getByLabelText("Reason"), "It leaks again.");
    await user.click(within(card).getByRole("button", { name: "Reopen the issue" }));
    await announced(card, "The issue is back in triage.");
    await waitFor(() => expect(history).toHaveTextContent("The problem came back"), SLOW);
    expect(history).toHaveTextContent("It leaks again.");
    expect(await screen.findByRole("heading", { name: "Change the triage decision" })).toBeInTheDocument();
  }, 15_000);

  it("shows the pending cancellation after a manual closure, and why reopening is refused", async () => {
    signInAs("administrator-b");
    const user = userEvent.setup();
    renderApp(`/issues/${ROOF}`);
    const card = await cardOf("Closure");
    await user.click(within(card).getByRole("button", { name: "Close manually" }));
    await user.type(within(card).getByLabelText("Reason"), "Fixed by the caretaker.");
    await user.click(within(card).getByRole("button", { name: "Close the issue" }));
    await announced(card, "The issue is resolved.");
    await waitFor(() => expect(card).toHaveTextContent("Its status is “Cancellation pending”."), SLOW);
    expect(await cardOf("Booking")).toHaveTextContent("Cancellation pending");

    await user.click(within(card).getByRole("button", { name: "Reopen the issue" }));
    await user.selectOptions(within(card).getByLabelText("Why it is reopened"), "closed_by_mistake");
    await user.type(within(card).getByLabelText("Reason"), "Wrong issue.");
    await user.click(within(card).getByRole("button", { name: "Reopen the issue" }));
    const alert = await within(card).findByText("Wait for the intervention to end", undefined, SLOW);
    expect(alert.closest("[role=alert]")).toHaveTextContent("An earlier intervention has not ended yet.");
    expect(within(card).getByLabelText("Reason")).toHaveValue("Wrong issue.");
  }, 15_000);

  it("asks Dispatch again after a closure, until it has ended the intervention", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      signInAs("administrator-a");
      const services = stubs(issue({ state: "resolved" }), {});
      let state: "booked" | "cancelled" = "booked"; // Dispatch has not received the closure yet.
      const listInterventions = vi.fn(async () => ({
        items: [intervention({ state, booking: booking({ state: "confirmed", pendingAction: null }) })],
      }));
      renderApp(`/issues/${UNIT_2B}`, {
        services: { ...services, dispatch: stubDispatchApi({ listInterventions }) },
      });
      const card = await cardOf("Closure");
      await waitFor(() => expect(card).toHaveTextContent("Its status is “Booked”."));

      state = "cancelled";
      await act(() => vi.advanceTimersByTimeAsync(PROCESSING_POLL_MS + 100));
      await waitFor(() =>
        expect(within(card).queryByText("The intervention has not ended yet")).not.toBeInTheDocument(),
      );
      const calls = listInterventions.mock.calls.length;
      await act(() => vi.advanceTimersByTimeAsync(PROCESSING_POLL_MS * 2));
      expect(listInterventions).toHaveBeenCalledTimes(calls);
    } finally {
      vi.useRealTimers();
    }
  });

  it("cancels the issue for good", async () => {
    signInAs("administrator-a");
    const user = userEvent.setup();
    renderApp(`/issues/${UNIT_2B}`);
    const card = await cardOf("Closure");
    await user.click(within(card).getByRole("button", { name: "Cancel the issue" }));
    expect(card).toHaveTextContent("This is final: a cancelled issue cannot be reopened.");
    await user.type(within(card).getByLabelText("Reason"), "A duplicate.");
    await user.click(within(card).getByRole("button", { name: "Cancel the issue for good" }));
    await announced(card, "The issue is cancelled.");
    await waitFor(() => expect(card).toHaveTextContent("This issue was cancelled, and that is final."), SLOW);
    expect(within(card).queryByRole("button")).not.toBeInTheDocument();
  });

  it("says which fields are missing before sending", async () => {
    signInAs("administrator-a");
    const user = userEvent.setup();
    const reopenIssue = vi.fn();
    renderApp(`/issues/${UNIT_2B}`, {
      services: stubs(issue({ state: "resolved" }), { state: "closed" }, { reopenIssue }),
    });
    const card = await cardOf("Closure");
    await user.click(within(card).getByRole("button", { name: "Reopen the issue" }));
    await user.click(within(card).getByRole("button", { name: "Reopen the issue" }));
    expect(within(card).getByRole("alert")).toHaveTextContent("Nothing was changed. Check the highlighted fields.");
    expect(within(card).getByLabelText("Why it is reopened")).toHaveFocus();
    expect(within(card).getByLabelText("Why it is reopened")).toHaveAccessibleDescription("Choose why it is reopened.");
    expect(within(card).getByLabelText("Reason")).toHaveAccessibleDescription(
      expect.stringContaining("Give a reason."),
    );
    expect(reopenIssue).not.toHaveBeenCalled();
  });

  it("does not offer to validate while the completion report is on its way, and shows the last update", async () => {
    signInAs("administrator-a");
    renderApp(`/issues/${UNIT_2B}`, { services: stubs(issue({ state: "in_progress" }), reported) });
    const card = await cardOf("Closure");
    const title = await within(card).findByText("The completion report is on its way");
    expect(title.closest("[data-slot=alert]")).toHaveTextContent(/Last update of this issue: .*2026/);
    expect(within(card).queryByRole("button", { name: "Validate and close" })).not.toBeInTheDocument();
    expect(within(card).getByRole("button", { name: "Close manually" })).toBeInTheDocument();
  });

  it("does not offer to validate work that was already sent back", async () => {
    signInAs("administrator-a");
    renderApp(`/issues/${UNIT_2B}`, { services: stubs(issue(), { state: "in_progress" }) });
    const card = await cardOf("Closure");
    expect(await within(card).findByText("An update is on its way")).toBeInTheDocument();
    expect(within(card).queryByRole("button", { name: "Validate and close" })).not.toBeInTheDocument();
  });

  it("does not offer to validate until Dispatch's view of the work has loaded", async () => {
    signInAs("administrator-a");
    let answer: (value: { items: ReturnType<typeof intervention>[] }) => void = () => undefined;
    const listInterventions = vi.fn(
      () => new Promise<{ items: ReturnType<typeof intervention>[] }>((r) => (answer = r)),
    );
    const both = stubs(issue(), reported);
    renderApp(`/issues/${UNIT_2B}`, { services: { ...both, dispatch: stubDispatchApi({ listInterventions }) } });
    const card = await cardOf("Closure");
    expect(within(card).getByRole("button", { name: "Close manually" })).toBeInTheDocument();
    expect(within(card).queryByRole("button", { name: "Validate and close" })).not.toBeInTheDocument();
    const confirmed = booking({ state: "confirmed", source: "calendar", pendingAction: null });
    act(() => answer({ items: [intervention({ booking: confirmed, ...reported })] }));
    expect(await within(card).findByRole("button", { name: "Validate and close" })).toBeInTheDocument();
  });

  it("does not offer to validate when Dispatch's view of the work cannot be loaded, and asks again", async () => {
    signInAs("administrator-a");
    const confirmed = booking({ state: "confirmed", source: "calendar", pendingAction: null });
    let down = true;
    const listInterventions = vi.fn(async () => {
      if (down) throw new ApiError(403, "FORBIDDEN", "Not allowed"); // a 4xx is not retried
      return { items: [intervention({ booking: confirmed, ...reported })] };
    });
    const both = stubs(issue(), reported);
    renderApp(`/issues/${UNIT_2B}`, { services: { ...both, dispatch: stubDispatchApi({ listInterventions }) } });
    const card = await cardOf("Closure");
    const title = await within(card).findByText("The work's status could not be loaded", undefined, SLOW);
    expect(within(card).queryByRole("button", { name: "Validate and close" })).not.toBeInTheDocument();
    expect(within(card).getByRole("button", { name: "Close manually" })).toBeInTheDocument();
    down = false;
    await userEvent.click(
      within(title.closest("[data-slot=alert]") as HTMLElement).getByRole("button", { name: "Check again" }),
    );
    expect(await within(card).findByRole("button", { name: "Validate and close" }, SLOW)).toBeInTheDocument();
    expect(within(card).queryByText("The work's status could not be loaded")).not.toBeInTheDocument();
  });

  it("closes an open validation form when the work is sent back, before Issue hears of it", async () => {
    signInAs("administrator-a");
    const user = userEvent.setup();
    const confirmed = booking({ state: "confirmed", source: "calendar", pendingAction: null });
    let work = intervention({ booking: confirmed, ...reported });
    const closeIssue = vi.fn();
    const services = stubs(issue(), reported, { closeIssue });
    services.dispatch = stubDispatchApi({
      listInterventions: vi.fn(async () => ({ items: [work] })),
      requestRework: vi.fn(async () => {
        work = { ...work, state: "in_progress", version: work.version + 1 };
        return { interventionId: work.interventionId, state: "in_progress" as const, version: work.version };
      }),
    });
    renderApp(`/issues/${UNIT_2B}`, { services });
    const card = await cardOf("Closure");
    await user.click(await within(card).findByRole("button", { name: "Validate and close" }));
    expect(within(card).getByRole("button", { name: "Validate and close" })).toBeInTheDocument();

    // Another card on the page sends the work back. Issue still says "awaiting validation" (its stub never changes).
    const workCard = await cardOf("Work");
    await user.type(within(workCard).getByLabelText("What still needs doing"), "The tap still drips.");
    await user.click(within(workCard).getByRole("button", { name: "Send back" }));
    expect(await within(card).findByText("An update is on its way", undefined, SLOW)).toBeInTheDocument();
    expect(within(card).queryByLabelText("Reason (optional)")).not.toBeInTheDocument();
    expect(within(card).queryByRole("button", { name: "Validate and close" })).not.toBeInTheDocument();
    expect(closeIssue).not.toHaveBeenCalled();
  });

  it("explains a validation refused because the report has not arrived, with the last update", async () => {
    signInAs("administrator-a");
    const user = userEvent.setup();
    const closeIssue = vi.fn(async () => {
      throw new ApiError(409, "INVALID_TRANSITION", "No.", "corr-1", { currentState: "in_progress" });
    });
    renderApp(`/issues/${UNIT_2B}`, { services: stubs(issue(), reported, { closeIssue }) });
    const card = await cardOf("Closure");
    await user.click(await within(card).findByRole("button", { name: "Validate and close" }));
    await user.click(within(card).getByRole("button", { name: "Validate and close" }));
    const alert = (await within(card).findByText("Not possible now")).closest("[role=alert]")!;
    expect(alert).toHaveTextContent("The completion report has not reached this issue, which is now “In progress”.");
    expect(alert).toHaveTextContent(/Last update of this issue: .*2026/);
    expect(alert).toHaveTextContent("Reference: corr-1");
  });

  it("keeps what was written after a conflict, and decides on the reloaded version", async () => {
    signInAs("administrator-a");
    const user = userEvent.setup();
    const closeIssue = vi
      .fn()
      .mockRejectedValueOnce(
        new ApiError(409, "VERSION_CONFLICT", "Changed.", "corr-2", {
          currentVersion: 8,
          currentState: "awaiting_validation",
        }),
      )
      .mockResolvedValue({ issueId: UNIT_2B, state: "resolved", version: 9, kind: "manual", reasonCode: null });
    const getIssue = vi.fn(async () => issue({ version: closeIssue.mock.calls.length > 0 ? 8 : 7 }));
    renderApp(`/issues/${UNIT_2B}`, { services: stubs(issue(), reported, { closeIssue, getIssue }) });
    const card = await cardOf("Closure");
    await user.click(within(card).getByRole("button", { name: "Close manually" }));
    await user.type(within(card).getByLabelText("Reason"), "Fixed by the caretaker.");
    await user.click(within(card).getByRole("button", { name: "Close the issue" }));
    const manual = { kind: "manual", reason: "Fixed by the caretaker." };
    const alert = (await within(card).findByText("Someone changed this issue")).closest("[role=alert]")!;
    expect(closeIssue).toHaveBeenLastCalledWith(UNIT_2B, 7, manual, expect.any(String));

    await user.click(within(alert as HTMLElement).getByRole("button", { name: "Reload the issue" }));
    await waitFor(() => expect(within(card).queryByRole("alert")).not.toBeInTheDocument());
    expect(within(card).getByLabelText("Reason")).toHaveValue("Fixed by the caretaker.");
    await user.click(within(card).getByRole("button", { name: "Close the issue" }));
    await waitFor(() => expect(closeIssue).toHaveBeenLastCalledWith(UNIT_2B, 8, manual, expect.any(String)));
    expect(closeIssue.mock.calls[0]![3]).not.toBe(closeIssue.mock.calls[1]![3]);
  });

  it("has no automatic accessibility violations, with a form open", async () => {
    signInAs("administrator-a");
    const user = userEvent.setup();
    const { container } = renderApp(`/issues/${UNIT_2B}`, {
      services: stubs(issue({ state: "resolved" }), { state: "cancellation_pending" }),
    });
    const card = await cardOf("Closure");
    expect(await within(card).findByText("The intervention has not ended yet")).toBeInTheDocument();
    await user.click(within(card).getByRole("button", { name: "Reopen the issue" }));
    const results = await axe(container, {
      rules: { "color-contrast": { enabled: false }, "landmark-unique": { enabled: false } },
    });
    expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  });
});

it("never shows a resident the closure panel", async () => {
  signInAs("resident-a1");
  renderApp(`/issues/${UNIT_2B}`);
  await screen.findByRole("heading", { name: "History" });
  expect(screen.queryByRole("heading", { name: "Closure" })).not.toBeInTheDocument();
});
