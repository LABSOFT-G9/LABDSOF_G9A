import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { axe } from "vitest-axe";
import { costAmountViolation } from "@/contracts/dispatch";
import { toAmount } from "@/features/interventions/form-helpers";
import { ApiError } from "@/shared/lib/errors";
import { assignment, booking, costRecord, intervention } from "@/test/dispatch-fixtures";
import { stubDispatchApi } from "@/test/fakes";
import { renderApp } from "@/test/render-app";

/** US-11: the optional cost, proposed by the contractor and confirmed or corrected by an administrator. */

const UNIT_2B = "0199f2a1-0000-7000-8000-000000002003"; // Building A, booked
const UNIT_2B_INTERVENTION = "0199f2a2-0000-7000-8000-000000000001";

const signInAs = (persona: string) => localStorage.setItem("bmc-mock-persona", persona);
const workCard = async () =>
  (await screen.findByRole("heading", { name: "Work" })).closest("[data-slot=card]") as HTMLElement;
const booked = booking({ state: "confirmed", source: "calendar", pendingAction: null });

describe("the amount typed", () => {
  it.each([
    ["85", "85.00"],
    ["85,5", "85.50"],
    [" 85.50 ", "85.50"],
    ["0", "0.00"],
  ])("sends %j as %j", (typed, sent) => {
    expect(toAmount(typed)).toBe(sent);
    expect(costAmountViolation(sent)).toBeNull();
  });

  it.each([
    ["", "required"],
    ["1,000", "invalid_format"],
    ["12.345", "invalid_format"],
    ["abc", "invalid_format"],
    ["-5", "negative"],
    ["1000000", "out_of_range"],
  ])("refuses %j as %s", (typed, reason) => {
    expect(costAmountViolation(toAmount(typed))).toBe(reason);
  });
});

describe("the cost of the work", () => {
  it("is not provided until an administrator records it, then is corrected with both values kept", async () => {
    signInAs("administrator-a");
    const user = userEvent.setup();
    renderApp(`/issues/${UNIT_2B}`);
    const card = await workCard();
    expect(card).toHaveTextContent("Not provided");

    await user.click(within(card).getByRole("button", { name: "Record the cost" }));
    await user.type(within(card).getByLabelText("Amount in EUR"), "0");
    await user.type(within(card).getByLabelText("Where the amount comes from"), "Guarantee");
    await user.type(within(card).getByLabelText("Why you confirm or correct it"), "Covered.");
    expect((await axe(card)).violations).toEqual([]);
    await user.click(within(card).getByRole("button", { name: "Save cost" }));
    await waitFor(() => expect(within(card).getByRole("status")).toHaveTextContent("Cost saved."), { timeout: 3000 });
    expect(card).not.toHaveTextContent("Not provided");
    expect(card).toHaveTextContent("0.00 EUR");

    await user.click(within(card).getByRole("button", { name: "Correct the cost" }));
    const amount = within(card).getByLabelText("Amount in EUR");
    await user.clear(amount);
    await user.type(amount, "45,5");
    await user.type(within(card).getByLabelText("Why you confirm or correct it"), "Parts were not covered.");
    await user.click(within(card).getByRole("button", { name: "Save cost" }));
    await waitFor(() => expect(card).toHaveTextContent("Confirmed after a correction"), { timeout: 3000 });
    const values = within(card).getAllByRole("listitem");
    expect(values[0]).toHaveTextContent("45.50 EUR · Corrected by an administrator");
    expect(values[1]).toHaveTextContent("0.00 EUR · Confirmed by an administrator");
  });

  it("is proposed by the contractor, without a reason, and reads as not confirmed", async () => {
    signInAs("contractor");
    const user = userEvent.setup();
    renderApp(`/requests/${UNIT_2B_INTERVENTION}`);
    const card = await workCard();
    await user.click(within(card).getByRole("button", { name: "Propose a cost" }));
    expect(within(card).queryByLabelText("Why you confirm or correct it")).not.toBeInTheDocument();
    await user.type(within(card).getByLabelText("Amount in EUR"), "120");
    await user.type(within(card).getByLabelText("Where the amount comes from"), "Invoice 12");
    await user.click(within(card).getByRole("button", { name: "Save cost" }));
    await waitFor(() => expect(within(card).getByRole("status")).toHaveTextContent("Cost proposed."), {
      timeout: 3000,
    });
    expect(card).toHaveTextContent("120.00 EUR");
    expect(card).toHaveTextContent("Proposed, not confirmed");
  });

  it("is no longer the contractor's to change once confirmed", async () => {
    signInAs("contractor");
    const dispatch = stubDispatchApi({
      getAssignment: vi.fn(async () =>
        assignment({
          state: "closed",
          awaitingResponseTo: null,
          costs: [costRecord(), costRecord({ number: 2, action: "confirmed" })],
        }),
      ),
    });
    renderApp(`/requests/${UNIT_2B_INTERVENTION}`, { services: { dispatch } });
    const card = await workCard();
    expect(card).toHaveTextContent("An administrator confirmed this cost.");
    expect(within(card).queryByRole("button", { name: /cost/i })).not.toBeInTheDocument();
  });

  it("explains what is missing, and keeps what was typed after a conflict", async () => {
    signInAs("administrator-a");
    const user = userEvent.setup();
    const at = (version: number) => ({
      items: [intervention({ state: "closed", version, booking: booked, costs: [costRecord()] })],
    });
    const recordCost = vi
      .fn()
      .mockRejectedValueOnce(
        new ApiError(409, "VERSION_CONFLICT", "Changed.", "corr-1", { currentVersion: 8, currentState: "closed" }),
      )
      .mockResolvedValue({ interventionId: UNIT_2B_INTERVENTION, version: 9, number: 2, action: "confirmed" });
    const dispatch = stubDispatchApi({
      listInterventions: vi.fn().mockResolvedValueOnce(at(7)).mockResolvedValue(at(8)),
      recordCost,
    });
    renderApp(`/issues/${UNIT_2B}`, { services: { dispatch } });
    const card = await workCard();
    await user.click(within(card).getByRole("button", { name: "Confirm or correct the cost" }));
    expect(within(card).getByLabelText("Amount in EUR")).toHaveValue("123.45");
    await user.click(within(card).getByRole("button", { name: "Save cost" }));
    const reason = within(card).getByLabelText("Why you confirm or correct it");
    expect(reason).toHaveFocus();
    expect(reason).toHaveAccessibleDescription(expect.stringContaining("Give a reason."));
    expect(recordCost).not.toHaveBeenCalled();

    await user.type(reason, "Matches the invoice.");
    await user.click(within(card).getByRole("button", { name: "Save cost" }));
    await user.click(await within(card).findByRole("button", { name: "Reload" }));
    await waitFor(() => expect(within(card).queryByRole("alert")).not.toBeInTheDocument());
    expect(reason).toHaveValue("Matches the invoice.");
    await user.click(within(card).getByRole("button", { name: "Save cost" }));
    await waitFor(() =>
      expect(recordCost).toHaveBeenLastCalledWith(
        UNIT_2B_INTERVENTION,
        8,
        { amount: "123.45", currency: "EUR", source: "Invoice 12", reason: "Matches the invoice." },
        expect.any(String),
      ),
    );
  });
});
