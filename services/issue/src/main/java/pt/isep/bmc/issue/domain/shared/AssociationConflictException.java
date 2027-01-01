package pt.isep.bmc.issue.domain.shared;

/**
 * The decision does not fit what is already decided about the two issues
 * ({@code 409 ASSOCIATION_CONFLICT}, US-05): confirming or rejecting a pair
 * that is already linked or rejected, or undoing where nothing is decided.
 * Nothing was changed.
 */
public final class AssociationConflictException extends DomainException {

    private final String currentStatus;

    /** @param currentStatus {@code linked} or {@code rejected}, or {@code null} while nothing is decided */
    public AssociationConflictException(String currentStatus) {
        super("ASSOCIATION_CONFLICT", "The decision does not fit what is already decided about these two issues.");
        this.currentStatus = currentStatus;
    }

    public String currentStatus() {
        return currentStatus;
    }
}
