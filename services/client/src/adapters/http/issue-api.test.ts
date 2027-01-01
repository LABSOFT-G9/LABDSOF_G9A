import { describe, expect, it, vi } from "vitest";
import { createHttpClient } from "@/adapters/http/client";
import { httpIssueApi } from "@/adapters/http/issue-api";
import { ContractError } from "@/shared/lib/errors";

const receipt = {
  reportId: "r1",
  issueId: "i1",
  state: "received",
  version: 1,
  submittedAt: "2026-11-24T10:00:00Z",
};
const summary = {
  reportId: "r1",
  issueId: "i1",
  buildingId: "b1",
  areaId: "a1",
  areaLabel: "Garage level -1",
  source: "resident",
  authoredByMe: true,
  submittedAt: "2026-11-24T10:00:00.123Z",
  issue: { state: "received", version: 1 },
};

function setup(body: unknown, status = 200) {
  const fetcher = vi.fn(async () => Response.json(body, { status }));
  return { api: httpIssueApi(createHttpClient("", fetcher)), fetcher };
}

const lastCall = (fetcher: ReturnType<typeof setup>["fetcher"]) => {
  const [url, init] = fetcher.mock.lastCall as unknown as [string, RequestInit];
  return { url, init, headers: new Headers(init.headers) };
};

