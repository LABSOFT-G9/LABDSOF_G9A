package pt.isep.bmc.dispatch.domain.intervention;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Objects;
import java.util.Optional;
import java.util.regex.Pattern;
import pt.isep.bmc.dispatch.domain.shared.BusinessRuleException;
import pt.isep.bmc.dispatch.domain.shared.FieldViolation;
import pt.isep.bmc.dispatch.domain.shared.UserId;
import pt.isep.bmc.dispatch.domain.shared.ValidationException;

/**
 * Recording the basic cost of an intervention (US-11): the assigned
 * contractor proposes it, an administrator of the building confirms or
 * corrects it with a reason. It approves no expense, moves no state and is
 * never needed to report, validate, close or reopen anything.
 *
 * <p>The checks run in the order of every other command: who ({@code 404},
 * checked by the caller), the fields ({@code 400}), then the intervention's
 * state and version ({@code 409}), then whether the contractor may still
 * propose ({@code 422}).
 */
public final class InterventionCosts {

    public static final int SOURCE_MAX = 120;
    public static final int REASON_MAX = 500;
    private static final BigDecimal MAX = new BigDecimal("999999.99");

    /** Text, so no JSON number is rounded; exactly two decimals. */
    private static final Pattern DECIMAL = Pattern.compile("-?[0-9]{1,12}\\.[0-9]{2}");

    private InterventionCosts() {
    }

    /**
     * Amount (a decimal string from {@code 0.00} to {@code 999999.99}),
     * currency ({@code EUR}) and source (1–120 characters) are all required;
     * an administrator also gives a reason (1–500 characters).
     */
    public static CostRequest validate(
            String amount, String currency, String source, String reason, boolean byAdministrator) {
        List<FieldViolation> violations = new ArrayList<>();
        Optional<BigDecimal> value = amount(amount, violations);
        if (currency == null || currency.isBlank()) {
            violations.add(new FieldViolation("currency", "required"));
        } else if (!Money.EUR.equals(currency)) {
            violations.add(new FieldViolation("currency", "unsupported"));
        }
        Optional<String> from = ProposalFields.text(source, "source", 1, SOURCE_MAX, violations);
        Optional<String> why = byAdministrator
                ? ProposalFields.text(reason, "reason", 1, REASON_MAX, violations)
                : Optional.empty();
        if (!violations.isEmpty()) {
            throw new ValidationException(violations);
        }
        return new CostRequest(value.orElseThrow(), currency, from.orElseThrow(), why);
    }

    private static Optional<BigDecimal> amount(String raw, List<FieldViolation> violations) {
        String problem = null;
        BigDecimal value = null;
        if (raw == null || raw.isBlank()) {
            problem = "required";
        } else if (!DECIMAL.matcher(raw).matches()) {
            problem = "invalid_format";
        } else {
            value = new BigDecimal(raw);
            if (raw.startsWith("-")) {
                problem = "negative";
            } else if (value.compareTo(MAX) > 0) {
                problem = "out_of_range";
            }
        }
        if (problem != null) {
            violations.add(new FieldViolation("amount", problem));
            return Optional.empty();
        }
        return Optional.of(value);
    }

    /**
     * @param latest the intervention's current cost, empty while unknown
     * @throws BusinessRuleException {@code COST_ALREADY_CONFIRMED} when a contractor proposes after an
     *                               administrator confirmed: a proposal never replaces a confirmed cost
     */
    public static CostOutcome record(
            Intervention intervention, CostRequest request, Optional<CostRecord> latest, boolean byAdministrator,
            UserId by, long expectedVersion, Instant now) {
        Intervention saved = intervention.recordCost(expectedVersion, now);
        if (!byAdministrator && latest.filter(l -> l.action().isConfirmed()).isPresent()) {
            throw BusinessRuleException.costAlreadyConfirmed();
        }
        CostAction action = !byAdministrator
                ? CostAction.PROPOSED
                : latest.filter(l -> l.amount().compareTo(request.amount()) != 0).isPresent()
                        ? CostAction.CORRECTED
                        : CostAction.CONFIRMED;
        return new CostOutcome(saved, new CostRecord(intervention.id(), latest.map(l -> l.number() + 1).orElse(1),
                request.amount(), request.currency(), request.source(), action, request.reason(), by, now,
                saved.version()));
    }

    public record CostRequest(BigDecimal amount, String currency, String source, Optional<String> reason) {

        public CostRequest {
            Objects.requireNonNull(amount, "amount");
            Objects.requireNonNull(currency, "currency");
            Objects.requireNonNull(source, "source");
            Objects.requireNonNull(reason, "reason");
        }

        @Override
        public String toString() {
            return "CostRequest[]";
        }
    }

    public record CostOutcome(Intervention intervention, CostRecord cost) {
    }
}
