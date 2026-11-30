package pt.isep.bmc.issue.application.command;

import java.time.Instant;
import java.util.List;
import java.util.Objects;
import java.util.Optional;
import java.util.function.Supplier;
import pt.isep.bmc.issue.application.port.out.EventOutbox;
import pt.isep.bmc.issue.application.port.out.IdGenerator;
import pt.isep.bmc.issue.application.port.out.MembershipRepository;
import pt.isep.bmc.issue.application.port.out.OutboxEvent;
import pt.isep.bmc.issue.application.port.out.ReportRepository;
import pt.isep.bmc.issue.application.port.out.SubscriptionRepository;
import pt.isep.bmc.issue.domain.dispatch.DispatchEventRecord;
import pt.isep.bmc.issue.domain.dispatch.InterventionState;
import pt.isep.bmc.issue.domain.event.NotificationRequested;
import pt.isep.bmc.issue.domain.issue.Issue;
import pt.isep.bmc.issue.domain.membership.UserId;
import pt.isep.bmc.issue.domain.notification.Audience;
import pt.isep.bmc.issue.domain.notification.IssueNotifications;
import pt.isep.bmc.issue.domain.report.Report;

/**
 * Writes the {@code NotificationRequested} rows an event leads to (US-10-03),
 * in the caller's transaction and next to the event itself, so a change and
 * its notifications are committed together and a notification never undoes a
 * change: Notification reads them later, from the broker. The recipients are
 * read here, at that moment, under the issue's lock the caller holds.
 */
public final class NotificationRequests {

    private final MembershipRepository memberships;
    private final ReportRepository reports;
    private final SubscriptionRepository subscriptions;
    private final EventOutbox outbox;
    private final IdGenerator ids;

    public NotificationRequests(
            MembershipRepository memberships,
            ReportRepository reports,
            SubscriptionRepository subscriptions,
            EventOutbox outbox,
            IdGenerator ids) {
        this.memberships = memberships;
        this.reports = reports;
        this.subscriptions = subscriptions;
        this.outbox = outbox;
        this.ids = ids;
    }

    /**
     * After one of Issue's own events was written to the outbox.
     *
     * @param written   the event's outbox row: its ID is the source event ID
     * @param issue     the issue after the change
     * @param actor     who made the change
     * @param areaLabel the issue's area; {@code null} when the event does not need it
     */
    public void afterIssueEvent(
            OutboxEvent written, Issue issue, UserId actor, String areaLabel, Instant now) {
        Objects.requireNonNull(written, "written");
        append(IssueNotifications.forIssueEvent(written.event(), written.eventId().toString(), issue, actor, areaLabel,
                audience(issue, now), now), written.correlationId());
    }

    /**
     * After a Dispatch event was recorded.
     *
     * @param previous the intervention's state before the event, when Issue knew it
     * @param issue    the issue after the event
     */
    public void afterDispatchEvent(
            DispatchEventRecord record, Optional<InterventionState> previous, Issue issue, String correlationId,
            Instant now) {
        append(IssueNotifications.forDispatchEvent(record, previous, issue, audience(issue, now), now),
                correlationId);
    }

    private Supplier<Audience> audience(Issue issue, Instant now) {
        return () -> Audience.of(issue, memberships.findByBuilding(issue.buildingId()),
                reports.findByIssue(issue.id()).stream().map(Report::authorUserId).toList(),
                subscriptions.findByIssue(issue.id()), now);
    }

    private void append(List<NotificationRequested> requests, String correlationId) {
        for (NotificationRequested request : requests) {
            outbox.append(new OutboxEvent(ids.newId(), request, correlationId));
        }
    }
}
