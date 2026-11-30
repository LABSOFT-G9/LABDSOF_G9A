package pt.isep.bmc.issue.domain.shared;

/**
 * An earlier intervention of the issue has not ended yet: Dispatch is still
 * cancelling it ({@code 409 INTERVENTION_ENDING}, US-09-02). A reopened issue
 * must start with no active intervention, so a new one can be approved.
 * Nothing was changed; try again once the cancellation has arrived.
 */
public final class InterventionEndingException extends DomainException {

    public InterventionEndingException() {
        super("INTERVENTION_ENDING", "An earlier intervention of the issue is still being cancelled.");
    }
}
