package pt.isep.bmc.dispatch.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.tuple;
import static pt.isep.bmc.dispatch.application.ApplicationFixtures.*;

import java.time.Duration;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import pt.isep.bmc.dispatch.application.command.BookingWorker;
import pt.isep.bmc.dispatch.application.command.CostRecorded;
import pt.isep.bmc.dispatch.application.command.RecordCostCommand;
import pt.isep.bmc.dispatch.application.command.RecordCostService;
import pt.isep.bmc.dispatch.application.error.IdempotencyKeyReusedException;
import pt.isep.bmc.dispatch.application.idempotency.IdempotencyKey;
import pt.isep.bmc.dispatch.domain.intervention.CostAction;
import pt.isep.bmc.dispatch.domain.intervention.CostRecord;
import pt.isep.bmc.dispatch.domain.intervention.InterventionState;
import pt.isep.bmc.dispatch.domain.shared.AccessDeniedException;
import pt.isep.bmc.dispatch.domain.shared.BusinessRuleException;
import pt.isep.bmc.dispatch.domain.shared.FieldViolation;
import pt.isep.bmc.dispatch.domain.shared.InvalidTransitionException;
import pt.isep.bmc.dispatch.domain.shared.UserId;
import pt.isep.bmc.dispatch.domain.shared.ValidationException;
import pt.isep.bmc.dispatch.domain.shared.VersionConflictException;

/** US-11: the contractor proposes the cost, an administrator confirms or corrects it, and every value is kept. */
class RecordCostServiceTest {

    AgreementFixtures f = new AgreementFixtures();
    RecordCostService service;

    @BeforeEach
    void booked() {
        f.sent();
        f.responses.respond(f.accept("accept", 2, 1));
        new BookingWorker(f.ports, f.ports, f.ports, new FakeCalendar(), f.ports, f.ports, f.clock).runDue();
        f.clock.advance(Duration.ofHours(1));
        service = new RecordCostService(f.ports, f.ports, f.ports, f.ports, f.ports, f.ports, f.clock);
        assertThat(f.stored().version()).isEqualTo(4);
    }

    RecordCostCommand cost(UserId actor, String key, long version, String amount, String reason) {
        return new RecordCostCommand(actor, new IdempotencyKey(key), f.interventionId, version, amount, "EUR",
                "Invoice 12", reason);
    }

    RecordCostCommand proposal(String key, long version, String amount) {
        return cost(CONTRACTOR_LOGIN, key, version, amount, null);
    }

    RecordCostCommand confirmation(String key, long version, String amount) {
        return cost(ADMIN_A, key, version, amount, "Checked against the invoice.");
    }

    @Test
    void aProposalIsConfirmedThenCorrectedAndEveryValueIsKept() {
        int events = f.ports.outbox.size();

        assertThat(service.record(proposal("p1", 4, "123.45")))
                .isEqualTo(new CostRecorded(f.interventionId, 5, 1, CostAction.PROPOSED, false));
        assertThat(service.record(confirmation("a1", 5, "123.45")).action()).isEqualTo(CostAction.CONFIRMED);
        assertThat(service.record(confirmation("a2", 6, "99.00")).action()).isEqualTo(CostAction.CORRECTED);

        assertThat(f.ports.costs).extracting(CostRecord::number, c -> c.amount().toPlainString(), CostRecord::action,
                        CostRecord::recordedBy, c -> c.reason().orElse(null))
                .containsExactly(
                        tuple(1, "123.45", CostAction.PROPOSED, CONTRACTOR_LOGIN, null),
                        tuple(2, "123.45", CostAction.CONFIRMED, ADMIN_A,
                                "Checked against the invoice."),
                        tuple(3, "99.00", CostAction.CORRECTED, ADMIN_A,
                                "Checked against the invoice."));
        assertThat(f.stored().state()).as("a cost moves no state").isEqualTo(InterventionState.BOOKED);
        assertThat(f.ports.outbox).as("a cost never leaves Dispatch").hasSize(events);
    }

    @Test
    void zeroIsACostAndNotAMissingOne() {
        assertThat(f.ports.findLatestCost(f.interventionId)).isEmpty();

        service.record(confirmation("a1", 4, "0.00"));

        assertThat(f.ports.findLatestCost(f.interventionId)).hasValueSatisfying(c -> {
            assertThat(c.amount()).isEqualTo("0.00");
            assertThat(c.action()).isEqualTo(CostAction.CONFIRMED);
        });
    }

