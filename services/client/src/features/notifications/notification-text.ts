import type { Notification } from "@/contracts/notification";
import { IssueCategorySchema, IssueUrgencySchema } from "@/contracts/issue";
import { t } from "@/shared/i18n";
import { formatDateTime } from "@/shared/lib/format";

const templates = t.notifications.templates;
type TemplateKey = keyof typeof templates;
const isKnown = (key: string): key is TemplateKey => Object.hasOwn(templates, key);

/**
 * The text of a notification, from its template and parameters, so it follows the client's language. A template the
 * client does not know yet (added to the service later) shows the service's own `title`.
 */
export function notificationText({ templateKey, params, title }: Notification): string {
  if (!isKnown(templateKey)) return title;
  const text = templates[templateKey];
  if (typeof text === "string") return text;
  switch (templateKey) {
    case "intervention.contractor_responded":
      return templates[templateKey](params["response"]);
    case "issue.reported":
    case "issue.summary_published":
    case "contractor.request_sent":
      return templates[templateKey](params["areaLabel"]);
    default:
      return title;
  }
}

/**
 * The details a template's parameters add, as label and value pairs: the triage decision, or the booked window. Only
 * values the client can name are shown; the parameters never hold free text (services/notification README).
 */
export function notificationDetails({ templateKey, params }: Notification): { label: string; value: string }[] {
  const details: { label: string; value: string }[] = [];
  if (templateKey === "issue.triaged") {
    const category = IssueCategorySchema.safeParse(params["category"]);
    if (category.success) {
      details.push({ label: t.notifications.details.category, value: t.issues.categories[category.data] });
    }
    const urgency = IssueUrgencySchema.safeParse(params["urgency"]);
    if (urgency.success) {
      details.push({ label: t.notifications.details.urgency, value: t.issues.urgency[urgency.data] });
    }
  }
  if (templateKey === "booking.confirmed") {
    const start = params["windowStart"];
    const end = params["windowEnd"];
    if (start && !Number.isNaN(Date.parse(start))) {
      const value =
        end && !Number.isNaN(Date.parse(end))
          ? `${formatDateTime(start)} – ${formatDateTime(end)}`
          : formatDateTime(start);
      details.push({ label: t.notifications.details.window, value });
    }
  }
  return details;
}

const UUID = "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}";
const ISSUE_PAGE = new RegExp(`^/issues/(${UUID})$`);
const REPORT_PAGE = new RegExp(`^/reports/(${UUID})$`);

/** Where a notification's link may lead: a page of this app, never another site or a path it does not know. */
export type NotificationTarget =
  | { readonly to: "/issues/$issueId"; readonly params: { readonly issueId: string } }
  | { readonly to: "/reports/$reportId"; readonly params: { readonly reportId: string } };

/**
 * Reads the service's `link` into a route of this app. Anything else, including a full URL, is not offered, so a
 * notification can never send the user to another site. The page itself is authorised on every read, so a link never
 * grants access: a user who lost it gets the page's "not found".
 */
export function notificationTarget(link: string | null): NotificationTarget | null {
  if (!link) return null;
  const issue = ISSUE_PAGE.exec(link);
  if (issue) return { to: "/issues/$issueId", params: { issueId: issue[1]! } };
  const report = REPORT_PAGE.exec(link);
  if (report) return { to: "/reports/$reportId", params: { reportId: report[1]! } };
  return null;
}
