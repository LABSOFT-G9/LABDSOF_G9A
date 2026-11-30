import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { axe } from "vitest-axe";
import { ApiError } from "@/shared/lib/errors";
import { assignment } from "@/test/dispatch-fixtures";
import { stubDispatchApi } from "@/test/fakes";
import { renderApp } from "@/test/render-app";

/** US-07-02, the contractor's side: their requests, the work and terms, and their answer. */

const REQUEST = "0199f2a2-0000-7000-8000-000000000101";
const signInAs = (persona: string) => localStorage.setItem("bmc-mock-persona", persona);
const nav = () => screen.getAllByRole("navigation", { name: "Main" })[0]!;

function stubbed(overrides: Parameters<typeof stubDispatchApi>[0] = {}) {
  return stubDispatchApi({
    listAssignments: vi.fn(async () => ({ items: [assignment()] })),
    getAssignment: vi.fn(async () => assignment()),
    ...overrides,
  });
}

describe("the contractor's requests", () => {
  it("are in the menu for the contractor, and not for a building's administrator", async () => {
    signInAs("contractor");
    const { unmount } = renderApp("/dashboard");
    await screen.findByRole("heading", { level: 1 });
    expect(within(nav()).getByRole("link", { name: "Requests" })).toBeInTheDocument();
    unmount();

    signInAs("administrator-a");
    renderApp("/dashboard");
    await screen.findByRole("heading", { level: 1 });
    expect(within(nav()).queryByRole("link", { name: "Requests" })).not.toBeInTheDocument();
  });

  it("lists the requests, those awaiting an answer marked, with the work only", async () => {
    signInAs("contractor");
    const dispatch = stubbed({
      listAssignments: vi.fn(async () => ({
        items: [
          assignment(),
          assignment({
            interventionId: "0199f2a2-0000-7000-8000-000000000102",
            state: "booked",
            awaitingResponseTo: null,
            work: { category: "lift", urgency: null, areaLabel: "Lift lobby" },
          }),
        ],
      })),
    });
    renderApp("/requests", { services: { dispatch } });
    const link = await screen.findByRole("link", { name: "Open the request for Entrance hall" });
    const list = link.closest("ul") as HTMLElement;
    const [first, second] = within(list).getAllByRole("listitem");
    expect(within(first!).getByRole("link", { name: "Open the request for Entrance hall" })).toBeInTheDocument();
    expect(first).toHaveTextContent("Plumbing · High");
    expect(within(first!).getByText("Awaiting your response")).toBeInTheDocument();
    expect(second).toHaveTextContent("Lift · Not decided");
    expect(within(second!).getByText("Booked")).toBeInTheDocument();
  });

  it("says when there are no requests", async () => {
    signInAs("contractor");
    renderApp("/requests", {
      services: { dispatch: stubbed({ listAssignments: vi.fn(async () => ({ items: [] })) }) },
    });
    expect(await screen.findByText("No requests yet")).toBeInTheDocument();
  });

  it("shows the work and the terms, never the issue, and accepts", async () => {
    signInAs("contractor");
    const respond = vi.fn(async () => ({
      interventionId: REQUEST,
      state: "scheduling_pending" as const,
      version: 3,
      proposalVersion: 1,
    }));
    const getAssignment = vi
      .fn()
      .mockResolvedValueOnce(assignment())
      .mockResolvedValue(
        assignment({ state: "scheduling_pending", version: 3, awaitingResponseTo: null, agreedProposalVersion: 1 }),
      );
    const user = userEvent.setup();
    const { container } = renderApp(`/requests/${REQUEST}`, {
      services: { dispatch: stubbed({ getAssignment, respond }) },
    });
    await screen.findByRole("heading", { level: 1, name: "Entrance hall" });
    expect(screen.getByText("Version 1")).toBeInTheDocument();
    expect(screen.getByText(/the version to answer/)).toBeInTheDocument();
    // Only the work: no link to an issue or a report, and no resident.
    expect(screen.queryByRole("link", { name: /issue|report/i })).not.toBeInTheDocument();
    const results = await axe(container, {
      rules: { "color-contrast": { enabled: false }, "landmark-unique": { enabled: false } },
    });
    expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);

    const form = screen.getByRole("form", { name: "Your response" });
    await user.click(within(form).getByRole("radio", { name: "Accept" }));
    await user.click(within(form).getByRole("button", { name: "Send response" }));
    await waitFor(() =>
      expect(respond).toHaveBeenCalledWith(REQUEST, 2, { proposalVersion: 1, decision: "accept" }, expect.any(String)),
    );
    expect(await screen.findByText("You accepted the terms. The booking is requested next.")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("form", { name: "Your response" })).not.toBeInTheDocument());
  });

  it("declines with a reason and a note, and sends nothing else", async () => {
    signInAs("contractor");
    const respond = vi.fn(async () => ({
      interventionId: REQUEST,
      state: "declined" as const,
      version: 3,
      proposalVersion: 1,
    }));
    const user = userEvent.setup();
    renderApp(`/requests/${REQUEST}`, { services: { dispatch: stubbed({ respond }) } });
    const form = await screen.findByRole("form", { name: "Your response" });
    await user.click(within(form).getByRole("radio", { name: "Decline" }));
    await user.click(within(form).getByRole("button", { name: "Send response" }));
    expect(within(form).getByRole("combobox", { name: "Reason" })).toHaveAccessibleDescription("Choose a reason.");
    expect(respond).not.toHaveBeenCalled();

    await user.selectOptions(within(form).getByRole("combobox", { name: "Reason" }), "Not available");
    await user.type(within(form).getByRole("textbox", { name: "Note (optional)" }), "Booked all week.");
    await user.click(within(form).getByRole("button", { name: "Send response" }));
    await waitFor(() =>
      expect(respond).toHaveBeenCalledWith(
        REQUEST,
        2,
        { proposalVersion: 1, decision: "decline", reasonCode: "unavailable", note: "Booked all week." },
        expect.any(String),
      ),
    );
  });

  it("checks a counterproposal before sending it, then sends the window, terms and price", async () => {
    signInAs("contractor");
    const respond = vi.fn(async () => ({
      interventionId: REQUEST,
      state: "awaiting_approval" as const,
      version: 3,
      proposalVersion: 2,
    }));
    const user = userEvent.setup();
    renderApp(`/requests/${REQUEST}`, { services: { dispatch: stubbed({ respond }) } });
    const form = await screen.findByRole("form", { name: "Your response" });
    await user.click(within(form).getByRole("radio", { name: "Propose other terms" }));
    await user.type(within(form).getByRole("textbox", { name: "Price estimate in EUR (optional)" }), "12.345");
    await user.click(within(form).getByRole("button", { name: "Send response" }));

    expect(within(form).getByRole("alert")).toHaveTextContent("The response was not sent.");
    expect(within(form).getByLabelText("Start")).toHaveFocus();
    expect(within(form).getByRole("textbox", { name: "Your terms" })).toHaveAccessibleDescription(
      expect.stringContaining("Give the terms."),
    );
    expect(within(form).getByRole("textbox", { name: "Price estimate in EUR (optional)" })).toHaveAccessibleDescription(
      expect.stringContaining("at most two decimals"),
    );
    expect(respond).not.toHaveBeenCalled();

    fireEvent.change(within(form).getByLabelText("Start"), { target: { value: "2099-03-01T09:00" } });
    fireEvent.change(within(form).getByLabelText("End"), { target: { value: "2099-03-01T11:00" } });
    await user.type(within(form).getByRole("textbox", { name: "Your terms" }), "Parts on order.");
    const price = within(form).getByRole("textbox", { name: "Price estimate in EUR (optional)" });
    await user.clear(price);
    await user.type(price, "120.00");
    await user.click(within(form).getByRole("button", { name: "Send response" }));
    await waitFor(() =>
      expect(respond).toHaveBeenCalledWith(
        REQUEST,
        2,
        {
          proposalVersion: 1,
          decision: "counterpropose",
          window: {
            start: new Date("2099-03-01T09:00").toISOString(),
            end: new Date("2099-03-01T11:00").toISOString(),
          },
          terms: "Parts on order.",
          proposedCost: { amount: "120.00", currency: "EUR" },
        },
        expect.any(String),
      ),
    );
  });

  it("says when the administrator changed the request first, and answers the reloaded version", async () => {
    signInAs("contractor");
    const respond = vi
      .fn()
      .mockRejectedValueOnce(new ApiError(409, "VERSION_CONFLICT", "Changed.", "c-9", { currentVersion: 3 }))
      .mockResolvedValue({ interventionId: REQUEST, state: "scheduling_pending", version: 4, proposalVersion: 2 });
    const getAssignment = vi
      .fn()
      .mockResolvedValueOnce(assignment())
      .mockResolvedValue(assignment({ version: 3 }));
    const user = userEvent.setup();
    renderApp(`/requests/${REQUEST}`, { services: { dispatch: stubbed({ getAssignment, respond }) } });
    const form = await screen.findByRole("form", { name: "Your response" });
    await user.click(within(form).getByRole("radio", { name: "Accept" }));
    await user.click(within(form).getByRole("button", { name: "Send response" }));
    const alert = (await within(form).findByText("The request changed")).closest("[role=alert]") as HTMLElement;
    await user.click(within(alert).getByRole("button", { name: "Reload" }));
    await waitFor(() => expect(within(form).queryByText("The request changed")).not.toBeInTheDocument());
    await user.click(within(form).getByRole("button", { name: "Send response" }));
    await waitFor(() => expect(respond).toHaveBeenLastCalledWith(REQUEST, 3, expect.anything(), expect.any(String)));
  });

  it("does not reveal a request that is not the caller's", async () => {
    signInAs("contractor");
    const getAssignment = vi.fn(async () => {
      throw new ApiError(404, "NOT_FOUND", "Not found.");
    });
    renderApp(`/requests/${REQUEST}`, { services: { dispatch: stubbed({ getAssignment }) } });
    expect(await screen.findByRole("heading", { name: "Page not found" })).toBeInTheDocument();
  });
});
