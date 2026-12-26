package pt.isep.bmc.issue.adapters.in.rest;

import java.time.Duration;
import java.time.format.DateTimeFormatter;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.springframework.http.MediaType;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;
import pt.isep.bmc.issue.adapters.in.rest.dto.AreaResponse;
import pt.isep.bmc.issue.adapters.in.rest.dto.BuildingKpisResponse;
import pt.isep.bmc.issue.application.error.NotFoundException;
import pt.isep.bmc.issue.application.port.in.GetBuildingKpisQuery;
import pt.isep.bmc.issue.application.port.in.ListBuildingAreasQuery;
import pt.isep.bmc.issue.application.query.BuildingKpis;
import pt.isep.bmc.issue.domain.building.BuildingId;
import pt.isep.bmc.issue.domain.issue.IssueCategory;
import pt.isep.bmc.issue.domain.issue.IssueState;

/**
 * Areas for the report form (US-01-02, #86): members of the building only.
 * The building's figures (US-25, #218): its administrators only.
 */
@RestController
class BuildingController {

    private final ListBuildingAreasQuery listAreas;
    private final GetBuildingKpisQuery kpis;

    BuildingController(ListBuildingAreasQuery listAreas, GetBuildingKpisQuery kpis) {
        this.listAreas = listAreas;
        this.kpis = kpis;
    }

    @GetMapping(path = "/buildings/{buildingId}/areas", produces = MediaType.APPLICATION_JSON_VALUE)
    List<AreaResponse> areas(@AuthenticationPrincipal Jwt jwt, @PathVariable String buildingId) {
        return listAreas.list(Actors.of(jwt), building(buildingId)).stream()
                .map(a -> new AreaResponse(a.id().toString(), a.label(), a.kind().value()))
                .toList();
    }

    @GetMapping(path = "/buildings/{buildingId}/kpis", produces = MediaType.APPLICATION_JSON_VALUE)
    BuildingKpisResponse kpis(@AuthenticationPrincipal Jwt jwt, @PathVariable String buildingId) {
        return toResponse(kpis.get(Actors.of(jwt), building(buildingId)));
    }

    private static BuildingId building(String id) {
        return new BuildingId(RequestIds.parse(id).orElseThrow(NotFoundException::new));
    }

    private static BuildingKpisResponse toResponse(BuildingKpis k) {
        // Ordered maps, so the JSON lists states and categories the same way every time.
        Map<String, Integer> byState = new LinkedHashMap<>();
        for (IssueState state : IssueState.values()) {
            byState.put(state.value(), k.byState().getOrDefault(state, 0));
        }
        Map<String, Integer> byCategory = new LinkedHashMap<>();
        for (IssueCategory category : IssueCategory.values()) {
            byCategory.put(category.value(), k.byCategory().getOrDefault(Optional.of(category), 0));
        }
        byCategory.put("untriaged", k.byCategory().getOrDefault(Optional.<IssueCategory>empty(), 0));
        return new BuildingKpisResponse(
                k.buildingId().toString(),
                DateTimeFormatter.ISO_INSTANT.format(k.asOf()),
                k.total(),
                k.open(),
                k.awaitingTriage(),
                k.triageOverdue(),
                k.urgent(),
                k.underWay(),
                k.resolved(),
                k.cancelled(),
                k.medianOpenAge().map(Duration::toSeconds).orElse(null),
                k.medianTimeToTriage().map(Duration::toSeconds).orElse(null),
                k.medianTimeToClose().map(Duration::toSeconds).orElse(null),
                byState,
                byCategory,
                k.openByArea().stream()
                        .map(a -> new BuildingKpisResponse.AreaCount(a.areaId().toString(), a.areaLabel(), a.open()))
                        .toList(),
                k.attention().stream()
                        .map(i -> new BuildingKpisResponse.AttentionItem(
                                i.issueId().toString(),
                                i.areaLabel(),
                                i.state().value(),
                                DateTimeFormatter.ISO_INSTANT.format(i.createdAt()),
                                i.urgent()))
                        .toList());
    }
}
