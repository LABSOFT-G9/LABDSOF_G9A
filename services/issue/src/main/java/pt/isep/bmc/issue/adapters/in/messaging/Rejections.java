package pt.isep.bmc.issue.adapters.in.messaging;

import java.util.stream.Collectors;
import pt.isep.bmc.issue.domain.shared.ValidationException;
import pt.isep.bmc.messaging.inbox.RejectEventException;

/** Turns a message Issue cannot read into a rejection to the dead-letter queue, naming fields, never values. */
final class Rejections {

    private Rejections() {
    }

    static RejectEventException of(ValidationException e) {
        return new RejectEventException("invalid fields: " + e.violations().stream()
                .map(v -> v.field() + " " + v.reason())
                .collect(Collectors.joining(", ")));
    }
}
