import { describe, expect, it } from "vitest";
import { HistorySchema, SubmitReportSchema, TriageRequestSchema } from "@/contracts/issue";

const valid = { buildingId: "b", areaId: "a", text: "The garage door does not close." };
const reasons = (input: unknown) => {
  const result = SubmitReportSchema.safeParse(input);
  return result.success ? [] : result.error.issues.map((issue) => `${String(issue.path[0])}:${issue.message}`);
};

/** The same rules as the Issue service's `ReportText` and request validation (US-01-01). */
describe("SubmitReportSchema", () => {
  it("accepts a valid report and trims the text", () => {
    expect(SubmitReportSchema.parse({ ...valid, text: "  Water on the floor  " }).text).toBe("Water on the floor");
  });

  it("requires a building, an area and a text", () => {
    expect(reasons({ buildingId: "", areaId: "", text: "   " })).toEqual([
      "buildingId:required",
      "areaId:required",
      "text:required",
    ]);
  });

  it("counts code points, so ten emoji are ten characters", () => {
    expect(reasons({ ...valid, text: "😀".repeat(10) })).toEqual([]);
    expect(reasons({ ...valid, text: "😀".repeat(9) })).toEqual(["text:too_short"]);
  });

  it("allows 4,000 characters and refuses 4,001", () => {
    expect(reasons({ ...valid, text: "x".repeat(4_000) })).toEqual([]);
    expect(reasons({ ...valid, text: "x".repeat(4_001) })).toEqual(["text:too_long"]);
  });

  it("allows tabs and line breaks but refuses other control characters and lone surrogates", () => {
    expect(reasons({ ...valid, text: "Line one\nline two\tand\r\nthree" })).toEqual([]);
    expect(reasons({ ...valid, text: "Bell \u0007 in the text" })).toEqual(["text:invalid_characters"]);
    expect(reasons({ ...valid, text: "C1 control \u0085 here" })).toEqual(["text:invalid_characters"]);
    expect(reasons({ ...valid, text: "Broken \uD800 character" })).toEqual(["text:invalid_characters"]);
  });
});

describe("TriageRequestSchema", () => {
  const reasons = (input: unknown) => {
    const result = TriageRequestSchema.safeParse(input);
    return result.success ? [] : result.error.issues.map((issue) => `${String(issue.path[0])}:${issue.message}`);
  };

  it("needs a category, an urgency and a reason", () => {
    expect(reasons({ category: "", urgency: "", reason: "  " })).toEqual([
      "category:required",
      "urgency:required",
      "reason:required",
    ]);
  });

  it("trims the reason and allows up to 500 characters", () => {
    const ok = TriageRequestSchema.parse({ category: "lift", urgency: "critical", reason: "  Stuck  " });
    expect(ok.reason).toBe("Stuck");
    expect(reasons({ category: "lift", urgency: "low", reason: "x".repeat(500) })).toEqual([]);
    expect(reasons({ category: "lift", urgency: "low", reason: "x".repeat(501) })).toEqual(["reason:too_long"]);
  });

  it("refuses categories and urgencies the service does not know", () => {
    expect(reasons({ category: "garden", urgency: "medium", reason: "ok" })).toEqual([
      "category:invalid",
      "urgency:invalid",
    ]);
  });

  it("refuses control characters in the reason, like the service", () => {
    expect(reasons({ category: "lift", urgency: "low", reason: "Line one\nline two\tok" })).toEqual([]);
    expect(reasons({ category: "lift", urgency: "low", reason: "Bell \u0007 here" })).toEqual([
      "reason:invalid_characters",
    ]);
  });
});

describe("HistorySchema", () => {
  /** Every field the service writes, with `null` where an entry type has no value (IssueHistoryResponse.Entry). */
  const entry = (fields: Record<string, unknown>) => ({
    sequence: 1,
    type: "report_received",
    visibility: "public",
    actorRole: "resident",
    occurredAt: "2026-11-28T10:00:00.123Z",
    category: null,
    urgency: null,
    reason: null,
    origin: null,
    applied: null,
    code: null,
    window: null,
    ...fields,
  });

  it("reads a history as the service writes it, with nulls on the fields an entry does not use", () => {
    const parsed = HistorySchema.safeParse({
      items: [
        entry({}),
        entry({
          sequence: 2,
          type: "triage_suggested",
          visibility: "internal",
          actorRole: "system",
          category: "plumbing",
          urgency: "high",
          origin: "ai",
          applied: false,
        }),
        entry({
          sequence: 3,
          type: "critical_alert_raised",
          visibility: "internal",
          actorRole: "system",
          code: "gas_smell",
        }),
        entry({
          sequence: 4,
          type: "booking_confirmed",
          actorRole: "system",
          applied: true,
          window: { start: "2026-12-02T09:00:00Z", end: "2026-12-02T12:00:00Z" },
        }),
      ],
    });

    expect(parsed.success).toBe(true);
    expect(parsed.data?.items.map((item) => item.applied)).toEqual([null, false, null, true]);
    expect(parsed.data?.items[3]?.window).toEqual({ start: "2026-12-02T09:00:00Z", end: "2026-12-02T12:00:00Z" });
  });
});
