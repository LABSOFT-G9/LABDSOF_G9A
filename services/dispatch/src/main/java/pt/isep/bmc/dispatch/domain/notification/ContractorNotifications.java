package pt.isep.bmc.dispatch.domain.notification;

import java.util.EnumSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.function.Supplier;
import pt.isep.bmc.dispatch.domain.event.DomainEvent;
import pt.isep.bmc.dispatch.domain.event.InterventionApproved;
import pt.isep.bmc.dispatch.domain.event.InterventionCancellationPending;
import pt.isep.bmc.dispatch.domain.event.InterventionCancelled;
import pt.isep.bmc.dispatch.domain.event.InterventionTermsChanged;
import pt.isep.bmc.dispatch.domain.event.NotificationRequested;
import pt.isep.bmc.dispatch.domain.event.ReworkRequested;
import pt.isep.bmc.dispatch.domain.intervention.Intervention;
import pt.isep.bmc.dispatch.domain.intervention.InterventionState;
import pt.isep.bmc.dispatch.domain.shared.UserId;

/**
 * Which {@code NotificationRequested} a Dispatch event leads to for the
 * contractor (US-10-03; ADR-007). Issue tells residents and administrators;
 * Dispatch tells the contractor, whom only it knows.
 *
 * <table>
 *   <caption>Contractor notifications by event</caption>
 *   <tr><th>Event</th><th>Template</th><th>When</th></tr>
 *   <tr><td>{@code InterventionApproved}</td><td>{@code contractor.request_sent}</td>
 *       <td>always: the approved version was sent to them</td></tr>
 *   <tr><td>{@code InterventionTermsChanged}</td><td>{@code contractor.terms_changed}</td>
 *       <td>the event names the contractor (their request was withdrawn, or their counterproposal
 *       superseded)</td></tr>
 *   <tr><td>{@code InterventionCancellationPending} or {@code InterventionCancelled}</td>
 *       <td>{@code contractor.booking_cancelled} for a booked visit, {@code contractor.request_cancelled}
 *       otherwise</td>
 *       <td>the contractor had been contacted, and only at the start of the cancellation</td></tr>
 *   <tr><td>{@code ReworkRequested}</td><td>{@code contractor.rework_requested}</td><td>always</td></tr>
 * </table>
 *
 * <p>Every other event, and the contractor's own actions, tell the contractor
 * nothing. A contractor without a login ({@code userId}) cannot be told.
 * The params hold the intervention ID and, for a new request, the area
 * label: never the scope, terms, costs or a note.
 */
public final class ContractorNotifications {

    public static final String REQUEST_SENT = "contractor.request_sent";
    public static final String TERMS_CHANGED = "contractor.terms_changed";
    public static final String REQUEST_CANCELLED = "contractor.request_cancelled";
    public static final String BOOKING_CANCELLED = "contractor.booking_cancelled";
    public static final String REWORK_REQUESTED = "contractor.rework_requested";

    static final String NORMAL = "normal";
    /** Notification's {@code ParamKind.LABEL}: one line, at most 120 code points. A longer label is left out. */
    static final int LABEL_MAX = 120;

    /** States with a visit in the calendar: cancelling them cancels the visit. */
    private static final Set<InterventionState> VISIT_BOOKED =
            EnumSet.of(InterventionState.BOOKED, InterventionState.IN_PROGRESS);

    private ContractorNotifications() {
    }

    /**
     * @param event         the event just written to the outbox
     * @param sourceEventId the event's outbox ID
     * @param before        the intervention before the change
     * @param contractor    the contractor's login, read only when the event does not carry it
     * @param areaLabel     the issue's area; {@code null} when the caller does not have it
     */
    public static Optional<NotificationRequested> forEvent(
            DomainEvent event, String sourceEventId, Intervention before, Supplier<Optional<UserId>> contractor,
            String areaLabel) {
        Objects.requireNonNull(event, "event");
        Objects.requireNonNull(before, "before");
        return switch (event) {
            case InterventionApproved e -> {
                Map<String, String> params = ids(event);
                label(areaLabel).ifPresent(label -> params.put("areaLabel", label));
                yield Optional.of(request(event, sourceEventId, e.contractorUserId(), REQUEST_SENT, params));
            }
            case InterventionTermsChanged e -> e.contractorUserId()
                    .map(user -> request(event, sourceEventId, user, TERMS_CHANGED, ids(event)));
            case InterventionCancellationPending e -> cancellation(event, sourceEventId, before, contractor);
            case InterventionCancelled e -> cancellation(event, sourceEventId, before, contractor);
            case ReworkRequested e -> contractor.get()
                    .map(user -> request(event, sourceEventId, user, REWORK_REQUESTED, ids(event)));
            default -> Optional.empty();
        };
    }

    /**
     * Told once, when the cancellation starts: the {@code InterventionCancelled} that ends a pending cancellation
     * tells nothing new. A contractor never contacted (a draft) knows of no request to cancel.
     */
    private static Optional<NotificationRequested> cancellation(
            DomainEvent event, String sourceEventId, Intervention before, Supplier<Optional<UserId>> contractor) {
        if (before.state() == InterventionState.CANCELLATION_PENDING || !before.contractorContacted()) {
            return Optional.empty();
        }
        String template = VISIT_BOOKED.contains(before.state()) ? BOOKING_CANCELLED : REQUEST_CANCELLED;
        return contractor.get().map(user -> request(event, sourceEventId, user, template, ids(event)));
    }

    private static NotificationRequested request(
            DomainEvent event, String sourceEventId, UserId recipient, String template, Map<String, String> params) {
        return new NotificationRequested(NotificationRequested.notificationIdOf(sourceEventId, template),
                sourceEventId, event.aggregateId(), event.aggregateVersion(), event.buildingId(), List.of(recipient),
                template, params, NORMAL, event.occurredAt());
    }

    private static Map<String, String> ids(DomainEvent event) {
        Map<String, String> params = new LinkedHashMap<>();
        params.put("interventionId", event.aggregateId().toString());
        return params;
    }

    private static Optional<String> label(String areaLabel) {
        if (areaLabel == null || areaLabel.isBlank() || areaLabel.codePointCount(0, areaLabel.length()) > LABEL_MAX
                || areaLabel.codePoints().anyMatch(Character::isISOControl)) {
            return Optional.empty();
        }
        return Optional.of(areaLabel);
    }
}
