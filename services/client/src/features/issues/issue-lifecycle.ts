import type { IssueState } from "@/contracts/issue";

/** The path every issue walks, report to closure (technical design §3.1). `cancelled` leaves it. */
export const LIFECYCLE = [
  "received",
  "in_triage",
  "triaged",
  "in_coordination",
  "scheduled",
  "in_progress",
  "awaiting_validation",
  "resolved",
] as const satisfies readonly IssueState[];

/** Zero-based step on the path; a cancelled issue stays where it is shown as stopped. */
export const stepOf = (state: IssueState) => (state === "cancelled" ? -1 : LIFECYCLE.indexOf(state));
