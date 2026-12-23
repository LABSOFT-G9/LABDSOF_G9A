package pt.isep.bmc.issue.domain.notification;

import java.time.Instant;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.function.Supplier;
import pt.isep.bmc.issue.domain.dispatch.DispatchEvent;
import pt.isep.bmc.issue.domain.dispatch.DispatchEventRecord;
import pt.isep.bmc.issue.domain.dispatch.InterventionState;
import pt.isep.bmc.issue.domain.event.DomainEvent;
import pt.isep.bmc.issue.domain.event.IssueCancelled;
import pt.isep.bmc.issue.domain.event.IssueReopened;
import pt.isep.bmc.issue.domain.event.IssueResolved;
import pt.isep.bmc.issue.domain.event.IssueSummaryPublished;
import pt.isep.bmc.issue.domain.event.IssueTriaged;
import pt.isep.bmc.issue.domain.event.NotificationRequested;
import pt.isep.bmc.issue.domain.event.ReportSubmitted;
import pt.isep.bmc.issue.domain.issue.Issue;
import pt.isep.bmc.issue.domain.membership.UserId;

/**
 * Which {@code NotificationRequested} an event of the issue leads to (US-10-03;
 * technical design 2.1, 4.4; ADR-007). Issue decides for the people it knows:
 * the building's residents and administrators. Contractor-only templates
 * ({@code contractor.*}) are Dispatch's, which holds the contractors.
 *
 * <table>
 *   <caption>Recipients by template</caption>
 *   <tr><th>Event</th><th>Template</th><th>Recipients</th></tr>
 *   <tr><td rowspan="2">{@code ReportSubmitted}</td><td>{@code report.received}</td><td>the report's author</td></tr>
 *   <tr><td>{@code issue.reported}</td><td>administrators</td></tr>
 *   <tr><td>{@code IssueTriaged}</td><td>{@code issue.triaged}</td><td>followers</td></tr>
 *   <tr><td>{@code IssueSummaryPublished}</td><td>{@code issue.summary_published}</td>
 *       <td>residents and followers</td></tr>
 *   <tr><td>{@code ContractorResponded}, {@code InterventionDeclined}</td>
 *       <td>{@code intervention.contractor_responded}</td><td>administrators</td></tr>
 *   <tr><td>{@code BookingConfirmed}</td><td>{@code booking.confirmed}</td>
 *       <td>administrators and followers</td></tr>
 *   <tr><td>{@code BookingStateChanged} {@code rejected}, {@code failed} or {@code discrepancy}</td>
 *       <td>{@code booking.not_recorded} ({@code high})</td><td>administrators</td></tr>
 *   <tr><td>The first cancellation event of a booked intervention</td><td>{@code booking.cancelled}</td>
 *       <td>administrators and followers</td></tr>
 *   <tr><td>{@code CompletionReported}</td><td>{@code intervention.completed}</td>
 *       <td>administrators and followers</td></tr>
 *   <tr><td>{@code IssueResolved}, {@code IssueCancelled}, {@code IssueReopened}</td>
 *       <td>{@code issue.resolved}, {@code issue.cancelled}, {@code issue.reopened}</td><td>followers</td></tr>
 * </table>
 *
 * <p>Followers are defined by {@link Audience}. The person who made the change
 * (the administrator who triaged, published, closed or reopened) is not told
 * about it. What
 * residents are told matches what the issue's public history shows them: the
 * negotiation and the booking's calendar trouble go to administrators only.
 *
 * <p>A Dispatch event is notified only when it was applied, or when it is a
 * booking's own change. One shown in history only because it was late, of an
 * ended intervention or of a closed issue tells nobody anything new.
 *
 * <p>The params hold IDs, lower-case codes, the area label and times: never
 * report text, the triage reason, notes, terms or costs.
 */
public final class IssueNotifications {

    public static final String REPORT_RECEIVED = "report.received";
    public static final String ISSUE_REPORTED = "issue.reported";
    public static final String ISSUE_TRIAGED = "issue.triaged";
    public static final String SUMMARY_PUBLISHED = "issue.summary_published";
    public static final String CONTRACTOR_RESPONDED = "intervention.contractor_responded";
    public static final String BOOKING_CONFIRMED = "booking.confirmed";
    public static final String BOOKING_NOT_RECORDED = "booking.not_recorded";
    public static final String BOOKING_CANCELLED = "booking.cancelled";
    public static final String INTERVENTION_COMPLETED = "intervention.completed";
    public static final String ISSUE_RESOLVED = "issue.resolved";
    public static final String ISSUE_CANCELLED = "issue.cancelled";
    public static final String ISSUE_REOPENED = "issue.reopened";