describe("httpIssueApi (US-01 reports)", () => {
  it("submits a report with the caller's Idempotency-Key and the CSRF header", async () => {
    const { api, fetcher } = setup(receipt, 201);
    const report = { buildingId: "b1", areaId: "a1", text: "The garage door does not close." };
    await expect(api.submitReport(report, "key-1")).resolves.toEqual(receipt);
    const { url, init, headers } = lastCall(fetcher);
    expect(url).toBe("/api/issue/reports");
    expect(init.method).toBe("POST");
    expect(headers.get("Idempotency-Key")).toBe("key-1");
    expect(headers.get("X-BMC-CSRF")).toBeTruthy();
    expect(JSON.parse(init.body as string)).toEqual(report);
  });

  it("lists reports with paging and an optional building filter", async () => {
    const { api, fetcher } = setup({ items: [summary], page: 1, size: 20, hasMore: false });
    await expect(api.listReports({ page: 1, buildingId: "b 1" })).resolves.toMatchObject({ items: [summary] });
    expect(lastCall(fetcher).url).toBe("/api/issue/reports?page=1&buildingId=b+1");
    await api.listReports({});
    expect(lastCall(fetcher).url).toBe("/api/issue/reports?page=0");
  });

  it("reads one report and a building's areas, encoding path segments", async () => {
    const { api, fetcher } = setup({ ...summary, text: "Some text here" });
    await api.getReport("r/1");
    expect(lastCall(fetcher).url).toBe("/api/issue/reports/r%2F1");

    const areas = setup([{ areaId: "a1", label: "Garage", kind: "common_area" }]);
    await expect(areas.api.listAreas("b1")).resolves.toHaveLength(1);
    expect(lastCall(areas.fetcher).url).toBe("/api/issue/buildings/b1/areas");
  });

  it("reads a building's figures and rejects a body that is not them", async () => {
    const kpis = {
      buildingId: "b1",
      asOf: "2026-12-23T10:00:00Z",
      total: 1,
      open: 1,
      awaitingTriage: 1,
      triageOverdue: 0,
      urgent: 0,
      underWay: 0,
      resolved: 0,
      cancelled: 0,
      medianOpenAgeSeconds: 60,
      medianTimeToTriageSeconds: null,
      medianTimeToCloseSeconds: null,
      byState: {
        received: 1,
        in_triage: 0,
        triaged: 0,
        in_coordination: 0,
        scheduled: 0,
        in_progress: 0,
        awaiting_validation: 0,
        resolved: 0,
        cancelled: 0,
      },
      byCategory: { plumbing: 0, electrical: 0, lift: 0, cleaning: 0, structural: 0, other: 0, untriaged: 1 },
      openByArea: [{ areaId: "a1", areaLabel: "Garage", open: 1 }],
      attention: [
        { issueId: "i1", areaLabel: "Garage", state: "received", createdAt: "2026-12-23T09:59:00Z", urgent: false },
      ],
    };
    const { api, fetcher } = setup(kpis);
    await expect(api.getBuildingKpis("b/1")).resolves.toEqual(kpis);
    expect(lastCall(fetcher).url).toBe("/api/issue/buildings/b%2F1/kpis");

    const broken = setup({ ...kpis, open: "1" });
    await expect(broken.api.getBuildingKpis("b1")).rejects.toThrow();
  });

  it("keeps the service's field errors on a 400", async () => {
    const problem = { code: "VALIDATION_FAILED", errors: [{ field: "text", reason: "too_short" }] };
    const { api } = setup(problem, 400);
    await expect(api.submitReport({ buildingId: "b", areaId: "a", text: "x" }, "k")).rejects.toMatchObject({
      status: 400,
      code: "VALIDATION_FAILED",
      extensions: { errors: [{ field: "text", reason: "too_short" }] },
    });
  });

  it("records a triage decision with If-Match, the caller's key and the CSRF header", async () => {
    const result = {
      issueId: "i1",
      state: "triaged",
      version: 3,
      category: "plumbing",
      urgency: "high",
      decisionSource: "human",
    };
    const { api, fetcher } = setup(result);
    const decision = { category: "plumbing", urgency: "high", reason: "Water near an electrical fitting" } as const;
    await expect(api.triage("i1", 2, decision, "key-7")).resolves.toEqual(result);
    const { url, init, headers } = lastCall(fetcher);
    expect(url).toBe("/api/issue/issues/i1/triage");
    expect(init.method).toBe("POST");
    expect(headers.get("If-Match")).toBe('"2"');
    expect(headers.get("Idempotency-Key")).toBe("key-7");
    expect(headers.get("X-BMC-CSRF")).toBeTruthy();
    expect(JSON.parse(init.body as string)).toEqual(decision);
  });

  it("reads an issue and its history", async () => {
    const issue = {
      issueId: "i1",
      buildingId: "b1",
      buildingName: "Synthetic Building A",
      areaLabel: "Entrance hall",
      state: "received",
      version: 1,
      createdAt: "2026-11-24T10:00:00Z",
      triage: null,
      suggestion: null,
    };
    const one = setup(issue);
    await expect(one.api.getIssue("i1")).resolves.toEqual(issue);
    expect(lastCall(one.fetcher).url).toBe("/api/issue/issues/i1");

    const entry = {
      sequence: 1,
      type: "report_received",
      visibility: "public",
      actorRole: "resident",
      occurredAt: "2026-11-24T10:00:00Z",
    };
    const history = setup({ items: [entry] });
    await expect(history.api.getHistory("i1")).resolves.toEqual({ items: [entry] });
    expect(lastCall(history.fetcher).url).toBe("/api/issue/issues/i1/history");
  });

  it("reads the suggestion details and the critical check when the service sends them (US-03-02)", async () => {
    const issue = {
      issueId: "i1",
      buildingId: "b1",
      buildingName: "Synthetic Building A",
      areaLabel: "Entrance hall",
      state: "in_triage",
      version: 2,
      createdAt: "2026-11-24T10:00:00Z",
      triage: null,
      suggestion: {
        category: "electrical",
        urgency: "normal",
        origin: "fallback",
        rationale: "Rules matched “socket”.",
        needsReview: true,
        failureCode: "timeout",
        suggestedAt: "2026-11-24T10:00:30Z",
      },
      criticalCheck: {
        status: "completed",
        rulesVersion: "critical-alerts-v1",
        signals: [{ code: "smoke_or_fire", raisedAt: "2026-11-24T10:00:01Z" }],
      },
    };
    await expect(setup(issue).api.getIssue("i1")).resolves.toEqual(issue);
  });

  it("refuses an unknown suggestion origin instead of guessing", async () => {
    const issue = {
      issueId: "i1",
      buildingId: "b1",
      buildingName: "Synthetic Building A",
      areaLabel: "Entrance hall",
      state: "in_triage",
      version: 2,
      createdAt: "2026-11-24T10:00:00Z",
      triage: null,
      suggestion: { category: "electrical", urgency: "normal", origin: "oracle" },
    };
    await expect(setup(issue).api.getIssue("i1")).rejects.toMatchObject({ name: "ContractError" });
  });

  it("keeps the conflict details of a 409", async () => {
    const problem = { code: "VERSION_CONFLICT", currentVersion: 3, currentState: "triaged", correlationId: "c-1" };
    const { api } = setup(problem, 409);
    await expect(api.triage("i1", 2, { category: "lift", urgency: "low", reason: "r" }, "k")).rejects.toMatchObject({
      status: 409,
      code: "VERSION_CONFLICT",
      correlationId: "c-1",
      extensions: { currentVersion: 3, currentState: "triaged" },
    });
  });
});

