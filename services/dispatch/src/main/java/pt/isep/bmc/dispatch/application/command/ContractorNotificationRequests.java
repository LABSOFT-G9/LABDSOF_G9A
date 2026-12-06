package pt.isep.bmc.dispatch.application.command;

import java.util.Objects;
import pt.isep.bmc.dispatch.application.port.out.ContractorCatalogue;
import pt.isep.bmc.dispatch.application.port.out.EventOutbox;
import pt.isep.bmc.dispatch.application.port.out.IdGenerator;
import pt.isep.bmc.dispatch.application.port.out.OutboxEvent;
import pt.isep.bmc.dispatch.domain.contractor.Contractor;
import pt.isep.bmc.dispatch.domain.intervention.Intervention;
import pt.isep.bmc.dispatch.domain.notification.ContractorNotifications;

/**
 * Writes the contractor's {@code NotificationRequested} an event leads to
 * (US-10-03), in the caller's transaction and next to the event itself, so a
 * change and its notification are committed together and a notification
 * never undoes a change: Notification reads it later, from the broker.
 */
final class ContractorNotificationRequests {

    private final ContractorCatalogue catalogue;
    private final EventOutbox outbox;
    private final IdGenerator ids;

    ContractorNotificationRequests(ContractorCatalogue catalogue, EventOutbox outbox, IdGenerator ids) {
        this.catalogue = Objects.requireNonNull(catalogue, "catalogue");
        this.outbox = Objects.requireNonNull(outbox, "outbox");
        this.ids = Objects.requireNonNull(ids, "ids");
    }

    /**
     * After an event was written to the outbox.
     *
     * @param written   the event's outbox row: its ID is the source event ID
     * @param before    the intervention before the change
     * @param areaLabel the issue's area; {@code null} when the caller does not have it
     */
    void after(OutboxEvent written, Intervention before, String areaLabel) {
        ContractorNotifications.forEvent(written.event(), written.eventId().toString(), before,
                        () -> catalogue.find(before.contractorId()).flatMap(Contractor::userId), areaLabel)
                .ifPresent(request -> outbox.append(new OutboxEvent(ids.newId(), request, written.correlationId())));
    }
}
