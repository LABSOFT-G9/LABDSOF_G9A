import { describe, expect, it, vi } from "vitest";
import { createHttpClient } from "@/adapters/http/client";
import { httpDispatchApi } from "@/adapters/http/dispatch-api";
import { ContractError } from "@/shared/lib/errors";
import { assignment, completion, eligibleContractors, intervention, PROPOSAL, WINDOW } from "@/test/dispatch-fixtures";

function setup(body: unknown, status = 200) {
  const fetcher = vi.fn(async () => Response.json(body, { status }));
  return { api: httpDispatchApi(createHttpClient("", fetcher)), fetcher };
}

const lastCall = (fetcher: ReturnType<typeof setup>["fetcher"]) => {
  const [url, init] = fetcher.mock.lastCall as unknown as [string, RequestInit];
  return { url, init, headers: new Headers(init.headers) };
};

describe("httpDispatchApi (US-08 booking)", () => {
  it("lists an issue's interventions and drops the fields the screens do not read", async () => {
    // What Dispatch sends an administrator also has every proposal version and the completions (US-07, US-09).
    const proposal = { ...PROPOSAL, authorRole: "administrator", proposedCost: null, approvedAt: null, response: null };
    const wire = { ...intervention(), proposal, proposals: [proposal], completions: [completion()], extra: "x" };
    const { api, fetcher } = setup({ items: [wire] });
    const list = await api.listInterventions("i 1");
    expect(lastCall(fetcher).url).toBe("/api/dispatch/interventions?issueId=i+1");
    // The proposals (US-07) and the completions (US-09) are read; anything else is dropped.
    expect(list.items[0]).toEqual({ ...intervention(), proposal, proposals: [proposal], completions: [completion()] });
  });

  it("reads an answer without completions as none", async () => {
    const wire: Record<string, unknown> = { ...intervention() };
    delete wire["completions"];
    const { api } = setup({ items: [wire] });
    await expect(api.listInterventions("i1")).resolves.toMatchObject({ items: [{ completions: [] }] });
  });

  it("refuses a booking state it does not know, instead of showing a wrong one", async () => {
    const { api } = setup({
      items: [intervention({ booking: { ...intervention().booking!, state: "booked" as never } })],
    });
    await expect(api.listInterventions("i1")).rejects.toBeInstanceOf(ContractError);
  });

  it("confirms by hand with If-Match, the caller's Idempotency-Key and the CSRF header", async () => {
    const answer = { interventionId: "v/1", state: "booked", version: 5, bookingState: "confirmed" };
    const { api, fetcher } = setup(answer);
    const confirmation = { window: WINDOW, source: "phone" as const, reason: "Agreed by phone with the contractor." };
    await expect(api.confirmManually("v/1", 4, confirmation, "key-1")).resolves.toEqual(answer);
    const { url, init, headers } = lastCall(fetcher);
    expect(url).toBe("/api/dispatch/interventions/v%2F1/manual-confirmation");
    expect(init.method).toBe("POST");
    expect(headers.get("If-Match")).toBe('"4"');
    expect(headers.get("Idempotency-Key")).toBe("key-1");
    expect(headers.get("X-BMC-CSRF")).toBeTruthy();
    expect(JSON.parse(init.body as string)).toEqual(confirmation);
  });
});

