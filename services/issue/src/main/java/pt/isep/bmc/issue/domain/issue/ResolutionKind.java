package pt.isep.bmc.issue.domain.issue;

import java.util.Optional;

/**
 * How an issue was resolved (technical design 3.1): {@code validated} after
 * the contractor's completion report reached the issue, or {@code manual},
 * from any open state, with a justification.
 */
public enum ResolutionKind {
    VALIDATED("validated"),
    MANUAL("manual");

    private final String value;

    ResolutionKind(String value) {
        this.value = value;
    }

    public String value() {
        return value;
    }

    public static Optional<ResolutionKind> fromValue(String value) {
        for (ResolutionKind kind : values()) {
            if (kind.value.equals(value)) {
                return Optional.of(kind);
            }
        }
        return Optional.empty();
    }
}
