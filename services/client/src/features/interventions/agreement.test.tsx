import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { Intervention, Proposal } from "@/contracts/dispatch";
import { ApiError } from "@/shared/lib/errors";
import { eligibleContractors, intervention, PROPOSAL } from "@/test/dispatch-fixtures";
import { stubDispatchApi } from "@/test/fakes";
import { renderApp } from "@/test/render-app";

/** US-07-02, the administrator's side: approval, the contractor's answer and new terms, on the issue page. */

const ENTRANCE_HALL = "0199f2a1-0000-7000-8000-000000002001"; // Building A, in triage
const LIFT = "0199f2a1-0000-7000-8000-000000002006"; // Building A, in coordination

const signInAs = (persona: string) => localStorage.setItem("bmc-mock-persona", persona);
const panel = async () =>
  (await screen.findByRole("heading", { name: "Intervention request" })).closest("[data-slot=card]") as HTMLElement;
const row = (card: HTMLElement, label: string) =>
  within(card).getByText(label, { selector: "dt" }).nextElementSibling as HTMLElement;

const v1: Proposal = { ...PROPOSAL, authorRole: "administrator", proposedCost: null, approvedAt: null, response: null };

function request(overrides: Partial<Intervention> = {}): Intervention {
  return intervention({
    issueId: LIFT,
    state: "awaiting_approval",
    version: 1,
    booking: null,
    proposal: v1,
    proposals: [v1],
    approvedProposalVersion: null,
    agreedProposalVersion: null,
    ...overrides,
  });
}

function stubbed(items: Intervention[], overrides: Parameters<typeof stubDispatchApi>[0] = {}) {
  const listInterventions = vi.fn(async () => ({ items }));
  return stubDispatchApi({
    listInterventions,
    listEligibleContractors: vi.fn(async () => eligibleContractors()),
    ...overrides,
  });
}

/** In the mock, as Administrator A: triage the entrance hall as plumbing and save a draft for `contractor`. */
async function draftOnMock(contractor: RegExp) {
  const user = userEvent.setup();
  renderApp(`/issues/${ENTRANCE_HALL}`);
  await screen.findByRole("heading", { level: 1, name: "Entrance hall" });
  await user.selectOptions(screen.getByRole("combobox", { name: "Category" }), "Plumbing");
  await user.selectOptions(screen.getByRole("combobox", { name: "Urgency" }), "High");
  await user.type(screen.getByRole("textbox", { name: "Reason" }), "Water under the sink.");
  await user.click(screen.getByRole("button", { name: "Save decision" }));
  const card = await panel();
  const form = await within(card).findByRole("form", { name: "Intervention request" });
  await user.click(within(form).getByRole("radio", { name: contractor }));
  await user.type(within(form).getByRole("textbox", { name: "Work description" }), "Replace the leaking valve.");
  fireEvent.change(within(form).getByLabelText("Start"), { target: { value: "2099-01-15T09:30" } });
  fireEvent.change(within(form).getByLabelText("End"), { target: { value: "2099-01-15T11:00" } });
  await user.type(within(form).getByRole("textbox", { name: "Terms" }), "Fixed price.");
  await user.click(within(form).getByRole("button", { name: "Save draft request" }));
  await within(card).findByText("Draft request");
  return { user, card };
}

