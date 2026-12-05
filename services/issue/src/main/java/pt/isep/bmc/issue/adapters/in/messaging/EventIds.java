package pt.isep.bmc.issue.adapters.in.messaging;

import java.util.List;
import java.util.Optional;
import java.util.UUID;
import pt.isep.bmc.issue.domain.shared.FieldViolation;

/** Reads the IDs in an event, for every reader on {@code issue.inbox}. */
final class EventIds {

    private EventIds() {
    }

    /**
     * {@code raw} as a UUID in canonical form, or an {@code invalid_format}
     * violation under {@code path}.
     */
    static Optional<UUID> uuid(String raw, String path, List<FieldViolation> violations) {
        try {
            UUID parsed = UUID.fromString(raw);
            // UUID.fromString accepts short groups ("1-2-3-4-5"); only the canonical form is an ID.
            if (parsed.toString().equals(raw.toLowerCase())) {
                return Optional.of(parsed);
            }
        } catch (IllegalArgumentException invalid) {
            // reported below
        }
        violations.add(new FieldViolation(path, "invalid_format"));
        return Optional.empty();
    }
}