describe("httpDispatchApi (US-06 contractor selection)", () => {
  it("lists the eligible contractors of an issue with the criteria used", async () => {
    const { api, fetcher } = setup(eligibleContractors());
    await expect(api.listEligibleContractors("i 1")).resolves.toEqual(eligibleContractors());
    const { url, init } = lastCall(fetcher);
    expect(url).toBe("/api/dispatch/contractors?issueId=i+1");
    expect(init.method).toBe("GET");
  });

  it("refuses an eligibility answer without its criteria, instead of showing an unexplained list", async () => {
    const withoutCriteria: Partial<ReturnType<typeof eligibleContractors>> = eligibleContractors();
    delete withoutCriteria.criteria;
    const { api } = setup(withoutCriteria);
    await expect(api.listEligibleContractors("i1")).rejects.toBeInstanceOf(ContractError);
  });

  it("saves a draft with the caller's Idempotency-Key and the CSRF header, and no If-Match", async () => {
    const answer = {
      interventionId: "v1",
      state: "awaiting_approval",
      version: 1,
      proposalVersion: 1,
      contractorId: "c1",
    };
    const { api, fetcher } = setup(answer, 201);
    const draft = {
      issueId: "i1",
      contractorId: "c1",
      scopeExtract: "Replace the leaking valve.",
      window: WINDOW,
      terms: "Fixed price.",
    };
    await expect(api.createIntervention(draft, "key-2")).resolves.toEqual(answer);
    const { url, init, headers } = lastCall(fetcher);
    expect(url).toBe("/api/dispatch/interventions");
    expect(init.method).toBe("POST");
    expect(headers.get("Idempotency-Key")).toBe("key-2");
    expect(headers.get("X-BMC-CSRF")).toBeTruthy();
    expect(headers.has("If-Match")).toBe(false);
    expect(JSON.parse(init.body as string)).toEqual(draft);
  });

  it("replaces the contractor with PATCH, If-Match and the caller's Idempotency-Key", async () => {
    const answer = { interventionId: "v/1", state: "awaiting_approval", version: 3, contractorId: "c2" };
    const { api, fetcher } = setup(answer);
    await expect(api.replaceContractor("v/1", 2, "c2", "key-3")).resolves.toEqual(answer);
    const { url, init, headers } = lastCall(fetcher);
    expect(url).toBe("/api/dispatch/interventions/v%2F1");
    expect(init.method).toBe("PATCH");
    expect(headers.get("If-Match")).toBe('"2"');
    expect(headers.get("Idempotency-Key")).toBe("key-3");
    expect(headers.get("X-BMC-CSRF")).toBeTruthy();
    expect(JSON.parse(init.body as string)).toEqual({ contractorId: "c2" });
  });
});

describe("httpDispatchApi (US-07 approval and response)", () => {
  it("approves the named version with If-Match, the caller's key and the CSRF header", async () => {
    const answer = { interventionId: "v/1", state: "sent", version: 3, approvedProposalVersion: 2 };
    const { api, fetcher } = setup(answer);
    await expect(api.approveProposal("v/1", 2, 2, "key-4")).resolves.toEqual(answer);
    const { url, init, headers } = lastCall(fetcher);
    expect(url).toBe("/api/dispatch/interventions/v%2F1/approval");
    expect(init.method).toBe("POST");
    expect(headers.get("If-Match")).toBe('"2"');
    expect(headers.get("Idempotency-Key")).toBe("key-4");
    expect(headers.get("X-BMC-CSRF")).toBeTruthy();
    expect(JSON.parse(init.body as string)).toEqual({ proposalVersion: 2 });
  });

  it("sends new terms with If-Match", async () => {
    const answer = { interventionId: "v1", state: "awaiting_approval", version: 4, proposalVersion: 2 };
    const { api, fetcher } = setup(answer);
    const terms = { scopeExtract: "Replace the leaking valve.", window: WINDOW, terms: "Fixed price." };
    await expect(api.changeTerms("v1", 3, terms, "key-5")).resolves.toEqual(answer);
    const { url, init, headers } = lastCall(fetcher);
    expect(url).toBe("/api/dispatch/interventions/v1/proposals");
    expect(headers.get("If-Match")).toBe('"3"');
    expect(JSON.parse(init.body as string)).toEqual(terms);
  });

  it("lists the caller's requests with assigned=me, and reads one", async () => {
    const { api, fetcher } = setup({ items: [assignment()] });
    await expect(api.listAssignments()).resolves.toEqual({ items: [assignment()] });
    expect(lastCall(fetcher).url).toBe("/api/dispatch/interventions?assigned=me");

    const single = setup(assignment());
    await expect(single.api.getAssignment("v/1")).resolves.toEqual(assignment());
    expect(lastCall(single.fetcher).url).toBe("/api/dispatch/interventions/v%2F1");
  });

  it("refuses a request that carries no work, instead of showing it without context", async () => {
    const withoutWork: Partial<ReturnType<typeof assignment>> = assignment();
    delete withoutWork.work;
    const { api } = setup(withoutWork);
    await expect(api.getAssignment("v1")).rejects.toBeInstanceOf(ContractError);
  });

  it("sends the contractor's answer with only the fields of its decision", async () => {
    const answer = { interventionId: "v1", state: "awaiting_approval", version: 3, proposalVersion: 2 };
    const { api, fetcher } = setup(answer);
    const response = {
      proposalVersion: 1,
      decision: "counterpropose" as const,
      window: WINDOW,
      terms: "Next week instead.",
      proposedCost: { amount: "120.00", currency: "EUR" },
    };
    await expect(api.respond("v1", 2, response, "key-6")).resolves.toEqual(answer);
    const { url, init, headers } = lastCall(fetcher);
    expect(url).toBe("/api/dispatch/interventions/v1/response");
    expect(headers.get("If-Match")).toBe('"2"');
    expect(headers.get("Idempotency-Key")).toBe("key-6");
    expect(JSON.parse(init.body as string)).toEqual(response);
  });
});

