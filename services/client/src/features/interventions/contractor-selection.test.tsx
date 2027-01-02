import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { axe } from "vitest-axe";
import type { EligibleContractors, Intervention } from "@/contracts/dispatch";
import { ApiError } from "@/shared/lib/errors";
import { eligibleContractors, intervention, PROPOSAL } from "@/test/dispatch-fixtures";
import { stubDispatchApi } from "@/test/fakes";
import { renderApp } from "@/test/render-app";

/** US-06-02: the eligible contractors and the draft request, on the issue page, over mock adapters. */

const ENTRANCE_HALL = "0199f2a1-0000-7000-8000-000000002001"; // Building A, in triage, AI suggestion
const LIFT = "0199f2a1-0000-7000-8000-000000002006"; // Building A, in coordination
const UNIT_2B = "0199f2a1-0000-7000-8000-000000002003"; // Building A, scheduled
const AQUA_PLUMBERS = "0199f2a0-0000-7000-8000-00000000e006";
const PLUMBING_CO = "0199f2a0-0000-7000-8000-000000000401";
const CANAL_PLUMBING = "0199f2a0-0000-7000-8000-00000000e007";
const RIVERSIDE_PLUMBING = "0199f2a0-0000-7000-8000-00000000e008";

const signInAs = (persona: string) => localStorage.setItem("bmc-mock-persona", persona);
const panel = async () =>
  (await screen.findByRole("heading", { name: "Intervention request" })).closest("[data-slot=card]") as HTMLElement;

/** The Lift lobby issue (dispatchable) with Dispatch stubbed: no intervention yet, these contractors. */
function stubbed(
  overrides: Parameters<typeof stubDispatchApi>[0] = {},
  contractors: EligibleContractors = eligibleContractors(),
) {
  const listInterventions = vi.fn(async () => ({ items: [] as Intervention[] }));
  const listEligibleContractors = vi.fn(async () => contractors);
  const dispatch = stubDispatchApi({ listInterventions, listEligibleContractors, ...overrides });
  return { dispatch, listInterventions, listEligibleContractors };
}

async function fillDraft(form: HTMLElement, contractor = "Synthetic Aqua Plumbers") {
  const user = userEvent.setup();
  await user.click(within(form).getByRole("radio", { name: new RegExp(contractor) }));
  await user.type(within(form).getByRole("textbox", { name: "Work description" }), "Replace the leaking valve.");
  fireEvent.change(within(form).getByLabelText("Start"), { target: { value: "2099-01-15T09:30" } });
  fireEvent.change(within(form).getByLabelText("End"), { target: { value: "2099-01-15T11:00" } });
  await user.type(within(form).getByRole("textbox", { name: "Terms" }), "Fixed price.");
  return user;
}