describe("agreeing the terms (administrator)", () => {
  it("shows approval, response and booking apart, and approving sends the request", async () => {
    signInAs("administrator-a");
    const { user, card } = await draftOnMock(/Synthetic Plumbing Co\./);

    expect(row(card, "Approval")).toHaveTextContent("Not approved yet");
    expect(row(card, "Contractor's response")).toHaveTextContent("Not sent to the contractor yet");
    expect(row(card, "Booking")).toHaveTextContent("Not requested yet");
    expect(within(card).getByText(/Sends version 1 to the contractor/)).toBeInTheDocument();

    await user.click(within(card).getByRole("button", { name: "Approve and send" }));

    expect(await within(card).findByText("Request sent to the contractor.")).toBeInTheDocument();
    expect(within(card).getByRole("heading", { name: "Request sent" })).toBeInTheDocument();
    expect(row(card, "Approval")).toHaveTextContent("Version 1 approved");
    // The request visibly awaits an answer, which is not a booking.
    expect(row(card, "Contractor's response")).toHaveTextContent("Awaiting the contractor's response, sent");
    expect(row(card, "Booking")).toHaveTextContent("Not requested yet");
    // Sent once, the contractor can no longer be changed, and there is nothing to approve.
    expect(within(card).queryByRole("button", { name: "Change contractor" })).not.toBeInTheDocument();
    expect(within(card).queryByRole("button", { name: "Approve and send" })).not.toBeInTheDocument();
    expect(within(card).getByRole("button", { name: "Change terms" })).toBeInTheDocument();
  });

  it("explains that a contractor without an account cannot be sent a request", async () => {
    signInAs("administrator-a");
    const { user, card } = await draftOnMock(/Synthetic Aqua Plumbers/);
    await user.click(within(card).getByRole("button", { name: "Approve and send" }));
    const alert = (await within(card).findByText("This contractor has no BMC account")).closest("[role=alert]");
    expect(alert).toHaveTextContent("Change the contractor, or coordinate by hand.");
    expect(within(card).getByRole("button", { name: "Change contractor" })).toBeInTheDocument();
  });

  it("shows a counterproposal beside the version it answers, and approves it", async () => {
    signInAs("administrator-a");
    const answered: Proposal = {
      ...v1,
      approvedAt: "2026-11-27T11:00:00Z",
      response: {
        decision: "counterpropose",
        reasonCode: null,
        note: null,
        counterProposalVersion: 2,
        respondedAt: "2026-11-27T12:00:00Z",
      },
    };
    const counter: Proposal = {
      ...v1,
      proposalVersion: 2,
      authorRole: "contractor",
      window: { start: "2026-12-05T09:00:00Z", end: "2026-12-05T11:00:00Z" },
      terms: "Two days later; parts on order.",
      proposedCost: { amount: "120.00", currency: "EUR" },
      createdAt: "2026-11-27T12:00:00Z",
    };
    const approveProposal = vi.fn(async () => ({
      interventionId: "x",
      state: "scheduling_pending" as const,
      version: 4,
      approvedProposalVersion: 2,
    }));
    const dispatch = stubbed([request({ version: 3, proposal: counter, proposals: [answered, counter] })], {
      approveProposal,
    });
    const user = userEvent.setup();
    renderApp(`/issues/${LIFT}`, { services: { dispatch } });
    const card = await panel();

    expect(
      await within(card).findByRole("heading", { name: "The contractor proposed other terms" }),
    ).toBeInTheDocument();
    expect(within(card).getByText("Version 2 · by the contractor")).toBeInTheDocument();
    expect(within(card).getByText("120.00 EUR")).toBeInTheDocument();
    expect(within(card).getByText("Instead of version 1")).toBeInTheDocument();
    expect(row(card, "Contractor's response")).toHaveTextContent("Proposed other terms (version 2)");
    expect(within(card).getByText(/approving them agrees the terms/)).toBeInTheDocument();

    await user.click(within(card).getByRole("button", { name: "Approve counterproposal" }));
    await waitFor(() => expect(approveProposal).toHaveBeenCalledWith(expect.any(String), 3, 2, expect.any(String)));
    expect(await within(card).findByText("Terms agreed. The booking is requested next.")).toBeInTheDocument();
  });

  it("changes the terms of a sent request against the version on screen", async () => {
    signInAs("administrator-a");
    const sent = { ...v1, approvedAt: "2026-11-27T11:00:00Z" };
    const changeTerms = vi.fn(async () => ({
      interventionId: "x",
      state: "awaiting_approval" as const,
      version: 3,
      proposalVersion: 2,
    }));
    const dispatch = stubbed(
      [request({ state: "sent", version: 2, proposal: sent, proposals: [sent], approvedProposalVersion: 1 })],
      { changeTerms },
    );
    const user = userEvent.setup();
    renderApp(`/issues/${LIFT}`, { services: { dispatch } });
    const card = await panel();
    await user.click(await within(card).findByRole("button", { name: "Change terms" }));
    const form = within(card).getByRole("form", { name: "Change terms" });
    expect(within(form).getByRole("textbox", { name: "Work description" })).toHaveValue(PROPOSAL.scopeExtract);
    const terms = within(form).getByRole("textbox", { name: "Terms" });
    await user.clear(terms);
    await user.type(terms, "New price.");
    fireEvent.change(within(form).getByLabelText("Start"), { target: { value: "2099-02-01T09:00" } });
    fireEvent.change(within(form).getByLabelText("End"), { target: { value: "2099-02-01T10:00" } });
    await user.click(within(form).getByRole("button", { name: "Save new terms" }));

    await waitFor(() =>
      expect(changeTerms).toHaveBeenCalledWith(
        expect.any(String),
        2,
        {
          scopeExtract: PROPOSAL.scopeExtract,
          window: {
            start: new Date("2099-02-01T09:00").toISOString(),
            end: new Date("2099-02-01T10:00").toISOString(),
          },
          terms: "New price.",
        },
        expect.any(String),
      ),
    );
    expect(await within(card).findByText(/New terms saved/)).toBeInTheDocument();
    expect(within(card).getByRole("button", { name: "Change terms" })).toHaveFocus();
  });

  it("refuses to approve a request that changed, and offers to reload", async () => {
    signInAs("administrator-a");
    const approveProposal = vi.fn(async () => {
      throw new ApiError(409, "VERSION_CONFLICT", "Changed.", "c-7", { currentVersion: 2 });
    });
    const dispatch = stubbed([request()], { approveProposal });
    const user = userEvent.setup();
    renderApp(`/issues/${LIFT}`, { services: { dispatch } });
    const card = await panel();
    await user.click(await within(card).findByRole("button", { name: "Approve and send" }));
    const alert = (await within(card).findByText("The request changed")).closest("[role=alert]") as HTMLElement;
    expect(alert).toHaveTextContent("Reference: c-7");
    await user.click(within(alert).getByRole("button", { name: "Reload" }));
    await waitFor(() => expect(within(card).queryByText("The request changed")).not.toBeInTheDocument());
  });

  it("after a decline, shows the contractor's reason and offers a new draft", async () => {
    signInAs("administrator-a");
    const declined: Proposal = {
      ...v1,
      approvedAt: "2026-11-27T11:00:00Z",
      response: {
        decision: "decline",
        reasonCode: "unavailable",
        note: "Booked all week.",
        counterProposalVersion: null,
        respondedAt: "2026-11-27T12:00:00Z",
      },
    };
    const dispatch = stubbed([request({ state: "declined", proposal: declined, proposals: [declined] })]);
    renderApp(`/issues/${LIFT}`, { services: { dispatch } });
    const card = await panel();
    const notice = (await within(card).findByText("The contractor declined the last request")).closest(
      "[role=status]",
    ) as HTMLElement;
    expect(notice).toHaveTextContent("Reason: Not available");
    expect(notice).toHaveTextContent("Booked all week.");
    expect(await within(card).findByRole("form", { name: "Intervention request" })).toBeInTheDocument();
  });
});
