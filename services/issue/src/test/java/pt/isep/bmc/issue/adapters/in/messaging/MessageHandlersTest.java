package pt.isep.bmc.issue.adapters.in.messaging;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Instant;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import org.junit.jupiter.api.Test;
import pt.isep.bmc.issue.application.command.ApplyDispatchEventCommand;
import pt.isep.bmc.issue.application.command.DispatchEventResult;
import pt.isep.bmc.issue.application.command.SuggestionResult;
import pt.isep.bmc.issue.application.error.NotFoundException;
import pt.isep.bmc.issue.application.port.in.ApplyDispatchEventUseCase;
import pt.isep.bmc.issue.domain.dispatch.DispatchEventType;
import pt.isep.bmc.issue.domain.dispatch.InterventionState;
import pt.isep.bmc.issue.domain.shared.ValidationException;
import pt.isep.bmc.messaging.CloudEvent;
import pt.isep.bmc.messaging.inbox.RejectEventException;
import tools.jackson.databind.json.JsonMapper;

/**
 * EN-02-02: what Issue's handlers on {@code issue.inbox} tell the messaging
 * starter. A {@link RejectEventException} sends the message to the dead-letter
 * queue at once; any other exception rolls back and returns it to the queue;
 * no exception acknowledges it.
 */
class MessageHandlersTest {

    static final JsonMapper JSON = JsonMapper.builder().build();
    static final String ISSUE = "0199f2a0-0000-7000-8000-0000000e1001";
    static final String INTERVENTION = "0199f2a0-0000-7000-8000-0000000d0001";
    static final String BUILDING = "0199f2a0-0000-7000-8000-00000000b001";

    static CloudEvent dispatchEvent(String type, String data) {
        return new CloudEvent("0199f2a0-0000-7000-8000-0000000f0001", type, "dispatch", INTERVENTION,
                Instant.parse("2026-11-30T10:00:00.123Z"), 1, 3, BUILDING, "corr-d-1", null, JSON.readTree(data));
    }

    static final String STARTED = "{\"issueId\": \"" + ISSUE + "\", \"interventionState\": \"in_progress\"}";

    /** Answers {@code result} and keeps what it was asked. */
    static final class FakeDispatch implements ApplyDispatchEventUseCase {
        final List<ApplyDispatchEventCommand> applied = new ArrayList<>();
        DispatchEventResult result = DispatchEventResult.APPLIED;

        @Override
        public DispatchEventResult apply(ApplyDispatchEventCommand command) {
            applied.add(command);
            return result;
        }
    }

    @Test
    void aDispatchEventReachesTheUseCaseAsDispatchEventsReadsTheEnvelope() {
        FakeDispatch dispatch = new FakeDispatch();
        new DispatchEventHandler(DispatchEventType.INTERVENTION_STARTED, dispatch)
                .handle(dispatchEvent("InterventionStarted", STARTED));

        var command = dispatch.applied.getFirst();
        assertThat(command.correlationId()).isEqualTo("corr-d-1");
        assertThat(command.event().eventId()).isEqualTo("0199f2a0-0000-7000-8000-0000000f0001");
        assertThat(command.event().type()).isEqualTo(DispatchEventType.INTERVENTION_STARTED);
        assertThat(command.event().aggregateVersion()).isEqualTo(3);
        assertThat(command.event().interventionState()).isEqualTo(InterventionState.IN_PROGRESS);
        assertThat(command.event().occurredAt()).isEqualTo(Instant.parse("2026-11-30T10:00:00.123Z"));
    }

    @Test
    void everyResultButRetryLaterIsAcknowledged() {
        FakeDispatch dispatch = new FakeDispatch();
        DispatchEventHandler handler = new DispatchEventHandler(DispatchEventType.INTERVENTION_STARTED, dispatch);
        for (DispatchEventResult result : List.of(DispatchEventResult.APPLIED, DispatchEventResult.HISTORY_ONLY,
                DispatchEventResult.FAILED, DispatchEventResult.DUPLICATE)) {
            dispatch.result = result;
            handler.handle(dispatchEvent("InterventionStarted", STARTED));
        }

        dispatch.result = DispatchEventResult.RETRY_LATER;
        // Not a rejection: the message goes back to the queue.
        assertThatThrownBy(() -> handler.handle(dispatchEvent("InterventionStarted", STARTED)))
                .isInstanceOf(RuntimeException.class).isNotInstanceOf(RejectEventException.class);
    }

    @Test
    void aDispatchMessageIssueCannotReadIsRejectedNamingTheFieldsOnly() {
        FakeDispatch dispatch = new FakeDispatch();
        DispatchEventHandler handler = new DispatchEventHandler(DispatchEventType.CONTRACTOR_RESPONDED, dispatch);

        assertThatThrownBy(() -> handler.handle(dispatchEvent("ContractorResponded",
                "{\"issueId\": \"" + ISSUE + "\", \"interventionState\": \"secret-state\", \"decision\": \"maybe\"}")))
                .isInstanceOf(RejectEventException.class)
                .hasMessage("invalid fields: data.interventionState unknown_value, data.decision unknown_value");
        assertThat(dispatch.applied).isEmpty();
    }

    @Test
    void aSuggestionThatBreaksTheContractOrNamesNoIssueIsRejected() {
        CloudEvent suggestion = TriageSuggestionsTest.event(
                "{\"issueId\": \"" + ISSUE + "\", \"issueVersion\": 1, \"origin\": \"ai\"}");

        assertThatThrownBy(() -> new TriageSuggestedHandler(command -> {
            throw ValidationException.of("category", "required");
        }).handle(suggestion)).isInstanceOf(RejectEventException.class).hasMessage("invalid fields: category required");
        assertThatThrownBy(() -> new TriageSuggestedHandler(command -> {
            throw new NotFoundException();
        }).handle(suggestion)).isInstanceOf(RejectEventException.class).hasMessage("the issue does not exist");
        // Recorded, late or a duplicate: acknowledged.
        for (SuggestionResult result : SuggestionResult.values()) {
            new TriageSuggestedHandler(command -> result).handle(suggestion);
        }
    }

    @Test
    void eachDispatchTypeHasItsOwnHandler() {
        assertThat(Arrays.stream(DispatchEventType.values())
                .map(type -> new DispatchEventHandler(type, new FakeDispatch()).eventType()))
                .doesNotHaveDuplicates()
                .containsExactlyInAnyOrder("InterventionApproved", "ContractorResponded", "InterventionDeclined",
                        "InterventionTermsChanged", "BookingConfirmed", "BookingStateChanged", "InterventionStarted",
                        "CompletionReported", "ReworkRequested", "InterventionCancellationPending",
                        "InterventionCancelled");
    }
}
