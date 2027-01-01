package pt.isep.bmc.dispatch.application.query;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.Optional;
import pt.isep.bmc.dispatch.domain.intervention.CostAction;

/**
 * One saved value of the intervention's cost as an administrator sees it
 * (US-11). The contractor sees the same without the administrator's reason.
 */
public record CostView(
        int number,
        BigDecimal amount,
        String currency,
        String source,
        CostAction action,
        Optional<String> reason,
        Instant recordedAt) {

    /** The contractor's view: no reason of the administrator's. */
    public CostView forContractor() {
        return new CostView(number, amount, currency, source, action, Optional.empty(), recordedAt);
    }

    @Override
    public String toString() {
        return "CostView[number=" + number + "]";
    }
}
