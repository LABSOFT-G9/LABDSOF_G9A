package pt.isep.bmc.issue.adapters.in.rest;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import pt.isep.bmc.issue.adapters.in.rest.dto.CancellationRequest;
import pt.isep.bmc.issue.adapters.in.rest.dto.ClosureReceiptResponse;
import pt.isep.bmc.issue.adapters.in.rest.dto.ClosureRequest;
import pt.isep.bmc.issue.adapters.in.rest.dto.ReopeningRequest;
import pt.isep.bmc.issue.application.command.CloseIssueCommand;
import pt.isep.bmc.issue.application.command.ClosureReceipt;
import pt.isep.bmc.issue.application.error.NotFoundException;
import pt.isep.bmc.issue.application.idempotency.IdempotencyKey;
import pt.isep.bmc.issue.application.port.in.CloseIssueUseCase;
import pt.isep.bmc.issue.domain.issue.IssueId;
import pt.isep.bmc.issue.domain.issue.ReopenReason;
import pt.isep.bmc.issue.domain.issue.ResolutionKind;

/**
 * Closing, cancelling and reopening an issue (US-09-02; technical design 3.1
 * and 4.2). Building administrators only. Each takes {@code If-Match}, the
 * version the administrator was looking at, and an {@code Idempotency-Key};
 * {@code 200} carries the new version in the body and the {@code ETag}.
 * Issue only records the decision and tells Dispatch through its events.
 */
@RestController
@RequestMapping(path = "/issues", produces = MediaType.APPLICATION_JSON_VALUE)
class IssueClosureController {

    private final CloseIssueUseCase closeIssue;

    IssueClosureController(CloseIssueUseCase closeIssue) {
        this.closeIssue = closeIssue;
    }

    /** Resolves the issue: {@code validated} from {@code awaiting_validation}, or {@code manual} with a reason. */
    @PostMapping(path = "/{issueId}/closure", consumes = MediaType.APPLICATION_JSON_VALUE)
    ResponseEntity<ClosureReceiptResponse> close(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable String issueId,
            @RequestHeader(name = EntityVersions.FIELD, required = false) String ifMatch,
            @RequestHeader(name = IdempotencyKey.FIELD, required = false) String idempotencyKey,
            @RequestBody(required = false) ClosureRequest body,
            HttpServletRequest request) {
        ClosureRequest input = body == null ? new ClosureRequest(null, null) : body;
        return respond(closeIssue.decide(CloseIssueCommand.resolve(Actors.of(jwt), new IdempotencyKey(idempotencyKey),
                id(issueId), EntityVersions.parseIfMatch(ifMatch), input.kind(), input.reason(),
                CorrelationIdFilter.of(request))));
    }

    /** Cancels the issue, with a reason. Final: a cancelled issue is never reopened. */
    @PostMapping(path = "/{issueId}/cancellation", consumes = MediaType.APPLICATION_JSON_VALUE)
    ResponseEntity<ClosureReceiptResponse> cancel(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable String issueId,
            @RequestHeader(name = EntityVersions.FIELD, required = false) String ifMatch,
            @RequestHeader(name = IdempotencyKey.FIELD, required = false) String idempotencyKey,
            @RequestBody(required = false) CancellationRequest body,
            HttpServletRequest request) {
        CancellationRequest input = body == null ? new CancellationRequest(null) : body;
        return respond(closeIssue.decide(CloseIssueCommand.cancel(Actors.of(jwt), new IdempotencyKey(idempotencyKey),
                id(issueId), EntityVersions.parseIfMatch(ifMatch), input.reason(), CorrelationIdFilter.of(request))));
    }

    /** Reopens a resolved issue into triage, with a reason code and a reason. */
    @PostMapping(path = "/{issueId}/reopening", consumes = MediaType.APPLICATION_JSON_VALUE)
    ResponseEntity<ClosureReceiptResponse> reopen(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable String issueId,
            @RequestHeader(name = EntityVersions.FIELD, required = false) String ifMatch,
            @RequestHeader(name = IdempotencyKey.FIELD, required = false) String idempotencyKey,
            @RequestBody(required = false) ReopeningRequest body,
            HttpServletRequest request) {
        ReopeningRequest input = body == null ? new ReopeningRequest(null, null) : body;
        return respond(closeIssue.decide(CloseIssueCommand.reopen(Actors.of(jwt), new IdempotencyKey(idempotencyKey),
                id(issueId), EntityVersions.parseIfMatch(ifMatch), input.reasonCode(), input.reason(),
                CorrelationIdFilter.of(request))));
    }

    private static ResponseEntity<ClosureReceiptResponse> respond(ClosureReceipt receipt) {
        return ResponseEntity.ok()
                .eTag(Long.toString(receipt.version()))
                .body(new ClosureReceiptResponse(
                        receipt.issueId().toString(),
                        receipt.state().value(),
                        receipt.version(),
                        receipt.decision().kind().map(ResolutionKind::value).orElse(null),
                        receipt.decision().reasonCode().map(ReopenReason::value).orElse(null)));
    }

    private static IssueId id(String raw) {
        return new IssueId(RequestIds.parse(raw).orElseThrow(NotFoundException::new));
    }
}
