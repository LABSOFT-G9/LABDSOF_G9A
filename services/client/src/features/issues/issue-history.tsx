import { Link } from "@tanstack/react-router";
import {
  Ban,
  CalendarCheck,
  CalendarClock,
  CalendarX,
  CircleCheck,
  CircleSlash,
  ClipboardCheck,
  FilePen,
  Hammer,
  HandHelping,
  Hourglass,
  Inbox,
  Link2,
  Link2Off,
  Lock,
  type LucideIcon,
  Megaphone,
  Repeat,
  RotateCcw,
  Siren,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
  Undo2,
  Unlink,
  UserCheck,
} from "lucide-react";
import { type HistoryEntry, KNOWN_HISTORY_TYPES, type KnownHistoryType } from "@/contracts/issue";
import { signalText } from "@/features/issues/critical-signals";
import { ORIGIN_ICONS } from "@/features/issues/origin-icons";
import { t } from "@/shared/i18n";
import { formatDateTime } from "@/shared/lib/format";
import { Badge } from "@/shared/ui/badge";

const ICONS: Record<KnownHistoryType, LucideIcon> = {
  report_received: Inbox,
  triage_suggested: Sparkles,
  triage_decided: UserCheck,
  critical_alert_raised: Siren,
  summary_published: Megaphone,
  intervention_approved: ThumbsUp,
  contractor_accepted: HandHelping,
  contractor_counterproposed: Repeat,
  contractor_declined: ThumbsDown,
  intervention_terms_changed: FilePen,
  booking_confirmed: CalendarCheck,
  booking_confirmed_manually: CalendarClock,
  booking_state_changed: CalendarX,
  intervention_started: Hammer,
  completion_reported: ClipboardCheck,
  rework_requested: RotateCcw,
  intervention_cancellation_pending: Hourglass,
  intervention_cancelled: Ban,
  issue_resolved: CircleCheck,
  issue_cancelled: CircleSlash,
  issue_reopened: Undo2,
  duplicate_linked: Link2,
  duplicate_rejected: Link2Off,
  duplicate_undone: Unlink,
};

const isKnown = (type: string): type is KnownHistoryType => (KNOWN_HISTORY_TYPES as readonly string[]).includes(type);

/** A suggestion's entry names who suggested it (US-14-03); without an origin it stays generic. */
function describe(entry: HistoryEntry, type: KnownHistoryType | null): { label: string; Icon: LucideIcon } {
  if (type === "triage_suggested" && entry.origin) {
    return { label: t.issues.suggestedBy[entry.origin], Icon: ORIGIN_ICONS[entry.origin] };
  }
  return { label: type ? t.issues.events[type] : t.issues.events.other, Icon: type ? ICONS[type] : Inbox };
}

/** How an issue was resolved, or why it was reopened. Only administrators receive the code (US-09-02). */
function closureText(type: KnownHistoryType | null, code: string | null | undefined): string | null {
  if (!code) return null;
  const texts: Record<string, string> =
    type === "issue_resolved" ? t.closure.kinds : type === "issue_reopened" ? t.closure.reopenReasons : {};
  return texts[code] ?? null;
}

/**
 * The issue's history, oldest first. Each step has its own icon and words, so approval, the contractor's answer and
 * the booking (manual or confirmed with the calendar) never blur into one status (US-02). Internal entries, which only
 * administrators receive, say so. A suggestion the service did not apply (it named a version the issue had left, before
 * or after a decision; technical design §3.3) is kept with its own source and says so, from its `applied` flag (#108).
 * A critical-alert entry names its rule in words (#96).
 */
export function IssueHistory({ entries }: { entries: readonly HistoryEntry[] }) {
  if (entries.length === 0) return <p className="text-muted-foreground text-sm">{t.issues.historyEmpty}</p>;
  return (
    <ol className="space-y-4">
      {entries.map((entry) => {
        const type = isKnown(entry.type) ? entry.type : null;
        const { label, Icon } = describe(entry, type);
        const closure = closureText(type, entry.code);
        const late = type === "triage_suggested" && entry.applied === false;
        return (
          <li key={entry.sequence} className="flex gap-3">
            <Icon className="text-muted-foreground mt-0.5 size-4 shrink-0" aria-hidden />
            <div className="min-w-0 space-y-1 text-sm">
              <p className="font-medium">{label}</p>
              <p className="text-muted-foreground">
                {t.issues.actors[entry.actorRole]} ·{" "}
                <time dateTime={entry.occurredAt}>{formatDateTime(entry.occurredAt)}</time>
              </p>
              {type === "critical_alert_raised" && entry.code ? <p>{signalText(entry.code)}</p> : null}
              {closure ? <p>{closure}</p> : null}
              {entry.category && entry.urgency ? (
                <p>
                  {t.issues.categories[entry.category]} · {t.issues.urgency[entry.urgency]}
                </p>
              ) : null}
              {entry.relatedIssueId ? (
                <p>
                  <Link
                    to="/issues/$issueId"
                    params={{ issueId: entry.relatedIssueId }}
                    className="underline underline-offset-4"
                  >
                    {t.duplicates.openOther}
                  </Link>
                </p>
              ) : null}
              {entry.reason ? (
                <p className="break-words whitespace-pre-wrap">
                  <span className="text-muted-foreground">{t.issues.reason}: </span>
                  {entry.reason}
                </p>
              ) : null}
              {late ? (
                <p className="text-muted-foreground flex items-center gap-1">
                  <CircleSlash className="size-3.5 shrink-0" aria-hidden />
                  {t.issues.lateSuggestion}
                </p>
              ) : null}
              {entry.visibility === "internal" ? (
                <Badge variant="outline">
                  <Lock aria-hidden />
                  {t.issues.internal}
                </Badge>
              ) : null}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