describe("httpDispatchApi (US-09 work and completion)", () => {
  const answer = { interventionId: "v/1", state: "in_progress", version: 6 };

  it("starts the work with If-Match and the caller's key, and no body", async () => {
    const { api, fetcher } = setup(answer);
    await expect(api.startWork("v/1", 5, "key-1")).resolves.toEqual(answer);
    const { url, init, headers } = lastCall(fetcher);
    expect(url).toBe("/api/dispatch/interventions/v%2F1/start");
    expect(init.method).toBe("POST");
    expect(headers.get("If-Match")).toBe('"5"');
    expect(headers.get("Idempotency-Key")).toBe("key-1");
    expect(init.body).toBeNull();
    expect(headers.get("Content-Type")).toBeNull();
  });

  it("reports completion with the summary, when, and the administrator's reason", async () => {
    const { api, fetcher } = setup({ ...answer, state: "completion_reported" });
    const report = { summary: "Replaced the valve.", performedAt: "2026-12-03T10:30:00.000Z", reason: "By phone." };
    await api.reportCompletion("v/1", 6, report, "key-2");
    const { url, init, headers } = lastCall(fetcher);
    expect(url).toBe("/api/dispatch/interventions/v%2F1/completion");
    expect(headers.get("If-Match")).toBe('"6"');
    expect(JSON.parse(init.body as string)).toEqual(report);
  });

  it("asks for rework with the reason", async () => {
    const { api, fetcher } = setup(answer);
    await api.requestRework("v/1", 7, "The tap still drips.", "key-3");
    const { url, init } = lastCall(fetcher);
    expect(url).toBe("/api/dispatch/interventions/v%2F1/rework");
    expect(JSON.parse(init.body as string)).toEqual({ reason: "The tap still drips." });
  });

  it("puts the cost on the version it was based on", async () => {
    const { api, fetcher } = setup({ interventionId: "v/1", version: 8, number: 1, action: "proposed" });
    const cost = { amount: "85.00", currency: "EUR", source: "Invoice 12" };
    await expect(api.recordCost("v/1", 7, cost, "key-4")).resolves.toMatchObject({ version: 8, action: "proposed" });
    const { url, init } = lastCall(fetcher);
    expect(url).toBe("/api/dispatch/interventions/v%2F1/cost");
    expect(init.method).toBe("PUT");
    expect(JSON.parse(init.body as string)).toEqual(cost);
    const headers = new Headers(init.headers);
    expect(headers.get("If-Match")).toBe('"7"');
    expect(headers.get("Idempotency-Key")).toBe("key-4");
  });
});