describe("contractor selection (administrator)", () => {
  it("triages, lists the eligible contractors with the criteria, saves a draft and changes its contractor", async () => {
    signInAs("administrator-a");
    const user = userEvent.setup();
    renderApp(`/issues/${ENTRANCE_HALL}`);
    await screen.findByRole("heading", { level: 1, name: "Entrance hall" });
    // Before triage, Dispatch has nothing to offer.
    expect(screen.queryByRole("heading", { name: "Intervention request" })).not.toBeInTheDocument();

    await user.selectOptions(screen.getByRole("combobox", { name: "Category" }), "Plumbing");
    await user.selectOptions(screen.getByRole("combobox", { name: "Urgency" }), "High");
    await user.type(screen.getByRole("textbox", { name: "Reason" }), "Water under the sink.");
    await user.click(screen.getByRole("button", { name: "Save decision" }));

    const card = await panel();
    expect(
      await within(card).findByText("active in the catalogue · specialises in plumbing · covers this building"),
    ).toBeInTheDocument();
    expect(within(card).getByText("By score, then by name, then by ID")).toBeInTheDocument();
    expect(within(card).getByText(/Up to 100 points: price 50, distance 30, availability 20\./)).toBeInTheDocument();
    expect(within(card).getByText(/you may choose any contractor listed/)).toBeInTheDocument();
    expect(within(card).getByText(/invented examples, not real offers/)).toBeInTheDocument();
    // Only the eligible ones, in the documented order; unknown and stale data is labelled, never invented.
    expect(
      within(card)
        .getAllByRole("radio")
        .map((radio) => radio.getAttribute("value")),
    ).toEqual([PLUMBING_CO, AQUA_PLUMBERS, CANAL_PLUMBING, RIVERSIDE_PLUMBING]);
    const aqua = within(card).getByRole("radio", { name: /Synthetic Aqua Plumbers/ });
    expect(aqua).toHaveAccessibleDescription(/specialises in plumbing, covers this building/);
    expect(aqua).toHaveAccessibleDescription(/40\.00 EUR per visit \(updated 15 Dec 2026/);
    expect(aqua).toHaveAccessibleDescription(/58\.7 points: price 36\.7 \+ distance 12\.0 \+ availability 10\.0/);
    const canal = within(card).getByRole("radio", { name: /Synthetic Canal Plumbing.*Not ranked/ });
    expect(canal).toHaveAccessibleDescription(/Not known price\. The catalogue does not hold these/);
    const riverside = within(card).getByRole("radio", { name: /Synthetic Riverside Plumbing.*Not ranked/ });
    expect(riverside).toHaveAccessibleDescription(/Out of date availability\. Older than 7 days/);
    expect(riverside).toBeEnabled();
    expect(within(card).getAllByText("Synthetic")).toHaveLength(4);
    expect(within(card).queryByText("Synthetic Aqua Repairs")).not.toBeInTheDocument();

    const form = within(card).getByRole("form", { name: "Intervention request" });
    await fillDraft(form);
    await user.click(within(form).getByRole("button", { name: "Save draft request" }));

    expect(await within(card).findByRole("status")).toHaveTextContent(
      "Draft saved. Nothing was sent to the contractor.",
    );
    expect(within(card).getByText("Awaiting approval")).toBeInTheDocument();
    expect(within(card).getByText("Replace the leaking valve.")).toBeInTheDocument();
    expect(within(card).getByText("Fixed price.")).toBeInTheDocument();
    const contractor = () => within(card).getByText("Contractor", { selector: "dt" }).nextElementSibling as HTMLElement;
    expect(contractor()).toHaveTextContent("Synthetic Aqua Plumbers");

    await user.click(within(card).getByRole("button", { name: "Change contractor" }));
    const change = await within(card).findByRole("form", { name: "Change contractor" });
    expect(within(change).getByRole("radio", { name: /Synthetic Aqua Plumbers/ })).toBeChecked();
    expect(within(change).getByRole("button", { name: "Save contractor" })).toBeDisabled();
    await user.click(within(change).getByRole("radio", { name: /Synthetic Plumbing Co\./ }));
    await user.click(within(change).getByRole("button", { name: "Save contractor" }));

    await waitFor(() => expect(contractor()).toHaveTextContent("Synthetic Plumbing Co."));
    expect(within(card).getByRole("status")).toHaveTextContent("Contractor changed. Nothing was sent.");
    expect(within(card).getByRole("button", { name: "Change contractor" })).toHaveFocus();
  });

  it("explains an empty list by the category, and offers nothing to send", async () => {
    signInAs("administrator-a");
    const { criteria } = eligibleContractors();
    const { dispatch } = stubbed({}, eligibleContractors({ criteria: { ...criteria, category: "lift" }, items: [] }));
    renderApp(`/issues/${LIFT}`, { services: { dispatch } });
    const card = await panel();
    const status = await within(card).findByText("No eligible contractor");
    expect(status.closest("[role=status]")).toHaveTextContent(
      "No active contractor in the catalogue specialises in lift and covers this building. Coordinate this issue by hand: no request was created or sent.",
    );
    expect(within(card).queryByRole("button", { name: "Save draft request" })).not.toBeInTheDocument();
  });

  it("says why the score is not used, and marks nobody as unranked, when too few can be compared", async () => {
    signInAs("administrator-a");
    const { dispatch } = stubbed();
    renderApp(`/issues/${LIFT}`, { services: { dispatch } });
    const card = await panel();
    expect(await within(card).findByText(/Not used: fewer than two contractors/)).toBeInTheDocument();
    expect(within(card).getByText("By name, then by ID")).toBeInTheDocument();
    expect(within(card).queryByText("Not ranked")).not.toBeInTheDocument();
    expect(within(card).getByRole("radio", { name: /Synthetic Aqua Plumbers/ })).toHaveAccessibleDescription(
      /price, distance, availability\. The catalogue does not hold these/,
    );
  });

  it("says that nobody can be matched while the category is undecided", async () => {
    signInAs("administrator-a");
    const { criteria } = eligibleContractors();
    const { dispatch } = stubbed({}, eligibleContractors({ criteria: { ...criteria, category: null }, items: [] }));
    renderApp(`/issues/${LIFT}`, { services: { dispatch } });
    const card = await panel();
    expect(await within(card).findByText(/no decided category yet/)).toBeInTheDocument();
  });

  it("says when Dispatch has not received the issue yet, and asks again on retry", async () => {
    signInAs("administrator-a");
    const listEligibleContractors = vi
      .fn()
      .mockRejectedValueOnce(new ApiError(404, "NOT_FOUND", "Not found."))
      .mockResolvedValue(eligibleContractors());
    const { dispatch } = stubbed({ listEligibleContractors });
    const user = userEvent.setup();
    renderApp(`/issues/${LIFT}`, { services: { dispatch } });
    const card = await panel();
    expect(await within(card).findByText("Not available yet")).toBeInTheDocument();
    await user.click(within(card).getByRole("button", { name: "Try again" }));
    expect(await within(card).findByRole("radio", { name: /Synthetic Aqua Plumbers/ })).toBeInTheDocument();
  });

  it("explains every invalid field before sending, and moves focus to the first one", async () => {
    signInAs("administrator-a");
    const createIntervention = vi.fn();
    const { dispatch } = stubbed({ createIntervention });
    const user = userEvent.setup();
    renderApp(`/issues/${LIFT}`, { services: { dispatch } });
    const card = await panel();
    const form = await within(card).findByRole("form", { name: "Intervention request" });
    await user.type(within(form).getByRole("textbox", { name: "Work description" }), "Too short");
    await user.click(within(form).getByRole("button", { name: "Save draft request" }));

    expect(within(form).getByRole("alert")).toHaveTextContent("The draft was not saved. Check the fields below.");
    expect(within(form).getByRole("group", { name: "Contractor" })).toHaveFocus();
    expect(within(form).getByRole("group", { name: "Contractor" })).toHaveAccessibleDescription("Choose a contractor.");
    expect(within(form).getByRole("textbox", { name: "Work description" })).toHaveAccessibleDescription(
      expect.stringContaining("Use at least 10 characters."),
    );
    expect(within(form).getByLabelText("Start")).toHaveAccessibleDescription("Give the start.");
    expect(within(form).getByRole("textbox", { name: "Terms" })).toHaveAccessibleDescription(
      expect.stringContaining("Give the terms."),
    );
    expect(createIntervention).not.toHaveBeenCalled();
  });

  it("sends the draft once, with one key, and the window in UTC", async () => {
    signInAs("administrator-a");
    const createIntervention = vi.fn(async () => ({
      interventionId: "v1",
      state: "awaiting_approval" as const,
      version: 1,
      proposalVersion: 1,
      contractorId: AQUA_PLUMBERS,
    }));
    const { dispatch } = stubbed({ createIntervention });
    renderApp(`/issues/${LIFT}`, { services: { dispatch } });
    const card = await panel();
    const form = await within(card).findByRole("form", { name: "Intervention request" });
    const user = await fillDraft(form);
    await user.click(within(form).getByRole("button", { name: "Save draft request" }));

    await waitFor(() => expect(createIntervention).toHaveBeenCalledTimes(1));
    expect(createIntervention).toHaveBeenCalledWith(
      {
        issueId: LIFT,
        contractorId: AQUA_PLUMBERS,
        scopeExtract: "Replace the leaking valve.",
        window: { start: new Date("2099-01-15T09:30").toISOString(), end: new Date("2099-01-15T11:00").toISOString() },
        terms: "Fixed price.",
      },
      expect.any(String),
    );
  });

  it("reloads the list when the chosen contractor is no longer eligible, and asks to choose again", async () => {
    signInAs("administrator-a");
    const createIntervention = vi.fn(async () => {
      throw new ApiError(400, "VALIDATION_FAILED", "Invalid.", "c-1", {
        errors: [{ field: "contractorId", reason: "not_eligible" }],
      });
    });
    const { dispatch, listEligibleContractors } = stubbed({ createIntervention });
    renderApp(`/issues/${LIFT}`, { services: { dispatch } });
    const card = await panel();
    const form = await within(card).findByRole("form", { name: "Intervention request" });
    const user = await fillDraft(form);
    await user.click(within(form).getByRole("button", { name: "Save draft request" }));

    const group = await within(form).findByRole("group", { name: "Contractor" });
    await waitFor(() =>
      expect(group).toHaveAccessibleDescription(
        "This contractor is no longer eligible. The list was reloaded: choose again.",
      ),
    );
    await waitFor(() => expect(listEligibleContractors).toHaveBeenCalledTimes(2));
    expect(within(form).getByRole("radio", { name: /Synthetic Aqua Plumbers/ })).not.toBeChecked();
    // What the administrator wrote stays.
    expect(within(form).getByRole("textbox", { name: "Work description" })).toHaveValue("Replace the leaking valve.");
  });

  it("says another administrator already prepared an intervention, and shows it on reload", async () => {
    signInAs("administrator-a");
    const other = intervention({
      issueId: LIFT,
      state: "awaiting_approval",
      version: 1,
      booking: null,
      proposal: PROPOSAL,
    });
    const listInterventions = vi
      .fn()
      .mockResolvedValueOnce({ items: [] })
      .mockResolvedValue({ items: [other] });
    const createIntervention = vi.fn(async () => {
      throw new ApiError(409, "INVALID_TRANSITION", "Not allowed.", "c-2", {
        currentState: "in_coordination",
        activeInterventionId: other.interventionId,
      });
    });
    const { dispatch } = stubbed({ listInterventions, createIntervention });
    renderApp(`/issues/${LIFT}`, { services: { dispatch } });
    const card = await panel();
    const form = await within(card).findByRole("form", { name: "Intervention request" });
    const user = await fillDraft(form);
    await user.click(within(form).getByRole("button", { name: "Save draft request" }));

    const alert = await within(form).findByText("This issue already has an intervention");
    expect(alert.closest("[role=alert]")).toHaveTextContent("Reference: c-2");
    await user.click(within(form).getByRole("button", { name: "Reload" }));
    expect(await within(card).findByText("Draft request")).toBeInTheDocument();
    expect(within(card).getByText(PROPOSAL.scopeExtract)).toBeInTheDocument();
  });

  it("refuses to overwrite a draft that changed, and saves against the reloaded version", async () => {
    signInAs("administrator-a");
    const draft = intervention({
      issueId: LIFT,
      state: "awaiting_approval",
      version: 1,
      booking: null,
      proposal: PROPOSAL,
      contractor: { contractorId: AQUA_PLUMBERS, displayName: "Synthetic Aqua Plumbers", synthetic: true },
    });
    const listInterventions = vi
      .fn()
      .mockResolvedValueOnce({ items: [draft] })
      .mockResolvedValue({ items: [{ ...draft, version: 2 }] });
    const replaceContractor = vi
      .fn()
      .mockRejectedValueOnce(
        new ApiError(409, "VERSION_CONFLICT", "Changed.", "c-3", {
          currentVersion: 2,
          currentState: "awaiting_approval",
        }),
      )
      .mockResolvedValue({
        interventionId: draft.interventionId,
        state: "awaiting_approval",
        version: 3,
        contractorId: PLUMBING_CO,
      });
    const { dispatch } = stubbed({ listInterventions, replaceContractor });
    const user = userEvent.setup();
    renderApp(`/issues/${LIFT}`, { services: { dispatch } });
    const card = await panel();
    await user.click(await within(card).findByRole("button", { name: "Change contractor" }));
    const change = await within(card).findByRole("form", { name: "Change contractor" });
    await user.click(within(change).getByRole("radio", { name: /Synthetic Plumbing Co\./ }));
    await user.click(within(change).getByRole("button", { name: "Save contractor" }));

    expect(await within(change).findByText("The draft changed")).toBeInTheDocument();
    expect(replaceContractor).toHaveBeenLastCalledWith(draft.interventionId, 1, PLUMBING_CO, expect.any(String));
    await user.click(within(change).getByRole("button", { name: "Reload" }));
    await waitFor(() => expect(within(change).queryByText("The draft changed")).not.toBeInTheDocument());
    // The choice is kept, and saved on the version now on screen.
    expect(within(change).getByRole("radio", { name: /Synthetic Plumbing Co\./ })).toBeChecked();
    await user.click(within(change).getByRole("button", { name: "Save contractor" }));
    await waitFor(() =>
      expect(replaceContractor).toHaveBeenLastCalledWith(draft.interventionId, 2, PLUMBING_CO, expect.any(String)),
    );
  });

  it("leaves the panel to the booking once the terms are agreed", async () => {
    signInAs("administrator-a");
    const agreed = intervention({ issueId: LIFT, state: "scheduling_pending", proposal: PROPOSAL });
    const { dispatch } = stubbed({ listInterventions: vi.fn(async () => ({ items: [agreed] })) });
    renderApp(`/issues/${LIFT}`, { services: { dispatch } });
    await screen.findByRole("heading", { level: 1, name: "Lift lobby" });
    await waitFor(() => expect(dispatch.listInterventions).toHaveBeenCalled());
    expect(screen.queryByRole("heading", { name: "Intervention request" })).not.toBeInTheDocument();
  });

  it("is not shown on a scheduled issue", async () => {
    signInAs("administrator-a");
    renderApp(`/issues/${UNIT_2B}`);
    await screen.findByRole("heading", { name: "Booking" });
    expect(screen.queryByRole("heading", { name: "Intervention request" })).not.toBeInTheDocument();
  });

  it("has no automatic accessibility violations", async () => {
    signInAs("administrator-a");
    const { dispatch } = stubbed();
    const { container } = renderApp(`/issues/${LIFT}`, { services: { dispatch } });
    const card = await panel();
    await within(card).findByRole("radio", { name: /Synthetic Aqua Plumbers/ });
    const results = await axe(container, {
      rules: { "color-contrast": { enabled: false }, "landmark-unique": { enabled: false } },
    });
    expect(results.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`)).toEqual([]);
  });
});

describe("contractor selection (other roles)", () => {
  it("is never shown to a resident of the building", async () => {
    signInAs("resident-a1");
    const { dispatch, listEligibleContractors } = stubbed();
    renderApp(`/issues/${LIFT}`, { services: { dispatch } });
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByRole("heading", { name: "Intervention request" })).not.toBeInTheDocument();
    expect(listEligibleContractors).not.toHaveBeenCalled();
  });
});
