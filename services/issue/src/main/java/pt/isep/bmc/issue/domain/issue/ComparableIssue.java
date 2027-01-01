package pt.isep.bmc.issue.domain.issue;

import java.time.Instant;
import java.util.List;
import java.util.Objects;
import java.util.Optional;
import pt.isep.bmc.issue.domain.building.AreaId;
import pt.isep.bmc.issue.domain.building.BuildingId;
import pt.isep.bmc.issue.domain.report.ReportText;

/**
 * What {@link DuplicateRules} compares of an issue (US-05): where and when it
 * was reported, and the words of its reports. For administrators of the
 * building only, because it holds report text.
 *
 * @param category the decided category; empty until an administrator decides
 * @param reports  the text of its reports, oldest first
 */
public record ComparableIssue(
        IssueId id,
        BuildingId buildingId,
        AreaId areaId,
        String areaLabel,
        IssueState state,
        long version,
        Instant createdAt,
        Optional<IssueCategory> category,
        List<ReportText> reports) {

    public ComparableIssue {
        Objects.requireNonNull(id, "id");
        Objects.requireNonNull(buildingId, "buildingId");
        Objects.requireNonNull(areaId, "areaId");
        Objects.requireNonNull(areaLabel, "areaLabel");
        Objects.requireNonNull(state, "state");
        Objects.requireNonNull(createdAt, "createdAt");
        Objects.requireNonNull(category, "category");
        reports = List.copyOf(reports);
    }
}
