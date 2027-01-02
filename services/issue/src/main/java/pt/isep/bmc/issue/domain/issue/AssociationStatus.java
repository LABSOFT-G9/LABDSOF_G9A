package pt.isep.bmc.issue.domain.issue;

import java.util.Arrays;

/** What is decided about a pair of issues now (US-05). A pair nobody decided about has no status. */
public enum AssociationStatus {
    LINKED("linked"),
    REJECTED("rejected");

    private final String value;

    AssociationStatus(String value) {
        this.value = value;
    }

    public String value() {
        return value;
    }

    public static AssociationStatus fromValue(String value) {
        return Arrays.stream(values()).filter(status -> status.value.equals(value)).findFirst()
                .orElseThrow(() -> new IllegalArgumentException("unknown association status: " + value));
    }
}
