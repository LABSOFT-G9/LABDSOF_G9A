package pt.isep.bmc.issue.adapters.in.rest;

import jakarta.servlet.http.HttpServletRequest;
import java.util.List;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.HttpStatusCode;
import org.springframework.http.ProblemDetail;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.context.request.ServletWebRequest;
import org.springframework.web.context.request.WebRequest;
import org.springframework.web.servlet.mvc.method.annotation.ResponseEntityExceptionHandler;
import pt.isep.bmc.issue.application.error.IdempotencyKeyReusedException;
import pt.isep.bmc.issue.application.error.NotFoundException;
import pt.isep.bmc.issue.application.error.StorageUnavailableException;
import pt.isep.bmc.issue.domain.shared.AccessDeniedException;
import pt.isep.bmc.issue.domain.shared.AssociationConflictException;
import pt.isep.bmc.issue.domain.shared.DomainException;
import pt.isep.bmc.issue.domain.shared.ForbiddenException;
import pt.isep.bmc.issue.domain.shared.InterventionEndingException;
import pt.isep.bmc.issue.domain.shared.InvalidAreaException;
import pt.isep.bmc.issue.domain.shared.InvalidTransitionException;
import pt.isep.bmc.issue.domain.shared.NotPublishedException;
import pt.isep.bmc.issue.domain.shared.ValidationException;
import pt.isep.bmc.issue.domain.shared.VersionConflictException;

/**
 * Maps errors to {@code application/problem+json} (technical design 4.1):
 * {@code 400} validation, {@code 403} wrong actor, {@code 404} unknown or
 * outside scope, {@code 409} stale version, invalid transition or no published summary, {@code 422}
 * idempotency key reused, {@code 503} database unavailable. Unexpected errors
 * answer {@code 500} without details; only the exception class is logged.
 */
@RestControllerAdvice
class ApiExceptionHandler extends ResponseEntityExceptionHandler {

    private static final Logger log = LoggerFactory.getLogger(ApiExceptionHandler.class);

    @ExceptionHandler(ValidationException.class)
    ResponseEntity<ProblemDetail> validation(ValidationException e, HttpServletRequest request) {
        ProblemDetail problem = problem(HttpStatus.BAD_REQUEST, e, request);
        List<Map<String, String>> errors = e.violations().stream()
                .map(v -> Map.of("field", v.field(), "reason", v.reason()))
                .toList();
        problem.setProperty("errors", errors);
        return respond(problem);
    }

    @ExceptionHandler(InvalidAreaException.class)
    ResponseEntity<ProblemDetail> invalidArea(InvalidAreaException e, HttpServletRequest request) {
        ProblemDetail problem = problem(HttpStatus.BAD_REQUEST, e, request);
        problem.setProperty("errors", List.of(Map.of("field", "areaId", "reason", "not_in_building")));
        return respond(problem);
    }

    @ExceptionHandler({AccessDeniedException.class, NotFoundException.class})
    ResponseEntity<ProblemDetail> notFound(RuntimeException e, HttpServletRequest request) {
        return respond(Problems.of(HttpStatus.NOT_FOUND, "NOT_FOUND",
                "The resource does not exist or is outside your scope.", CorrelationIdFilter.of(request)));
    }

    /** The caller can see the resource but may not change it (technical design 3.3, "wrong actor"). */
    @ExceptionHandler(ForbiddenException.class)
    ResponseEntity<ProblemDetail> forbidden(ForbiddenException e, HttpServletRequest request) {
        return respond(problem(HttpStatus.FORBIDDEN, e, request));
    }

    /** Stale {@code If-Match}: tells the client what the resource is now, and changes nothing. */
    @ExceptionHandler(VersionConflictException.class)
    ResponseEntity<ProblemDetail> versionConflict(VersionConflictException e, HttpServletRequest request) {
        ProblemDetail problem = problem(HttpStatus.CONFLICT, e, request);
        problem.setProperty("currentVersion", e.currentVersion());
        problem.setProperty("currentState", e.currentState());
        return respond(problem);
    }

