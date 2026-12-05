import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { axe } from "vitest-axe";
import { createContainer } from "@/app/container";
import type { IssueApi } from "@/ports/issue-api";
import { ApiError } from "@/shared/lib/errors";
import { assignment, booking, completion, intervention } from "@/test/dispatch-fixtures";
import { stubDispatchApi } from "@/test/fakes";
import { renderApp, testConfig } from "@/test/render-app";

/** US-09-03, the parts Dispatch serves (US-09-01): start, completion and rework, for the administrator and the contractor. */

const UNIT_2B = "0199f2a1-0000-7000-8000-000000002003"; // Building A, booked
const LIFT = "0199f2a1-0000-7000-8000-000000002006"; // Building A, waiting for a booking
const UNIT_2B_INTERVENTION = "0199f2a2-0000-7000-8000-000000000001";

const signInAs = (persona: string) => localStorage.setItem("bmc-mock-persona", persona);
const workCard = async () =>
  (await screen.findByRole("heading", { name: "Work" })).closest("[data-slot=card]") as HTMLElement;

describe("the work, for the building's administrator", () => {
  it("reports completion for the contractor with a reason, then sends it back for rework", async () => {
    signInAs("administrator-a");
    const user = userEvent.setup();
    renderApp(`/issues/${UNIT_2B}`);
    const card = await workCard();
    expect(card).toHaveTextContent("The visit is booked.");

    await user.click(within(card).getByRole("button", { name: "Report completion for the contractor" }));
    await user.type(within(card).getByLabelText("What was done"), "Replaced the valve and tested for leaks.");
    await user.type(within(card).getByLabelText("Why you report it"), "The contractor reported it by phone.");
    await user.click(within(card).getByRole("button", { name: "Report completion" }));

    await waitFor(() => expect(within(card).getByRole("status")).toHaveTextContent("Completion reported."), {
      timeout: 3000,
    });
    expect(card).toHaveTextContent("Completion reported");
    expect(within(card).getByText("Report 1")).toBeInTheDocument();
    expect(card).toHaveTextContent("Reported by an administrator for the contractor");
    expect(within(card).getByText("The contractor reported it by phone.")).toBeInTheDocument();
    expect(card).toHaveTextContent("To accept the work, validate it under Closure.");

    await user.type(within(card).getByLabelText("What still needs doing"), "The tap still drips.");
    await user.click(within(card).getByRole("button", { name: "Send back" }));
    await waitFor(() => expect(within(card).getByRole("status")).toHaveTextContent("Sent back for rework."), {
      timeout: 3000,
    });
    await waitFor(() => expect(card).toHaveTextContent("The work is in progress."));
    expect(card).toHaveTextContent("Sent back for rework");
    expect(within(card).getByText("The tap still drips.")).toBeInTheDocument();
  });

  it("explains what is missing before sending", async () => {
    signInAs("administrator-a");
    const user = userEvent.setup();
    const reportCompletion = vi.fn();
    const dispatch = stubDispatchApi({
      listInterventions: vi.fn(async () => ({
        items: [intervention({ state: "in_progress", booking: booking({ state: "confirmed", source: "calendar" }) })],
      })),
      reportCompletion,
    });
    renderApp(`/issues/${UNIT_2B}`, { services: { dispatch } });
    const card = await workCard();
    await user.click(within(card).getByRole("button", { name: "Report completion for the contractor" }));
    await user.type(within(card).getByLabelText("What was done"), "Fixed");
    await user.click(within(card).getByRole("button", { name: "Report completion" }));

    expect(within(card).getByRole("alert")).toHaveTextContent("Nothing was sent. Check the fields below.");
    expect(within(card).getByLabelText("What was done")).toHaveAccessibleDescription(
      expect.stringContaining("Use at least 10 characters."),
    );
    expect(within(card).getByLabelText("Why you report it")).toHaveAccessibleDescription(
      expect.stringContaining("Give a reason."),
    );
    expect(within(card).getByLabelText("What was done")).toHaveFocus();
    expect(reportCompletion).not.toHaveBeenCalled();
  });

  it("sends the version it was opened on, and offers a reload after a conflict", async () => {
    signInAs("administrator-a");
    const user = userEvent.setup();
    const listInterventions = vi
      .fn()
      .mockResolvedValueOnce({
        items: [intervention({ state: "completion_reported", version: 7, completions: [completion()] })],
      })
      .mockResolvedValue({
        items: [intervention({ state: "completion_reported", version: 8, completions: [completion()] })],
      });
    const requestRework = vi
      .fn()
      .mockRejectedValueOnce(
        new ApiError(409, "VERSION_CONFLICT", "Changed.", "corr-1", {
          currentVersion: 8,
          currentState: "completion_reported",
        }),
      )
      .mockResolvedValue({ interventionId: UNIT_2B_INTERVENTION, state: "in_progress", version: 9 });
    const dispatch = stubDispatchApi({ listInterventions, requestRework });
    renderApp(`/issues/${UNIT_2B}`, { services: { dispatch } });
    const card = await workCard();

    await user.type(within(card).getByLabelText("What still needs doing"), "The tap still drips.");
    await user.click(within(card).getByRole("button", { name: "Send back" }));
    const alert = await within(card).findByRole("alert");
    expect(alert).toHaveTextContent("The intervention changed");
    expect(alert).toHaveTextContent("Reference: corr-1");
    expect(requestRework).toHaveBeenLastCalledWith(UNIT_2B_INTERVENTION, 7, "The tap still drips.", expect.any(String));

    await user.click(within(alert).getByRole("button", { name: "Reload" }));
    await waitFor(() => expect(within(card).queryByRole("alert")).not.toBeInTheDocument());
    // What was typed stays; the next send is based on the version now shown.
    expect(within(card).getByLabelText("What still needs doing")).toHaveValue("The tap still drips.");
    await user.click(within(card).getByRole("button", { name: "Send back" }));
    await waitFor(() =>
      expect(requestRework).toHaveBeenLastCalledWith(
        UNIT_2B_INTERVENTION,
        8,
        "The tap still drips.",
        expect.any(String),
      ),
    );
  });

  it("says so when the issue was resolved meanwhile", async () => {
    signInAs("administrator-a");
    const user = userEvent.setup();
    const dispatch = stubDispatchApi({
      listInterventions: vi.fn(async () => ({
        items: [intervention({ state: "completion_reported", version: 7, completions: [completion()] })],
      })),
      requestRework: vi.fn(async () => {
        throw new ApiError(409, "INVALID_TRANSITION", "No.", "corr-2", { currentState: "resolved" });
      }),
    });
    renderApp(`/issues/${UNIT_2B}`, { services: { dispatch } });
    const card = await workCard();
    await user.type(within(card).getByLabelText("What still needs doing"), "The tap still drips.");
    await user.click(within(card).getByRole("button", { name: "Send back" }));
    const alert = await within(card).findByRole("alert");
    expect(alert).toHaveTextContent("Not possible now");
    expect(alert).toHaveTextContent("It is now “Resolved”. Nothing was sent.");
  });

  describe("when the issue answers later than the intervention, as the real services can", () => {
    /** Dispatch answers at once, so the form that sent the command is gone before the issue is fetched again. */
    function setUp(state: "in_progress" | "completion_reported") {
      signInAs("administrator-a");
      let current = intervention({
        state,
        version: 7,
        booking: booking({ state: "confirmed", source: "calendar" }),
        completions: state === "completion_reported" ? [completion()] : [],
      });
      const answer = (next: "in_progress" | "completion_reported") => {
        current = { ...current, state: next, version: current.version + 1, completions: [completion()] };
        return { interventionId: UNIT_2B_INTERVENTION, state: next, version: current.version };
      };
      const dispatch = stubDispatchApi({
        listInterventions: vi.fn(async () => ({ items: [current] })),
        requestRework: vi.fn(async () => answer("in_progress")),
        reportCompletion: vi.fn(async () => answer("completion_reported")),
      });
      const mock = createContainer(testConfig).issues;
      let slow = false;
      const later = async <T,>(value: Promise<T>) => {
        if (slow) await new Promise((resolve) => setTimeout(resolve, 300));
        return value;
      };
      const issues: IssueApi = {
        ...mock,
        getIssue: (...args) => later(mock.getIssue(...args)),
        getHistory: (...args) => later(mock.getHistory(...args)),
      };
      renderApp(`/issues/${UNIT_2B}`, { services: { dispatch, issues } });
      return { user: userEvent.setup(), slowDown: () => (slow = true) };
    }

    const announced = (card: HTMLElement, message: string) =>
      waitFor(() => expect(within(card).getByRole("status")).toHaveTextContent(message), { timeout: 3000 });

    it("still says that the work was sent back", async () => {
      const { user, slowDown } = setUp("completion_reported");
      const card = await workCard();
      await user.type(within(card).getByLabelText("What still needs doing"), "The tap still drips.");
      slowDown();
      await user.click(within(card).getByRole("button", { name: "Send back" }));
      await waitFor(() => expect(card).toHaveTextContent("The work is in progress."));
      await announced(card, "Sent back for rework.");
    });

    it("still says that completion was reported, and does not open the form again after a rework", async () => {
      const { user, slowDown } = setUp("in_progress");
      const card = await workCard();
      await user.click(within(card).getByRole("button", { name: "Report completion for the contractor" }));
      await user.type(within(card).getByLabelText("What was done"), "Replaced the valve and tested for leaks.");
      await user.type(within(card).getByLabelText("Why you report it"), "The contractor reported it by phone.");
      slowDown();
      await user.click(within(card).getByRole("button", { name: "Report completion" }));
      await announced(card, "Completion reported.");

      await user.type(within(card).getByLabelText("What still needs doing"), "The tap still drips.");
      await user.click(within(card).getByRole("button", { name: "Send back" }));
      await announced(card, "Sent back for rework.");
      expect(within(card).getByRole("button", { name: "Report completion for the contractor" })).toBeInTheDocument();
      expect(within(card).queryByLabelText("Why you report it")).not.toBeInTheDocument();
    });
  });

  it("is not shown before the visit is booked", async () => {
    signInAs("administrator-a");
    renderApp(`/issues/${LIFT}`);
    await screen.findByRole("heading", { name: "Booking" });
    expect(screen.queryByRole("heading", { name: "Work" })).not.toBeInTheDocument();
  });
});

