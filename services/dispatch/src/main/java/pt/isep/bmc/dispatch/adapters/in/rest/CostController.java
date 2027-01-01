package pt.isep.bmc.dispatch.adapters.in.rest;

import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RestController;
import pt.isep.bmc.dispatch.adapters.in.rest.dto.CostRecordedResponse;
import pt.isep.bmc.dispatch.adapters.in.rest.dto.RecordCostRequest;
import pt.isep.bmc.dispatch.application.command.CostRecorded;
import pt.isep.bmc.dispatch.application.command.RecordCostCommand;
import pt.isep.bmc.dispatch.application.error.NotFoundException;
import pt.isep.bmc.dispatch.application.idempotency.IdempotencyKey;
import pt.isep.bmc.dispatch.application.port.in.RecordCostUseCase;
import pt.isep.bmc.dispatch.domain.intervention.InterventionId;

/**
 * The basic cost of an intervention (US-11): proposed by the assigned
 * contractor, confirmed or corrected by an administrator of the building with
 * a reason. Needs {@code If-Match} and an {@code Idempotency-Key}.
 */
@RestController
class CostController {

    private final RecordCostUseCase costs;

    CostController(RecordCostUseCase costs) {
        this.costs = costs;
    }

    @PutMapping(path = "/interventions/{interventionId}/cost", consumes = MediaType.APPLICATION_JSON_VALUE,
            produces = MediaType.APPLICATION_JSON_VALUE)
    ResponseEntity<CostRecordedResponse> record(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable String interventionId,
            @RequestHeader(name = EntityVersions.FIELD, required = false) String ifMatch,
            @RequestHeader(name = IdempotencyKey.FIELD, required = false) String idempotencyKey,
            @RequestBody(required = false) RecordCostRequest body) {
        RecordCostRequest cost = body == null ? new RecordCostRequest(null, null, null, null) : body;
        CostRecorded saved = costs.record(new RecordCostCommand(Actors.of(jwt), new IdempotencyKey(idempotencyKey),
                new InterventionId(RequestIds.parse(interventionId).orElseThrow(NotFoundException::new)),
                EntityVersions.parseIfMatch(ifMatch), cost.amount(), cost.currency(), cost.source(), cost.reason()));
        return ResponseEntity.ok()
                .eTag(Long.toString(saved.version()))
                .body(new CostRecordedResponse(saved.interventionId().toString(), saved.version(), saved.number(),
                        saved.action().value()));
    }
}
