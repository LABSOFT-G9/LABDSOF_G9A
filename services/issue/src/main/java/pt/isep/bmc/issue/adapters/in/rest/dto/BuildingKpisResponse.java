package pt.isep.bmc.issue.adapters.in.rest.dto;

import java.util.List;
import java.util.Map;

/**
 * A building's figures for its administrators (US-25, #218). Counts cover
 * every issue of the building; no report text, reason or identity.
 *
 * @param medianOpenAgeSeconds      how long the open issues have been open; {@code null} with none open
 * @param medianTimeToTriageSeconds report to first decision, over the decided issues; {@code null} with none
 * @param medianTimeToCloseSeconds  report to resolution, over the resolved issues; {@code null} with none
 * @param byState                   every state, zero included
 * @param byCategory                the open issues by decided category, every category included; the
 *                                  undecided under {@code untriaged}
 * @param openByArea                every area of the building with its open issues, by label
 * @param attention                 at most five open issues to look at first: urgent ones, then the oldest
 *                                  awaiting triage
 */
public record BuildingKpisResponse(
        String buildingId,
        String asOf,
        int total,
        int open,
        int awaitingTriage,
        int triageOverdue,
        int urgent,
        int underWay,
        int resolved,
        int cancelled,
        Long medianOpenAgeSeconds,
        Long medianTimeToTriageSeconds,
        Long medianTimeToCloseSeconds,
        Map<String, Integer> byState,
        Map<String, Integer> byCategory,
        List<AreaCount> openByArea,
        List<AttentionItem> attention) {

    public record AreaCount(String areaId, String areaLabel, int open) {
    }

    public record AttentionItem(String issueId, String areaLabel, String state, String createdAt, boolean urgent) {
    }
}
