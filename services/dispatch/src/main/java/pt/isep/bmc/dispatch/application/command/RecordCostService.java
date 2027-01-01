package pt.isep.bmc.dispatch.application.command;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import pt.isep.bmc.dispatch.application.idempotency.IdempotentExecutor;
import pt.isep.bmc.dispatch.application.port.in.RecordCostUseCase;
import pt.isep.bmc.dispatch.application.port.out.ContractorCatalogue;
import pt.isep.bmc.dispatch.application.port.out.CostRepository;
import pt.isep.bmc.dispatch.application.port.out.IdempotencyRecord;
import pt.isep.bmc.dispatch.application.port.out.IdempotencyScope;
import pt.isep.bmc.dispatch.application.port.out.IdempotencyStore;
import pt.isep.bmc.dispatch.application.port.out.InterventionRepository;
import pt.isep.bmc.dispatch.application.port.out.MembershipProjectionRepository;
import pt.isep.bmc.dispatch.application.port.out.TransactionRunner;
import pt.isep.bmc.dispatch.domain.intervention.CostRecord;
import pt.isep.bmc.dispatch.domain.intervention.Intervention;
import pt.isep.bmc.dispatch.domain.intervention.InterventionAgreement;
import pt.isep.bmc.dispatch.domain.intervention.InterventionCosts;
import pt.isep.bmc.dispatch.domain.intervention.InterventionCosts.CostOutcome;
import pt.isep.bmc.dispatch.domain.intervention.InterventionCosts.CostRequest;
import pt.isep.bmc.dispatch.domain.intervention.InterventionId;
import pt.isep.bmc.dispatch.domain.projection.AdministratorAccess;
import pt.isep.bmc.dispatch.domain.shared.AccessDeniedException;
import pt.isep.bmc.dispatch.domain.shared.UserId;

/**
 * Records an intervention's cost (US-11), with {@code If-Match} and an
 * idempotency key. It writes no event: the intervention's state does not
 * change, and a cost never leaves Dispatch.
 *
 * <p>Locks only the intervention, which every other command locks after the issue, so
 * it cannot deadlock with them. The issue is not read: a cost that becomes
 * known after the issue was closed can still be recorded.
 */
public final class RecordCostService implements RecordCostUseCase {

    public static final String OPERATION = "PUT /interventions/{id}/cost";
    static final Duration KEY_RETENTION = Duration.ofHours(24);
    private static final int OK = 200;

    private final MembershipProjectionRepository memberships;
    private final ContractorCatalogue catalogue;
    private final InterventionRepository interventions;
    private final CostRepository costs;
    private final IdempotencyStore idempotency;
    private final IdempotentExecutor idempotent;
    private final Clock clock;

    public RecordCostService(
            TransactionRunner transactions,
            MembershipProjectionRepository memberships,
            ContractorCatalogue catalogue,
            InterventionRepository interventions,
            CostRepository costs,
            IdempotencyStore idempotency,
            Clock clock) {
        this.memberships = memberships;
        this.catalogue = catalogue;
        this.interventions = interventions;
        this.costs = costs;
        this.idempotency = idempotency;
        this.idempotent = new IdempotentExecutor(transactions, idempotency);
        this.clock = clock;
    }

    @Override
    public CostRecorded record(RecordCostCommand command) {
        Instant now = clock.instant().truncatedTo(ChronoUnit.MILLIS);
        InterventionId id = command.interventionId();
        String hash = IdempotentExecutor.fingerprint(id, command.expectedVersion(), command.amount(),
                command.currency(), command.source(), command.reason());
        IdempotencyScope scope = new IdempotencyScope(command.actor(), OPERATION, command.idempotencyKey());
        return idempotent.execute(scope, hash, now, () -> {
            idempotency.record(new IdempotencyRecord(scope, hash, OK, id.value(), command.expectedVersion() + 1, now,
                    now.plus(KEY_RETENTION)));
            boolean byAdministrator = isAdministrator(command.actor(), find(id));
            CostRequest request = InterventionCosts.validate(command.amount(), command.currency(), command.source(),
                    command.reason(), byAdministrator);
            Intervention current = interventions.findForUpdate(id).orElseThrow(AccessDeniedException::new);
            CostOutcome outcome = InterventionCosts.record(current, request, costs.findLatestCost(id),
                    byAdministrator, command.actor(), command.expectedVersion(), now);
            interventions.update(outcome.intervention());
            costs.add(outcome.cost());
            return result(outcome.cost(), false);
        }, stored -> {
            isAdministrator(command.actor(), find(id));
            return result(costs.findCostAt(id, stored.resourceVersion()).orElseThrow(
                    () -> new IllegalStateException("a stored key without its cost record")), true);
        });
    }

    private static CostRecorded result(CostRecord cost, boolean replayed) {
        return new CostRecorded(cost.interventionId(), cost.interventionVersion(), cost.number(), cost.action(),
                replayed);
    }

    /** False for the assigned contractor, true for an administrator of the building; anyone else gets {@code 404}. */
    private boolean isAdministrator(UserId actor, Intervention intervention) {
        try {
            InterventionAgreement.requireAssignedContractor(actor, intervention,
                    catalogue.find(intervention.contractorId()));
            return false;
        } catch (AccessDeniedException notTheContractor) {
            AdministratorAccess.of(actor, memberships.findByUser(actor), clock.instant())
                    .requireAdministers(intervention.buildingId());
            return true;
        }
    }

    private Intervention find(InterventionId id) {
        return interventions.find(id).orElseThrow(AccessDeniedException::new);
    }
}
