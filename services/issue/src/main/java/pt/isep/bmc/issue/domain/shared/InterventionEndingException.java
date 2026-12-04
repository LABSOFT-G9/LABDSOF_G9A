package pt.isep.bmc.issue.domain.shared;

/**
 * An earlier intervention of the issue has not ended yet: usually Dispatch is
 * still cancelling it, or one of its events is still on the way
 * ({@code 409 INTERVENTION_ENDING}, US-09-02). A reopened issue
 * must start with no active intervention, so a new one can be approved.
 * Nothing was changed; try again once its last event has arrived.
 */
public final class InterventionEndingException extends DomainException {

    public InterventionEndingException() {
        super("INTERVENTION_ENDING", "An earlier intervention of the issue has not ended yet.");
    }
}
