package pt.isep.bmc.issue.application.query;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.EnumMap;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import pt.isep.bmc.issue.domain.building.Area;
import pt.isep.bmc.issue.domain.building.AreaId;
import pt.isep.bmc.issue.domain.building.BuildingId;
import pt.isep.bmc.issue.domain.issue.IssueCategory;
import pt.isep.bmc.issue.domain.issue.IssueState;

/**
 * A building's figures for its administrators (US-25, #218), over every issue
 * of the building, whatever its age. The KPIs the team agreed on:
 *
 * <ul>
 *   <li>{@code open}: every issue that is neither resolved nor cancelled.</li>
 *   <li>{@code awaitingTriage}: open and {@code received} or {@code in_triage};
 *       {@code triageOverdue} counts those still undecided after
 *       {@link #TRIAGE_OVERDUE_AFTER} (technical design: an administrator
 *       should classify by hand).</li>
 *   <li>{@code urgent}: open with a critical-check signal, or a decided
 *       urgency of high or critical.</li>
 *   <li>{@code underWay}: from coordination to the resident's validation.</li>
 *   <li>{@code resolved} and {@code cancelled}.</li>
 *   <li>{@code medianOpenAge}: how long the open issues have been open.</li>
 *   <li>{@code medianTimeToTriage}: from the report to the first decision,
 *       over every decided issue.</li>
 *   <li>{@code medianTimeToClose}: from the report to the latest resolution,
 *       over the issues resolved now (a reopened issue counts again once it is
 *       resolved again; a cancelled one never).</li>
 * </ul>
 *
 * @param byState    every state, zero included
 * @param byCategory the decided category of each open issue; the undecided are under an empty key
 * @param openByArea every area of the building with its open issues, in the building's order
 * @param attention  open issues to look at first, at most {@link #ATTENTION_LIMIT}: urgent ones, then the
 *                   oldest awaiting triage
 */
public record BuildingKpis(
        BuildingId buildingId,
        Instant asOf,
        int total,
        int open,
        int awaitingTriage,
        int triageOverdue,
        int urgent,
        int underWay,
        int resolved,
        int cancelled,
        Optional<Duration> medianOpenAge,
        Optional<Duration> medianTimeToTriage,
        Optional<Duration> medianTimeToClose,
        Map<IssueState, Integer> byState,
        Map<Optional<IssueCategory>, Integer> byCategory,
        List<AreaCount> openByArea,
        List<IssueFacts> attention) {

    /** Untriaged for longer than this, an issue is overdue (technical design: 2 minutes). */
    public static final Duration TRIAGE_OVERDUE_AFTER = Duration.ofMinutes(2);

    public static final int ATTENTION_LIMIT = 5;

    public record AreaCount(AreaId areaId, String areaLabel, int open) {
    }

    public static BuildingKpis of(BuildingId building, List<Area> areas, List<IssueFacts> issues, Instant now) {
        Map<IssueState, Integer> byState = new EnumMap<>(IssueState.class);
        for (IssueState state : IssueState.values()) {
            byState.put(state, 0);
        }
        Map<Optional<IssueCategory>, Integer> byCategory = new HashMap<>();
        Map<AreaId, Integer> openPerArea = new HashMap<>();
        List<Duration> openAges = new ArrayList<>();
        List<Duration> timesToTriage = new ArrayList<>();
        List<Duration> timesToClose = new ArrayList<>();
        int open = 0;
        int awaitingTriage = 0;
        int triageOverdue = 0;
        int urgent = 0;
        int underWay = 0;

        for (IssueFacts issue : issues) {
            byState.merge(issue.state(), 1, Integer::sum);
            issue.firstDecidedAt().ifPresent(at -> timesToTriage.add(nonNegative(issue.createdAt(), at)));
            if (issue.state() == IssueState.RESOLVED) {
                issue.resolvedAt().ifPresent(at -> timesToClose.add(nonNegative(issue.createdAt(), at)));
            }
            if (!issue.state().isOpen()) {
                continue;
            }
            open++;
            Duration age = nonNegative(issue.createdAt(), now);
            openAges.add(age);
            byCategory.merge(issue.category(), 1, Integer::sum);
            openPerArea.merge(issue.areaId(), 1, Integer::sum);
            if (issue.awaitingTriage()) {
                awaitingTriage++;
                if (issue.category().isEmpty() && age.compareTo(TRIAGE_OVERDUE_AFTER) > 0) {
                    triageOverdue++;
                }
            }
            if (issue.underWay()) {
                underWay++;
            }
            if (issue.urgent()) {
                urgent++;
            }
        }

        List<AreaCount> openByArea = areas.stream()
                .map(area -> new AreaCount(area.id(), area.label(), openPerArea.getOrDefault(area.id(), 0)))
                .toList();
        List<IssueFacts> attention = issues.stream()
                .filter(issue -> issue.state().isOpen() && (issue.urgent() || issue.awaitingTriage()))
                .sorted(Comparator.comparing((IssueFacts issue) -> !issue.urgent())
                        .thenComparing(IssueFacts::createdAt)
                        .thenComparing(issue -> issue.issueId().toString()))
                .limit(ATTENTION_LIMIT)
                .toList();

        return new BuildingKpis(building, now, issues.size(), open, awaitingTriage, triageOverdue, urgent, underWay,
                byState.get(IssueState.RESOLVED), byState.get(IssueState.CANCELLED), median(openAges),
                median(timesToTriage), median(timesToClose), Map.copyOf(byState), Map.copyOf(byCategory), openByArea, attention);
    }

    /** A clock a little behind the database must not give a negative duration. */
    private static Duration nonNegative(Instant from, Instant to) {
        Duration duration = Duration.between(from, to);
        return duration.isNegative() ? Duration.ZERO : duration;
    }

    /** The median; of an even count, the mean of the two middle values. */
    static Optional<Duration> median(List<Duration> values) {
        if (values.isEmpty()) {
            return Optional.empty();
        }
        List<Duration> sorted = values.stream().sorted().toList();
        int mid = sorted.size() / 2;
        return Optional.of(sorted.size() % 2 == 1
                ? sorted.get(mid)
                : sorted.get(mid - 1).plus(sorted.get(mid)).dividedBy(2));
    }
}
