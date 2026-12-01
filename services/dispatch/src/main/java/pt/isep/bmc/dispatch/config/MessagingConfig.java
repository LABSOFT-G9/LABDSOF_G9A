package pt.isep.bmc.dispatch.config;

import java.time.Clock;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import pt.isep.bmc.dispatch.adapters.in.messaging.IssueEventHandlers;
import pt.isep.bmc.dispatch.adapters.in.messaging.IssueEvents;
import pt.isep.bmc.dispatch.application.port.in.ApplyIssueClosureUseCase;
import pt.isep.bmc.dispatch.application.port.in.ApplyIssueStateChangedUseCase;
import pt.isep.bmc.dispatch.application.port.in.ApplyMembershipChangeUseCase;
import pt.isep.bmc.messaging.inbox.EventHandler;

/**
 * The handlers of {@code dispatch.inbox} (EN-02-02, #78): one bean per event
 * type the queue is bound to (contracts/asyncapi, {@code dispatchInbox};
 * infra/rabbitmq). The messaging starter's consumer finds them by type, and
 * rejects to the dead-letter queue a type with no handler.
 */
@Configuration(proxyBeanMethods = false)
class MessagingConfig {

    @Bean
    EventHandler issueStateChangedHandler(ApplyIssueStateChangedUseCase issues, Clock clock) {
        return IssueEventHandlers.issueStateChanged(issues, clock);
    }

    @Bean
    EventHandler membershipGrantedHandler(ApplyMembershipChangeUseCase memberships, Clock clock) {
        return IssueEventHandlers.membership(IssueEvents.MEMBERSHIP_GRANTED, memberships, clock);
    }

    @Bean
    EventHandler membershipRevokedHandler(ApplyMembershipChangeUseCase memberships, Clock clock) {
        return IssueEventHandlers.membership(IssueEvents.MEMBERSHIP_REVOKED, memberships, clock);
    }

    @Bean
    EventHandler issueResolvedHandler(ApplyIssueClosureUseCase closures) {
        return IssueEventHandlers.closure(IssueEvents.ISSUE_RESOLVED, closures);
    }

    @Bean
    EventHandler issueCancelledHandler(ApplyIssueClosureUseCase closures) {
        return IssueEventHandlers.closure(IssueEvents.ISSUE_CANCELLED, closures);
    }
}
