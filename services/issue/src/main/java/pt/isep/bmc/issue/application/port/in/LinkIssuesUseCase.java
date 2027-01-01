package pt.isep.bmc.issue.application.port.in;

import pt.isep.bmc.issue.application.command.LinkIssuesCommand;
import pt.isep.bmc.issue.application.command.LinkReceipt;

/** {@code POST /issues/{id}/associations} (technical design 4.2, US-05). */
public interface LinkIssuesUseCase {

    /**
     * Confirms or rejects that two issues are the same fault, or undoes that.
     * The same idempotency key and request return the original receipt with no
     * new effect.
     */
    LinkReceipt decide(LinkIssuesCommand command);
}
