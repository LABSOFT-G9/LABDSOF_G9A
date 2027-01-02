package pt.isep.bmc.issue.adapters.in.rest;

import java.time.Instant;
import java.time.format.DateTimeFormatter;
import java.util.List;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import pt.isep.bmc.issue.adapters.in.rest.dto.AssociationReceiptResponse;
import pt.isep.bmc.issue.adapters.in.rest.dto.AssociationRequest;
import pt.isep.bmc.issue.adapters.in.rest.dto.DuplicateCandidatesResponse;
import pt.isep.bmc.issue.application.command.LinkIssuesCommand;
import pt.isep.bmc.issue.application.command.LinkReceipt;
import pt.isep.bmc.issue.application.error.NotFoundException;
import pt.isep.bmc.issue.application.idempotency.IdempotencyKey;
import pt.isep.bmc.issue.application.port.in.LinkIssuesUseCase;
import pt.isep.bmc.issue.application.port.in.ReviewDuplicatesQuery;
import pt.isep.bmc.issue.application.query.AssociationView;
import pt.isep.bmc.issue.application.query.DuplicateReview;
import pt.isep.bmc.issue.domain.issue.AssociationStatus;
import pt.isep.bmc.issue.domain.issue.ComparableIssue;
import pt.isep.bmc.issue.domain.issue.DuplicateCandidate;
import pt.isep.bmc.issue.domain.issue.DuplicateRules;
import pt.isep.bmc.issue.domain.issue.IssueId;
import pt.isep.bmc.issue.domain.report.ReportText;

/**
 * Possible duplicates of an issue, and an administrator's decisions about them
 * (US-05; technical design 4.2). Building administrators only. A decision takes
 * {@code If-Match}, the version of this issue, and the version of the other one
 * in the body, and an {@code Idempotency-Key}.
 */
@RestController
@RequestMapping(path = "/issues", produces = MediaType.APPLICATION_JSON_VALUE)
class IssueDuplicatesController {

    private static final String SOURCE = "rules";

    private final ReviewDuplicatesQuery duplicates;
    private final LinkIssuesUseCase linkIssues;

    IssueDuplicatesController(ReviewDuplicatesQuery duplicates, LinkIssuesUseCase linkIssues) {
        this.duplicates = duplicates;
        this.linkIssues = linkIssues;
    }

    @GetMapping("/{issueId}/duplicate-candidates")
    ResponseEntity<DuplicateCandidatesResponse> candidates(
            @AuthenticationPrincipal Jwt jwt, @PathVariable String issueId) {
        DuplicateReview review = duplicates.review(Actors.of(jwt), id(issueId));
        ComparableIssue subject = review.subject();
        return ResponseEntity.ok()
                .eTag(Long.toString(subject.version()))
                .body(new DuplicateCandidatesResponse(
                        subject.id().toString(),
                        subject.version(),
                        SOURCE,
                        DuplicateRules.VERSION,
                        DuplicateRules.WINDOW.toDays(),
                        texts(subject),
                        review.candidates().stream().map(IssueDuplicatesController::candidate).toList(),
                        review.associations().stream().map(IssueDuplicatesController::association).toList()));
    }

    /** Confirms or rejects that the two are the same fault, or undoes that. Changes no report and no state. */
    @PostMapping(path = "/{issueId}/associations", consumes = MediaType.APPLICATION_JSON_VALUE)
    ResponseEntity<AssociationReceiptResponse> associate(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable String issueId,
            @RequestHeader(name = EntityVersions.FIELD, required = false) String ifMatch,
            @RequestHeader(name = IdempotencyKey.FIELD, required = false) String idempotencyKey,
            @RequestBody(required = false) AssociationRequest body) {
        AssociationRequest input = body == null ? new AssociationRequest(null, null, null, null) : body;
        LinkReceipt receipt = linkIssues.decide(new LinkIssuesCommand(Actors.of(jwt),
                new IdempotencyKey(idempotencyKey), id(issueId), EntityVersions.parseIfMatch(ifMatch),
                RequestIds.parse(input.otherIssueId()).map(IssueId::new), input.otherIssueId(), input.otherVersion(),
                input.action(), input.reason()));
        return ResponseEntity.ok()
                .eTag(Long.toString(receipt.version()))
                .body(new AssociationReceiptResponse(
                        receipt.issueId().toString(),
                        receipt.version(),
                        receipt.otherIssueId().toString(),
                        receipt.otherVersion(),
                        receipt.status().map(AssociationStatus::value).orElse(null)));
    }

    private static DuplicateCandidatesResponse.Candidate candidate(DuplicateCandidate candidate) {
        ComparableIssue issue = candidate.issue();
        return new DuplicateCandidatesResponse.Candidate(
                issue.id().toString(),
                issue.version(),
                issue.state().value(),
                issue.areaLabel(),
                time(issue.createdAt()),
                candidate.apart().toHours(),
                candidate.sharedWords(),
                candidate.sameCategory(),
                texts(issue));
    }

    private static DuplicateCandidatesResponse.Association association(AssociationView view) {
        return new DuplicateCandidatesResponse.Association(
                view.issueId().toString(),
                view.version(),
                view.state().value(),
                view.areaLabel(),
                time(view.createdAt()),
                view.status().value(),
                time(view.decidedAt()),
                view.reason().value());
    }

    private static List<String> texts(ComparableIssue issue) {
        return issue.reports().stream().map(ReportText::value).toList();
    }

    private static String time(Instant instant) {
        return DateTimeFormatter.ISO_INSTANT.format(instant);
    }

    private static IssueId id(String raw) {
        return new IssueId(RequestIds.parse(raw).orElseThrow(NotFoundException::new));
    }
}
