package pt.isep.bmc.dispatch.domain.intervention;

/** What a cost record did (US-11). Only the last two are an administrator's, so only they count as confirmed. */
public enum CostAction {
    /** The assigned contractor gave the cost of their work: not confirmed, and not an approved expense. */
    PROPOSED("proposed"),
    /** An administrator recorded the cost, or confirmed the amount already recorded. */
    CONFIRMED("confirmed"),
    /** An administrator replaced the amount already recorded with another one. */
    CORRECTED("corrected");

    private final String value;

    CostAction(String value) {
        this.value = value;
    }

    public String value() {
        return value;
    }

    public boolean isConfirmed() {
        return this != PROPOSED;
    }

    public static CostAction fromValue(String value) {
        for (CostAction action : values()) {
            if (action.value.equals(value)) {
                return action;
            }
        }
        throw new IllegalArgumentException("unknown cost action: " + value);
    }
}
