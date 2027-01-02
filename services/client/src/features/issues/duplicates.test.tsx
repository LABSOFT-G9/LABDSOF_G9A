import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { axe } from "vitest-axe";
import type { DuplicateReview, Issue } from "@/contracts/issue";
import { ApiError } from "@/shared/lib/errors";
import { stubIssueApi } from "@/test/fakes";
import { renderApp } from "@/test/render-app";

/** US-05: comparing possible duplicates, and linking, rejecting and undoing. */

const LEAK = "0199f2a1-0000-7000-8000-000000002007"; // Building A's stairwell, Resident A1's
const OTHER = "0199f2a1-0000-7000-8000-000000002008";
const TITLE = "Possible duplicates";
const SLOW = { timeout: 3000 };

const signInAs = (persona: string) => localStorage.setItem("bmc-mock-persona", persona);
const cardOf = async (heading: string) =>
  (await screen.findByRole("heading", { name: heading })).closest("[data-slot=card]") as HTMLElement;
const announced = (card: HTMLElement, text: string) =>
  waitFor(() => expect(within(card).getByText(text)).toBeInTheDocument(), SLOW);

const current: Issue = {
  issueId: LEAK,
  buildingId: "0199f2a0-0000-7000-8000-00000000b001",
  buildingName: "Synthetic Building A",
  areaLabel: "Stairwell",
  state: "received",
  version: 5,
  createdAt: "2026-12-18T09:00:00Z",
  triage: null,
  suggestion: null,
};
const review = (overrides: Partial<DuplicateReview> = {}): DuplicateReview => ({
  issueId: LEAK,
  version: 5,
  source: "rules",
  rulesVersion: "duplicate-candidates-v1",
  windowDays: 14,
  reports: ["Water on the stairs."],
  candidates: [
    {
      issueId: OTHER,
      version: 2,
      state: "received",
      areaLabel: "Stairwell",
      createdAt: "2026-12-16T08:00:00Z",
      hoursApart: 49,
      sharedWords: ["water", "stairs"],
      sameCategory: false,
      reports: ["The stairs are wet, water everywhere."],
    },
  ],
  associations: [],
  ...overrides,
});
const services = (overrides: Parameters<typeof stubIssueApi>[0]) => ({
  issues: stubIssueApi({
    getIssue: vi.fn(async () => current),
    getHistory: vi.fn(async () => ({ items: [] })),
    ...overrides,
  }),
});