    @Test
    void theContractorMayChangeAProposalButNotAConfirmedCost() {
        service.record(proposal("p1", 4, "10.00"));
        assertThat(service.record(proposal("p2", 5, "12.00")).action()).isEqualTo(CostAction.PROPOSED);
        service.record(confirmation("a1", 6, "12.00"));

        assertThatThrownBy(() -> service.record(proposal("p3", 7, "20.00")))
                .isInstanceOfSatisfying(BusinessRuleException.class,
                        e -> assertThat(e.code()).isEqualTo("COST_ALREADY_CONFIRMED"));
        assertThat(f.ports.costs).hasSize(3);
        assertThat(f.stored().version()).isEqualTo(7);
    }

    @ParameterizedTest
    @CsvSource(nullValues = "null", value = {
        "null, required", "' ', required", "-1.00, negative", "-0.00, negative", "1000000.00, out_of_range",
        "12, invalid_format", "12.5, invalid_format", "12.345, invalid_format", "'12,50', invalid_format",
        "1e3, invalid_format", "NaN, invalid_format", "abc, invalid_format"})
    void anInvalidAmountSavesNothing(String amount, String reason) {
        assertThatThrownBy(() -> service.record(proposal("p1", 4, amount)))
                .isInstanceOfSatisfying(ValidationException.class, e -> assertThat(e.violations())
                        .containsExactly(new FieldViolation("amount", reason)));
        assertThat(f.ports.costs).isEmpty();
        assertThat(f.ports.keys.keySet()).noneMatch(k -> k.toString().contains(RecordCostService.OPERATION));
        assertThat(f.stored().version()).isEqualTo(4);
    }

    @ParameterizedTest
    @ValueSource(strings = {"0.00", "123.45", "999999.99"})
    void theLimitsAreAccepted(String amount) {
        service.record(proposal("p1", 4, amount));
        assertThat(f.ports.costs.getFirst().amount()).isEqualTo(amount);
    }

    @Test
    void everyMissingFieldIsReportedAtOnceAndOnlyAnAdministratorNeedsAReason() {
        RecordCostCommand empty = new RecordCostCommand(ADMIN_A, new IdempotencyKey("a1"), f.interventionId, 4,
                null, null, null, null);
        assertThatThrownBy(() -> service.record(empty)).isInstanceOfSatisfying(ValidationException.class,
                e -> assertThat(e.violations()).containsExactlyInAnyOrder(new FieldViolation("amount", "required"),
                        new FieldViolation("currency", "required"), new FieldViolation("source", "required"),
                        new FieldViolation("reason", "required")));
        RecordCostCommand dollars = new RecordCostCommand(CONTRACTOR_LOGIN, new IdempotencyKey("p1"),
                f.interventionId, 4, "1.00", "USD", "x".repeat(121), null);
        assertThatThrownBy(() -> service.record(dollars)).isInstanceOfSatisfying(ValidationException.class,
                e -> assertThat(e.violations()).containsExactlyInAnyOrder(
                        new FieldViolation("currency", "unsupported"), new FieldViolation("source", "too_long")));
    }

    @Test
    void whoThenFieldsThenStateThenVersion() {
        for (UserId other : List.of(RESIDENT_A1, ADMIN_B, new UserId("another-contractor"))) {
            assertThatThrownBy(() -> service.record(cost(other, "x", 9, "bad", null))).as(other.value())
                    .isInstanceOf(AccessDeniedException.class);
        }
        assertThatThrownBy(() -> service.record(proposal("p1", 3, "1.00")))
                .isInstanceOf(VersionConflictException.class);
        AgreementFixtures draft = new AgreementFixtures();
        RecordCostService early = new RecordCostService(draft.ports, draft.ports, draft.ports, draft.ports,
                draft.ports, draft.ports, draft.clock);
        assertThatThrownBy(() -> early.record(new RecordCostCommand(ADMIN_A, new IdempotencyKey("a1"),
                draft.interventionId, 1, "1.00", "EUR", "Guess", "Too early.")))
                .isInstanceOfSatisfying(InvalidTransitionException.class,
                        e -> assertThat(e.currentState()).isEqualTo("awaiting_approval"));
        assertThat(f.ports.costs).isEmpty();
    }

    @Test
    void aRepeatedSaveReplaysItsOwnAnswerAndAnotherBodyUnderTheKeyIsRefused() {
        CostRecorded first = service.record(proposal("p1", 4, "10.00"));
        service.record(confirmation("a1", 5, "12.00"));

        assertThat(service.record(proposal("p1", 4, "10.00")))
                .isEqualTo(new CostRecorded(first.interventionId(), 5, 1, CostAction.PROPOSED, true));
        assertThat(f.ports.costs).hasSize(2);
        assertThatThrownBy(() -> service.record(proposal("p1", 4, "11.00")))
                .isInstanceOf(IdempotencyKeyReusedException.class);
    }
}