describe("httpIssueApi (US-04 shared issue)", () => {
  it("publishes the summary with If-Match and an Idempotency-Key", async () => {
    const result = {
      issueId: "i1",
      version: 4,
      summary: { text: "The garage door does not close fully.", publishedAt: "2026-11-24T10:00:00Z" },
    };
    const { api, fetcher } = setup(result);
    await expect(api.publish("i1", 3, { summary: "The garage door does not close fully." }, "k-1")).resolves.toEqual(
      result,
    );
    const { url, init, headers } = lastCall(fetcher);
    expect(url).toBe("/api/issue/issues/i1/publication");
    expect(init.method).toBe("POST");
    expect(headers.get("If-Match")).toBe('"3"');
    expect(headers.get("Idempotency-Key")).toBe("k-1");
    expect(JSON.parse(init.body as string)).toEqual({ summary: "The garage door does not close fully." });
  });

  it.each([
    [true, "PUT"],
    [false, "DELETE"],
  ])("sets the caller's impact (%s) with %s and reads the new count", async (affected, method) => {
    const { api, fetcher } = setup({ count: 2, mine: affected });
    await expect(api.setImpact("i1", affected)).resolves.toEqual({ count: 2, mine: affected });
    const { url, init } = lastCall(fetcher);
    expect(url).toBe("/api/issue/issues/i1/impact");
    expect(init.method).toBe(method);
  });

  it.each([
    [true, "PUT"],
    [false, "DELETE"],
  ])("sets the caller's subscription (%s) with %s", async (subscribed, method) => {
    const { api, fetcher } = setup({ subscribed });
    await expect(api.setSubscription("i1", subscribed)).resolves.toEqual({ subscribed });
    const { url, init } = lastCall(fetcher);
    expect(url).toBe("/api/issue/issues/i1/subscription");
    expect(init.method).toBe(method);
  });

  it("refuses an impact answer that breaks the contract", async () => {
    const { api } = setup({ count: "two", mine: true });
    await expect(api.setImpact("i1", true)).rejects.toMatchObject({ name: "ContractError" });
  });
});

