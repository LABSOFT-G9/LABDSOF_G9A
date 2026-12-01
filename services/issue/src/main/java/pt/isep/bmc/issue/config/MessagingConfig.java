package pt.isep.bmc.issue.config;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import pt.isep.bmc.issue.adapters.in.messaging.DispatchEventHandler;
import pt.isep.bmc.issue.adapters.in.messaging.TriageSuggestedHandler;
import pt.isep.bmc.issue.application.port.in.ApplyDispatchEventUseCase;
import pt.isep.bmc.issue.application.port.in.RecordTriageSuggestionUseCase;
import pt.isep.bmc.issue.domain.dispatch.DispatchEventType;
import pt.isep.bmc.messaging.inbox.EventHandler;

/**
 * The handlers of {@code issue.inbox} (EN-02-02, #78): one bean per event type
 * the queue is bound to (contracts/asyncapi, {@code issueInbox};
 * infra/rabbitmq). The messaging starter's consumer finds them by type, and
 * rejects to the dead-letter queue a type with no handler.
 */
@Configuration(proxyBeanMethods = false)
class MessagingConfig {

    @Bean
    EventHandler triageSuggestedHandler(RecordTriageSuggestionUseCase suggestions) {
        return new TriageSuggestedHandler(suggestions);
    }

    @Bean
    EventHandler interventionApprovedHandler(ApplyDispatchEventUseCase events) {
        return new DispatchEventHandler(DispatchEventType.INTERVENTION_APPROVED, events);
    }

    @Bean
    EventHandler contractorRespondedHandler(ApplyDispatchEventUseCase events) {
        return new DispatchEventHandler(DispatchEventType.CONTRACTOR_RESPONDED, events);
    }

    @Bean
    EventHandler interventionDeclinedHandler(ApplyDispatchEventUseCase events) {
        return new DispatchEventHandler(DispatchEventType.INTERVENTION_DECLINED, events);
    }

    @Bean
    EventHandler interventionTermsChangedHandler(ApplyDispatchEventUseCase events) {
        return new DispatchEventHandler(DispatchEventType.INTERVENTION_TERMS_CHANGED, events);
    }

    @Bean
    EventHandler bookingConfirmedHandler(ApplyDispatchEventUseCase events) {
        return new DispatchEventHandler(DispatchEventType.BOOKING_CONFIRMED, events);
    }

    @Bean
    EventHandler bookingStateChangedHandler(ApplyDispatchEventUseCase events) {
        return new DispatchEventHandler(DispatchEventType.BOOKING_STATE_CHANGED, events);
    }

    @Bean
    EventHandler interventionStartedHandler(ApplyDispatchEventUseCase events) {
        return new DispatchEventHandler(DispatchEventType.INTERVENTION_STARTED, events);
    }

    @Bean
    EventHandler completionReportedHandler(ApplyDispatchEventUseCase events) {
        return new DispatchEventHandler(DispatchEventType.COMPLETION_REPORTED, events);
    }

    @Bean
    EventHandler reworkRequestedHandler(ApplyDispatchEventUseCase events) {
        return new DispatchEventHandler(DispatchEventType.REWORK_REQUESTED, events);
    }

    @Bean
    EventHandler interventionCancellationPendingHandler(ApplyDispatchEventUseCase events) {
        return new DispatchEventHandler(DispatchEventType.INTERVENTION_CANCELLATION_PENDING, events);
    }

    @Bean
    EventHandler interventionCancelledHandler(ApplyDispatchEventUseCase events) {
        return new DispatchEventHandler(DispatchEventType.INTERVENTION_CANCELLED, events);
    }
}