    static final String NORMAL = "normal";
    static final String HIGH = "high";
    /** Notification's {@code ParamKind.LABEL}: one line, at most 120 code points. A longer label is left out. */
    static final int LABEL_MAX = 120;

    private static final Set<String> NOT_RECORDED = Set.of("rejected", "failed", "discrepancy");
    /** A cancellation that follows the issue's own closure: the closure is what people are told about. */
    private static final Set<String> CLOSURE_CODES = Set.of("issue_resolved", "issue_cancelled");

    private IssueNotifications() {
    }

    /**
     * For one of Issue's own events. Events nobody is told about give none.
     *
     * @param sourceEventId the event's outbox ID
     * @param issue         the issue after the change
     * @param actor         who made the change; the author, for a report
     * @param areaLabel     the issue's area
     * @param audience      read only when the event has recipients beyond the actor
     */
    public static List<NotificationRequested> forIssueEvent(
            DomainEvent event, String sourceEventId, Issue issue, UserId actor, String areaLabel,
            Supplier<Audience> audience, Instant now) {
        Objects.requireNonNull(event, "event");
        Objects.requireNonNull(actor, "actor");
        return switch (event) {
            case ReportSubmitted e -> {
                // The author gets the receipt; the building's administrators learn there is a new issue to
                // triage, except the one who filed it (an administrator reporting on a resident's behalf).
                List<NotificationRequested> all = new ArrayList<>(requests(sourceEventId, issue, REPORT_RECEIVED,
                        NORMAL, Map.of("reportId", e.reportId().toString()), List.of(actor), now));
                Map<String, String> params = new LinkedHashMap<>();
                params.put("issueId", issue.id().toString());
                label(areaLabel).ifPresent(label -> params.put("areaLabel", label));
                all.addAll(requests(sourceEventId, issue, ISSUE_REPORTED, NORMAL, params,
                        Audience.union(actor, List.of(audience.get().administrators())), now));
                yield List.copyOf(all);
            }
            case IssueTriaged e -> requests(sourceEventId, issue, ISSUE_TRIAGED, NORMAL,
                    params("issueId", issue.id().toString(), "category", e.category().value(),
                            "urgency", e.urgency().value()),
                    Audience.union(actor, List.of(audience.get().followers())), now);
            case IssueSummaryPublished e -> {
                Audience who = audience.get();
                Map<String, String> params = new LinkedHashMap<>();
                params.put("issueId", issue.id().toString());
                label(areaLabel).ifPresent(label -> params.put("areaLabel", label));
                yield requests(sourceEventId, issue, SUMMARY_PUBLISHED, NORMAL, params,
                        Audience.union(actor, List.of(who.residents(), who.followers())), now);
            }
            // Only the issue: residents follow it, and their history shows neither the reason, nor the
            // resolution kind, nor the reopening code. The catalogue's optional params stay unused.
            case IssueResolved e -> closure(sourceEventId, issue, ISSUE_RESOLVED, actor, audience, now);
            case IssueCancelled e -> closure(sourceEventId, issue, ISSUE_CANCELLED, actor, audience, now);
            case IssueReopened e -> closure(sourceEventId, issue, ISSUE_REOPENED, actor, audience, now);
            default -> List.of();
        };
    }