/** US-09-02 (#182): closing, cancelling and reopening an issue. */
describe("httpIssueApi (US-09 closure)", () => {
  function setup(body: unknown) {
    const fetcher = vi.fn(async () => Response.json(body));
    return { api: httpIssueApi(createHttpClient("", fetcher)), fetcher };
  }
  const answer = (rest: object) => ({ issueId: "i/1", version: 8, kind: null, reasonCode: null, ...rest });

  function sent(fetcher: ReturnType<typeof setup>["fetcher"], path: string) {
    const [url, init] = fetcher.mock.lastCall as unknown as [string, RequestInit];
    const headers = new Headers(init.headers);
    expect(url).toBe(`/api/issue/issues/i%2F1/${path}`);
    expect(init.method).toBe("POST");
    expect(headers.get("If-Match")).toBe('"7"');
    expect(headers.get("Idempotency-Key")).toBe("key-1");
    expect(headers.get("X-BMC-CSRF")).toBeTruthy();
    return JSON.parse(init.body as string) as unknown;
  }

  it("validates without a reason, and closes manually with one", async () => {
    const validated = answer({ state: "resolved", kind: "validated" });
    const { api, fetcher } = setup(validated);
    await expect(api.closeIssue("i/1", 7, { kind: "validated" }, "key-1")).resolves.toEqual(validated);
    expect(sent(fetcher, "closure")).toEqual({ kind: "validated" });

    await api.closeIssue("i/1", 7, { kind: "manual", reason: "Fixed by the caretaker." }, "key-1");
    expect(sent(fetcher, "closure")).toEqual({ kind: "manual", reason: "Fixed by the caretaker." });
  });

  it("cancels with a reason", async () => {
    const { api, fetcher } = setup(answer({ state: "cancelled" }));
    await api.cancelIssue("i/1", 7, "A duplicate.", "key-1");
    expect(sent(fetcher, "cancellation")).toEqual({ reason: "A duplicate." });
  });

  it("reopens with a code and a reason", async () => {
    const { api, fetcher } = setup(answer({ state: "in_triage", reasonCode: "problem_returned" }));
    const reopening = { reasonCode: "problem_returned", reason: "It leaks again." } as const;
    await expect(api.reopenIssue("i/1", 7, reopening, "key-1")).resolves.toMatchObject({ state: "in_triage" });
    expect(sent(fetcher, "reopening")).toEqual(reopening);
  });

  it("refuses a resolution kind it does not know", async () => {
    const { api } = setup(answer({ state: "resolved", kind: "automatic" }));
    await expect(api.closeIssue("i/1", 7, { kind: "validated" }, "key-1")).rejects.toBeInstanceOf(ContractError);
  });
});

describe("possible duplicates (US-05)", () => {
  const other = {
    issueId: "i-2",
    version: 4,
    state: "triaged",
    areaLabel: "Stairwell",
    createdAt: "2026-12-20T10:00:00Z",
  };
  const review = {
    issueId: "i-1",
    version: 7,
    source: "rules",
    rulesVersion: "duplicate-candidates-v1",
    windowDays: 14,
    reports: ["Water on the stairs."],
    candidates: [
      { ...other, hoursApart: 7, sharedWords: ["water"], sameCategory: true, reports: ["Água nas escadas."] },
    ],
    associations: [{ ...other, status: "rejected", decidedAt: "2026-12-21T10:00:00Z", reason: "Another floor." }],
  };

  it("reads the candidates and the decided pairs", async () => {
    const { api, fetcher } = setup(review);
    await expect(api.getDuplicates("i/1")).resolves.toEqual(review);
    expect((fetcher.mock.calls[0]! as unknown as [string])[0]).toBe("/api/issue/issues/i%2F1/duplicate-candidates");
  });

  it("sends both versions with a decision", async () => {
    const undone = { issueId: "i-1", version: 8, otherIssueId: "i-2", otherVersion: 5, status: null };
    const { api, fetcher } = setup(undone);
    const association = { otherIssueId: "i-2", otherVersion: 4, action: "undo", reason: "Two leaks." } as const;
    await expect(api.associate("i/1", 7, association, "key-1")).resolves.toEqual(undone);
    const [url, init] = fetcher.mock.calls[0]! as unknown as [string, RequestInit];
    const headers = new Headers(init.headers);
    expect(url).toBe("/api/issue/issues/i%2F1/associations");
    expect(init.method).toBe("POST");
    expect(headers.get("If-Match")).toBe('"7"');
    expect(headers.get("Idempotency-Key")).toBe("key-1");
    expect(JSON.parse(init.body as string)).toEqual(association);
  });
});
