package pt.isep.bmc.issue.domain.issue;

/** What an administrator did to an issue's lifecycle (US-09-02). */
public enum ClosureAction {
    RESOLVED("resolved"),
    CANCELLED("cancelled"),
    REOPENED("reopened");

    private final String value;

    ClosureAction(String value) {
        this.value = value;
    }

    public String value() {
        return value;
    }

    public static ClosureAction fromValue(String value) {
        for (ClosureAction action : values()) {
            if (action.value.equals(value)) {
                return action;
            }
        }
        throw new IllegalArgumentException("unknown closure action: " + value);
    }
}