    @ExceptionHandler(InvalidTransitionException.class)
    ResponseEntity<ProblemDetail> invalidTransition(InvalidTransitionException e, HttpServletRequest request) {
        ProblemDetail problem = problem(HttpStatus.CONFLICT, e, request);
        problem.setProperty("currentState", e.currentState());
        return respond(problem);
    }

    /** The decision does not fit what is already decided about the two issues (US-05). Nothing was changed. */
    @ExceptionHandler(AssociationConflictException.class)
    ResponseEntity<ProblemDetail> associationConflict(AssociationConflictException e, HttpServletRequest request) {
        ProblemDetail problem = problem(HttpStatus.CONFLICT, e, request);
        problem.setProperty("currentStatus", e.currentStatus());
        return respond(problem);
    }

    /** An earlier intervention has not ended yet (US-09-02). Nothing was changed. */
    @ExceptionHandler(InterventionEndingException.class)
    ResponseEntity<ProblemDetail> interventionEnding(InterventionEndingException e, HttpServletRequest request) {
        return respond(problem(HttpStatus.CONFLICT, e, request));
    }

    /** The operation needs a published summary first (US-04). Nothing was changed. */
    @ExceptionHandler(NotPublishedException.class)
    ResponseEntity<ProblemDetail> notPublished(NotPublishedException e, HttpServletRequest request) {
        return respond(problem(HttpStatus.CONFLICT, e, request));
    }

    @ExceptionHandler(IdempotencyKeyReusedException.class)
    ResponseEntity<ProblemDetail> keyReused(IdempotencyKeyReusedException e, HttpServletRequest request) {
        return respond(Problems.of(HttpStatus.UNPROCESSABLE_CONTENT, "IDEMPOTENCY_KEY_REUSED",
                e.getMessage(), CorrelationIdFilter.of(request)));
    }

    @ExceptionHandler(StorageUnavailableException.class)
    ResponseEntity<ProblemDetail> storage(StorageUnavailableException e, HttpServletRequest request) {
        ProblemDetail problem = Problems.of(HttpStatus.SERVICE_UNAVAILABLE, "DEPENDENCY_UNAVAILABLE",
                "The request could not be completed. Nothing was changed; please try again.",
                CorrelationIdFilter.of(request));
        return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE)
                .header(HttpHeaders.RETRY_AFTER, "5")
                .body(problem);
    }

    @ExceptionHandler(Exception.class)
    ResponseEntity<ProblemDetail> unexpected(Exception e, HttpServletRequest request) {
        log.error("Unexpected error: {}", e.getClass().getName());
        return respond(Problems.of(HttpStatus.INTERNAL_SERVER_ERROR, "INTERNAL_ERROR",
                "Unexpected error.", CorrelationIdFilter.of(request)));
    }

    /** Spring MVC's own errors (malformed JSON, missing header, 405, 415...). */
    @Override
    protected ResponseEntity<Object> handleExceptionInternal(
            Exception ex, Object body, HttpHeaders headers, HttpStatusCode status, WebRequest request) {
        String correlationId = request instanceof ServletWebRequest servlet
                ? CorrelationIdFilter.of(servlet.getRequest())
                : "unknown";
        // Generic detail: Spring's messages can quote request content.
        ProblemDetail problem = Problems.of(status, Problems.codeFor(status), "The request was rejected.", correlationId);
        return super.handleExceptionInternal(ex, problem, headers, status, request);
    }

    private static ProblemDetail problem(HttpStatus status, DomainException e, HttpServletRequest request) {
        return Problems.of(status, e.code(), e.getMessage(), CorrelationIdFilter.of(request));
    }

    private static ResponseEntity<ProblemDetail> respond(ProblemDetail problem) {
        return ResponseEntity.status(problem.getStatus()).body(problem);
    }
}
