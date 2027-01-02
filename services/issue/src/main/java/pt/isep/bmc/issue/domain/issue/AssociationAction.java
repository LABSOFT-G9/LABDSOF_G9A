package pt.isep.bmc.issue.domain.issue;

import java.util.Arrays;
import java.util.Optional;

/** What an administrator decides about two issues that may be the same fault (US-05). */
public enum AssociationAction {
    /** They are the same fault: link them. */
    CONFIRM("confirm"),
    /** They are different faults: stop suggesting the pair. */
    REJECT("reject"),
    /** Take back the confirmation or the rejection: nothing is decided about the pair any more. */
    UNDO("undo");

    private final String value;

    AssociationAction(String value) {
        this.value = value;
    }

    public String value() {
        return value;
    }

    public static Optional<AssociationAction> fromValue(String value) {
        return Arrays.stream(values()).filter(action -> action.value.equals(value)).findFirst();
    }
}
