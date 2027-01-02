package pt.isep.bmc.dispatch.domain.intervention;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.Objects;
import java.util.Optional;
import pt.isep.bmc.dispatch.domain.shared.UserId;

/**
 * One saved value of an intervention's cost (US-11). Never changed: a
 * correction is the next record, so the history shows who gave which value,
 * when and why. The last record is the current cost; no record means the cost
 * is unknown, which is not {@code 0.00}.
 *
 * @param number              1 for the intervention's first record
 * @param amount              0.00 to 999,999.99, two decimals
 * @param source              where the value comes from, such as an invoice
 * @param reason              an administrator's reason; empty for a contractor's proposal
 * @param interventionVersion the intervention's version after the save
 */
public record CostRecord(
        InterventionId interventionId,
        int number,
        BigDecimal amount,
        String currency,
        String source,
        CostAction action,
        Optional<String> reason,
        UserId recordedBy,
        Instant recordedAt,
        long interventionVersion) {

    public CostRecord {
        Objects.requireNonNull(interventionId, "interventionId");
        Objects.requireNonNull(amount, "amount");
        Objects.requireNonNull(currency, "currency");
        Objects.requireNonNull(source, "source");
        Objects.requireNonNull(action, "action");
        Objects.requireNonNull(reason, "reason");
        Objects.requireNonNull(recordedBy, "recordedBy");
        Objects.requireNonNull(recordedAt, "recordedAt");
        if (amount.signum() < 0 || amount.scale() > 2) {
            throw new IllegalArgumentException("a cost is not negative and has at most two decimals");
        }
        amount = amount.setScale(2);
        if (action.isConfirmed() != reason.isPresent()) {
            throw new IllegalArgumentException("an administrator's record has a reason, and only theirs");
        }
    }

    /** Never prints the amount, the source or the reason. */
    @Override
    public String toString() {
        return "CostRecord[interventionId=" + interventionId + ", number=" + number + "]";
    }
}