    /**
     * For a Dispatch event Issue recorded.
     *
     * @param issue    the issue after the event
     * @param previous the intervention's state before the event, when Issue knew it
     */
    public static List<NotificationRequested> forDispatchEvent(
            DispatchEventRecord record, Optional<InterventionState> previous, Issue issue,
            Supplier<Audience> audience, Instant now) {
        Objects.requireNonNull(record, "record");
        Objects.requireNonNull(previous, "previous");
        boolean applied = record.outcome() == DispatchEventRecord.Outcome.APPLIED;
        boolean bookingOnly = record.reason().filter(DispatchEventRecord.BOOKING_ONLY::equals).isPresent();
        if (!applied && !bookingOnly) {
            return List.of();
        }
        DispatchEvent event = record.event();
        String source = event.eventId();
        Map<String, String> ids = params("issueId", issue.id().toString(),
                "interventionId", event.interventionId().toString());
        return switch (event.type()) {
            case CONTRACTOR_RESPONDED -> event.code()
                    .map(decision -> requests(source, issue, CONTRACTOR_RESPONDED, NORMAL,
                            with(ids, "response", decision), List.copyOf(audience.get().administrators()), now))
                    .orElse(List.of());
            case INTERVENTION_DECLINED -> requests(source, issue, CONTRACTOR_RESPONDED, NORMAL,
                    with(ids, "response", "decline"), List.copyOf(audience.get().administrators()), now);
            case BOOKING_CONFIRMED -> {
                Map<String, String> params = new LinkedHashMap<>(ids);
                event.window().ifPresent(window -> {
                    params.put("windowStart", DateTimeFormatter.ISO_INSTANT.format(window.start()));
                    params.put("windowEnd", DateTimeFormatter.ISO_INSTANT.format(window.end()));
                });
                yield requests(source, issue, BOOKING_CONFIRMED, NORMAL, params, everyone(audience.get()), now);
            }
            case BOOKING_STATE_CHANGED -> event.code().filter(NOT_RECORDED::contains).isPresent()
                    ? requests(source, issue, BOOKING_NOT_RECORDED, HIGH, ids,
                            List.copyOf(audience.get().administrators()), now)
                    : List.of();
            case INTERVENTION_CANCELLATION_PENDING, INTERVENTION_CANCELLED ->
                    previous.filter(InterventionState.BOOKED::equals).isPresent()
                                    && event.code().filter(CLOSURE_CODES::contains).isEmpty()
                            ? requests(source, issue, BOOKING_CANCELLED, NORMAL, ids, everyone(audience.get()), now)
                            : List.of();
            case COMPLETION_REPORTED ->
                    requests(source, issue, INTERVENTION_COMPLETED, NORMAL, ids, everyone(audience.get()), now);
            case INTERVENTION_APPROVED, INTERVENTION_TERMS_CHANGED, INTERVENTION_STARTED, REWORK_REQUESTED ->
                    List.of();
        };
    }

    private static List<NotificationRequested> closure(
            String sourceEventId, Issue issue, String template, UserId actor, Supplier<Audience> audience,
            Instant now) {
        return requests(sourceEventId, issue, template, NORMAL, params("issueId", issue.id().toString()),
                Audience.union(actor, List.of(audience.get().followers())), now);
    }

    private static List<UserId> everyone(Audience audience) {
        return Audience.union(null, List.of(audience.administrators(), audience.followers()));
    }

    /** One request per {@value NotificationRequested#MAX_RECIPIENTS} recipients; none without recipients. */
    private static List<NotificationRequested> requests(
            String sourceEventId, Issue issue, String template, String priority, Map<String, String> params,
            List<UserId> recipients, Instant now) {
        List<NotificationRequested> requests = new ArrayList<>();
        for (int from = 0, part = 0; from < recipients.size(); from += NotificationRequested.MAX_RECIPIENTS, part++) {
            List<UserId> slice = recipients.subList(from,
                    Math.min(recipients.size(), from + NotificationRequested.MAX_RECIPIENTS));
            requests.add(new NotificationRequested(
                    NotificationRequested.notificationIdOf(sourceEventId, template, part), sourceEventId, issue.id(),
                    issue.buildingId(), issue.version(), slice, template, params, priority, now));
        }
        return List.copyOf(requests);
    }

    private static Optional<String> label(String areaLabel) {
        if (areaLabel == null || areaLabel.isBlank() || areaLabel.codePointCount(0, areaLabel.length()) > LABEL_MAX
                || areaLabel.codePoints().anyMatch(Character::isISOControl)) {
            return Optional.empty();
        }
        return Optional.of(areaLabel);
    }

    private static Map<String, String> params(String... pairs) {
        Map<String, String> params = new LinkedHashMap<>();
        for (int i = 0; i < pairs.length; i += 2) {
            params.put(pairs[i], pairs[i + 1]);
        }
        return params;
    }

    private static Map<String, String> with(Map<String, String> params, String key, String value) {
        Map<String, String> copy = new LinkedHashMap<>(params);
        copy.put(key, value);
        return copy;
    }
}