describe("the work, for the contractor", () => {
  it("starts the work, then reports it done", async () => {
    signInAs("contractor");
    const user = userEvent.setup();
    renderApp(`/requests/${UNIT_2B_INTERVENTION}`);
    const card = await workCard();

    await user.click(within(card).getByRole("button", { name: "Start work" }));
    await waitFor(() => expect(within(card).getByRole("status")).toHaveTextContent("Marked as started."), {
      timeout: 3000,
    });
    await waitFor(() => expect(card).toHaveTextContent("The work is in progress."));
    expect(within(card).queryByRole("button", { name: "Start work" })).not.toBeInTheDocument();
    // The contractor gives no reason: that is only for an administrator reporting for them.
    expect(within(card).queryByLabelText("Why you report it")).not.toBeInTheDocument();

    await user.type(within(card).getByLabelText("What was done"), "Replaced the valve and tested for leaks.");
    await user.click(within(card).getByRole("button", { name: "Report completion" }));
    await waitFor(() => expect(within(card).getByRole("status")).toHaveTextContent("Completion reported."), {
      timeout: 3000,
    });
    await waitFor(() => expect(card).toHaveTextContent("You reported the work as done. The administrator checks it."));
    expect(card).toHaveTextContent("Reported by the contractor");
    expect(within(card).queryByRole("button", { name: "Report completion" })).not.toBeInTheDocument();
  });

  it("keeps what the contractor typed when they then start the work", async () => {
    signInAs("contractor");
    const user = userEvent.setup();
    renderApp(`/requests/${UNIT_2B_INTERVENTION}`);
    const card = await workCard();

    await user.type(within(card).getByLabelText("What was done"), "Replaced the valve and tested for leaks.");
    await user.click(within(card).getByRole("button", { name: "Start work" }));
    await waitFor(() => expect(card).toHaveTextContent("The work is in progress."), { timeout: 3000 });
    expect(within(card).getByLabelText("What was done")).toHaveValue("Replaced the valve and tested for leaks.");

    // Sent on the new version, so the report is accepted rather than refused as a conflict.
    await user.click(within(card).getByRole("button", { name: "Report completion" }));
    await waitFor(() => expect(within(card).getByRole("status")).toHaveTextContent("Completion reported."), {
      timeout: 3000,
    });
  });

  it("shows why a report was sent back, and no administrator's reason", async () => {
    signInAs("contractor");
    const dispatch = stubDispatchApi({
      getAssignment: vi.fn(async () =>
        assignment({
          interventionId: UNIT_2B_INTERVENTION,
          state: "in_progress",
          awaitingResponseTo: null,
          agreedProposalVersion: 1,
          completions: [
            completion({
              reporterRole: "administrator",
              reworkReason: "The tap still drips.",
              reworkRequestedAt: "2026-12-03T12:00:00Z",
            }),
          ],
        }),
      ),
    });
    const { container } = renderApp(`/requests/${UNIT_2B_INTERVENTION}`, { services: { dispatch } });
    const card = await workCard();
    expect(card).toHaveTextContent("Report 1");
    expect(within(card).getByText("The tap still drips.")).toBeInTheDocument();
    expect(within(card).queryByText("Why it was reported for the contractor")).not.toBeInTheDocument();
    expect(within(card).getByLabelText("What was done")).toBeInTheDocument();
    const results = await axe(container, {
      rules: { "color-contrast": { enabled: false }, "landmark-unique": { enabled: false } },
    });
    expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  });
});
