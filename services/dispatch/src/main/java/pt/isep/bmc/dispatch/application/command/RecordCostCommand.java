package pt.isep.bmc.dispatch.application.command;

import java.util.Objects;
import pt.isep.bmc.dispatch.application.idempotency.IdempotencyKey;
import pt.isep.bmc.dispatch.domain.intervention.InterventionId;
import pt.isep.bmc.dispatch.domain.shared.UserId;

/** A cost as received (US-11); validated by the domain. {@code reason} only counts from an administrator. */
public record RecordCostCommand(
        UserId actor, IdempotencyKey idempotencyKey, InterventionId interventionId, long expectedVersion,
        String amount, String currency, String source, String reason) {

    public RecordCostCommand {
        Objects.requireNonNull(actor, "actor");
        Objects.requireNonNull(idempotencyKey, "idempotencyKey");
        Objects.requireNonNull(interventionId, "interventionId");
    }

    /** Never prints the amount, the source or the reason. */
    @Override
    public String toString() {
        return "RecordCostCommand[interventionId=" + interventionId + "]";
    }
}