describe("the duplicates panel, for the building's administrator", () => {
  it("shows both reports and the reasons, links the issues, then undoes it", async () => {
    signInAs("administrator-a");
    const user = userEvent.setup();
    renderApp(`/issues/${LEAK}`);
    const card = await cardOf(TITLE);
    await within(card).findByText(/Water is dripping from the ceiling/, undefined, SLOW);
    expect(card).toHaveTextContent("Está a pingar água do teto nas escadas");
    expect(card).toHaveTextContent("Same area: Stairwell");
    expect(card).toHaveTextContent("Reported 7 hours apart");
    expect(card).toHaveTextContent("Similar words: water, dripping, ceiling");
    expect(card).toHaveTextContent("Same category decided for both");
    expect(card).toHaveTextContent("Similar words are not proof");
    expect(card).toHaveTextContent("Suggested by rules, without AI.");

    await user.click(within(card).getByRole("button", { name: /^Same fault/ }));
    await user.click(within(card).getByRole("button", { name: "Link the issues" }));
    expect(within(card).getByRole("alert")).toHaveTextContent("Write a reason.");
    expect(within(card).getByLabelText("Reason")).toHaveFocus();
    await user.type(within(card).getByLabelText("Reason"), "One leak on the second floor.");
    await user.click(within(card).getByRole("button", { name: "Link the issues" }));
    await announced(card, "The issues are linked.");
    await within(card).findByText("Already decided", undefined, SLOW);
    expect(card).toHaveTextContent("One leak on the second floor.");
    expect(within(card).queryByRole("button", { name: /^Same fault/ })).not.toBeInTheDocument();
    const history = await cardOf("History");
    await waitFor(() => expect(history).toHaveTextContent("Linked to another issue as the same fault"), SLOW);
    expect(within(history).getByRole("link", { name: "Open the other issue" })).toHaveAttribute(
      "href",
      `/issues/${OTHER}`,
    );

    await user.click(within(card).getByRole("button", { name: /^Undo/ }));
    await user.type(within(card).getByLabelText("Reason"), "Two leaks after all.");
    await user.click(within(card).getByRole("button", { name: "Undo the decision" }));
    await announced(card, "The decision was undone.");
    expect(await within(card).findByRole("button", { name: /^Same fault/ }, SLOW)).toBeInTheDocument();
  }, 15_000);

  it("sends the versions that were shown, and starts again after a conflict", async () => {
    signInAs("administrator-a");
    const user = userEvent.setup();
    const associate = vi.fn().mockRejectedValue(new ApiError(409, "VERSION_CONFLICT", "Changed.", "corr-9"));
    const getDuplicates = vi.fn(async () => (associate.mock.calls.length > 0 ? review({ candidates: [] }) : review()));
    renderApp(`/issues/${LEAK}`, { services: services({ associate, getDuplicates }) });
    const card = await cardOf(TITLE);
    await user.click(await within(card).findByRole("button", { name: /^Different faults/ }));
    await user.type(within(card).getByLabelText("Reason"), "  Another floor. ");
    await user.click(within(card).getByRole("button", { name: "Mark as different" }));
    const alert = (await within(card).findByText("One of the two issues changed")).closest("[role=alert]")!;
    expect(alert).toHaveTextContent("Reference: corr-9");
    expect(associate).toHaveBeenCalledWith(
      LEAK,
      5,
      { otherIssueId: OTHER, otherVersion: 2, action: "reject", reason: "Another floor." },
      expect.any(String),
    );
    expect(within(card).getByLabelText("Reason")).toHaveValue("  Another floor. ");

    await user.click(within(alert as HTMLElement).getByRole("button", { name: "Reload" }));
    expect(await within(card).findByText(/No similar issue found/)).toBeInTheDocument();
    expect(within(card).queryByLabelText("Reason")).not.toBeInTheDocument();
  });

  it("retries with the same key, and a new one once the reason changes", async () => {
    signInAs("administrator-a");
    const user = userEvent.setup();
    const associate = vi.fn().mockRejectedValue(new ApiError(503, "DEPENDENCY_UNAVAILABLE", "Later."));
    renderApp(`/issues/${LEAK}`, { services: services({ associate, getDuplicates: async () => review() }) });
    const card = await cardOf(TITLE);
    await user.click(await within(card).findByRole("button", { name: /^Same fault/ }));
    await user.type(within(card).getByLabelText("Reason"), "Same water.");
    const submit = () => user.click(within(card).getByRole("button", { name: "Link the issues" }));
    await submit();
    await waitFor(() => expect(associate).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(within(card).getByRole("button", { name: "Link the issues" })).toBeEnabled());
    await submit();
    await waitFor(() => expect(associate).toHaveBeenCalledTimes(2));
    await user.type(within(card).getByLabelText("Reason"), " Seen today.");
    await submit();
    await waitFor(() => expect(associate).toHaveBeenCalledTimes(3));
    const keys = associate.mock.calls.map((call) => call[3] as string);
    expect(keys[1]).toBe(keys[0]);
    expect(keys[2]).not.toBe(keys[0]);
  });

  it("keeps triage and closure available when the candidates cannot be loaded", async () => {
    signInAs("administrator-a");
    const getDuplicates = vi.fn(async () => {
      throw new ApiError(400, "MALFORMED_REQUEST", "Not retried.");
    });
    renderApp(`/issues/${LEAK}`, { services: services({ getDuplicates }) });
    const card = await cardOf(TITLE);
    expect(await within(card).findByText("Not retried.", undefined, SLOW)).toBeInTheDocument();
    expect(within(card).getByRole("button", { name: "Try again" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Closure" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /triage/i })).toBeInTheDocument();
  }, 15_000);

  it("is not there, nor asked for, for a resident", async () => {
    signInAs("resident-a1");
    const getDuplicates = vi.fn(async () => review());
    renderApp(`/issues/${LEAK}`, { services: services({ getDuplicates }) });
    await screen.findByRole("heading", { name: "History" });
    expect(screen.queryByRole("heading", { name: TITLE })).not.toBeInTheDocument();
    expect(getDuplicates).not.toHaveBeenCalled();
  });

  it("has no accessibility violations with a form open", async () => {
    signInAs("administrator-a");
    const user = userEvent.setup();
    const { container } = renderApp(`/issues/${LEAK}`, { services: services({ getDuplicates: async () => review() }) });
    const card = await cardOf(TITLE);
    expect(card).toBeInTheDocument();
    await user.click(await within(card).findByRole("button", { name: /^Same fault/ }));
    expect(card).toHaveTextContent("Reported 2 days apart");
    const results = await axe(container, {
      rules: { "color-contrast": { enabled: false }, "landmark-unique": { enabled: false } },
    });
    expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  });
});
