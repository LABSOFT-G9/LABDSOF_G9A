package pt.isep.bmc.issue.domain;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.util.stream.IntStream;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import pt.isep.bmc.issue.domain.building.AreaId;
import pt.isep.bmc.issue.domain.building.BuildingId;
import pt.isep.bmc.issue.domain.issue.ComparableIssue;
import pt.isep.bmc.issue.domain.issue.DuplicateCandidate;
import pt.isep.bmc.issue.domain.issue.DuplicateRules;
import pt.isep.bmc.issue.domain.issue.IssueCategory;
import pt.isep.bmc.issue.domain.issue.IssueId;
import pt.isep.bmc.issue.domain.issue.IssueState;
import pt.isep.bmc.issue.domain.report.ReportText;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** The rule set {@code duplicate-candidates-v1} (US-05): what is suggested, why, and what never is. */
class DuplicateRulesTest {

    static final JsonMapper JSON = JsonMapper.builder().build();
    static final Instant NOW = Instant.parse("2026-12-20T10:00:00Z");
    static final BuildingId A = new BuildingId(UUID.randomUUID());
    static final BuildingId B = new BuildingId(UUID.randomUUID());
    static final AreaId GARAGE = new AreaId(UUID.randomUUID());
    static final AreaId HALL = new AreaId(UUID.randomUUID());
    static final String LEAK = "Water dripping from the ceiling near the storage rooms.";

    static ComparableIssue issue(BuildingId building, AreaId area, String areaLabel, IssueState state, Instant at,
                                 IssueCategory category, String... reports) {
        return new ComparableIssue(new IssueId(UUID.randomUUID()), building, area, areaLabel, state, 1, at,
                Optional.ofNullable(category), List.of(reports).stream().map(ReportText::restore).toList());
    }

    static ComparableIssue garage(Instant at, String... reports) {
        return issue(A, GARAGE, "Garage level -1", IssueState.RECEIVED, at, null, reports);
    }

    static List<DuplicateCandidate> candidates(ComparableIssue subject, ComparableIssue... others) {
        return DuplicateRules.candidates(subject, List.of(others));
    }

    @Test
    void theSameFaultInTheSameAreaIsSuggestedWithTheWordsThatMatched() {
        ComparableIssue subject = garage(NOW, LEAK);
        ComparableIssue other = garage(NOW.minus(Duration.ofHours(30)), "Água a pingar do teto perto das arrecadações.");

        assertThat(candidates(subject, other)).singleElement().satisfies(candidate -> {
            assertThat(candidate.issue()).isEqualTo(other);
            assertThat(candidate.sharedWords()).containsExactly("water", "dripping", "ceiling", "storage rooms");
            assertThat(candidate.apart()).isEqualTo(Duration.ofHours(30));
            assertThat(candidate.sameCategory()).isFalse();
            assertThat(candidate.toString()).doesNotContain("water");
        });
        // The words are the subject's own, so the same pair reads differently from the other side.
        assertThat(candidates(other, subject).getFirst().sharedWords()).containsExactly("água", "pingar", "teto", "arrecadações");
    }

    @Test
    void identicalTextInAnotherBuildingOrAreaIsNeverSuggested() {
        ComparableIssue subject = garage(NOW, LEAK);

        assertThat(candidates(subject, issue(B, GARAGE, "Garage level -1", IssueState.RECEIVED, NOW, null, LEAK)))
                .isEmpty();
        assertThat(candidates(subject, issue(A, HALL, "Entrance hall", IssueState.RECEIVED, NOW, null, LEAK)))
                .isEmpty();
        assertThat(candidates(subject, subject)).isEmpty();
    }

    @Test
    void onlyIssuesAtMostFourteenDaysApartAreSuggestedInEitherDirection() {
        ComparableIssue subject = garage(NOW, LEAK);

        assertThat(candidates(subject, garage(NOW.minus(DuplicateRules.WINDOW), LEAK))).hasSize(1);
        assertThat(candidates(subject, garage(NOW.plus(DuplicateRules.WINDOW), LEAK))).hasSize(1);
        assertThat(candidates(subject, garage(NOW.minus(DuplicateRules.WINDOW).minusMillis(1), LEAK))).isEmpty();
        assertThat(candidates(subject, garage(NOW.plus(DuplicateRules.WINDOW).plusMillis(1), LEAK))).isEmpty();
    }

    @ParameterizedTest
    @CsvSource({"RECEIVED,true", "IN_TRIAGE,true", "TRIAGED,true", "IN_PROGRESS,true", "RESOLVED,false",
        "CANCELLED,false"})
    void aClosedIssueIsNeitherSuggestedNorGivenSuggestions(IssueState state, boolean suggested) {
        ComparableIssue open = garage(NOW, LEAK);
        ComparableIssue other = issue(A, GARAGE, "Garage level -1", state, NOW, null, LEAK);

        assertThat(candidates(open, other)).hasSize(suggested ? 1 : 0);
        assertThat(candidates(other, open)).hasSize(suggested ? 1 : 0);
    }

    @Test
    void theNameOfTheAreaSmallWordsAndNumbersAreNoEvidence() {
        assertThat(candidates(garage(NOW, "There is something wrong in the garage on level -1, near space 12."),
                garage(NOW, "Something was left in the garage on level -1, please look near number 12."))).isEmpty();
        // Too little to go on: nothing is suggested, and nothing fails.
        assertThat(candidates(garage(NOW, "?????????????"), garage(NOW, "?????????????"))).isEmpty();
        assertThat(candidates(garage(NOW), garage(NOW, LEAK))).isEmpty();
    }

    @Test
    void theSameDecidedCategoryIsAReasonButNeverEnoughAlone() {
        ComparableIssue plumbing = issue(A, GARAGE, "Garage level -1", IssueState.TRIAGED, NOW, IssueCategory.PLUMBING, LEAK);
        ComparableIssue same = issue(A, GARAGE, "Garage level -1", IssueState.TRIAGED, NOW, IssueCategory.PLUMBING, LEAK);
        ComparableIssue structural = issue(A, GARAGE, "Garage level -1", IssueState.TRIAGED, NOW, IssueCategory.STRUCTURAL, LEAK);
        ComparableIssue unlike = issue(A, GARAGE, "Garage level -1", IssueState.TRIAGED, NOW, IssueCategory.PLUMBING,
                "The tap by the car wash has a stiff handle.");

        assertThat(candidates(plumbing, same).getFirst().sameCategory()).isTrue();
        // People disagree on categories too: the pair is still shown, without that reason.
        assertThat(candidates(plumbing, structural).getFirst().sameCategory()).isFalse();
        assertThat(candidates(plumbing, unlike)).isEmpty();
    }

    @Test
    void theClosestMatchesComeFirstAndTheListIsShort() {
        ComparableIssue subject = garage(NOW, LEAK);
        ComparableIssue close = garage(NOW.minusSeconds(60), LEAK);
        ComparableIssue older = garage(NOW.minus(Duration.ofDays(3)), LEAK);
        ComparableIssue weaker = garage(NOW, "Water on the ceiling of the ramp, the paint is peeling and falling on cars.");

        assertThat(candidates(subject, weaker, older, close)).extracting(DuplicateCandidate::issue)
                .containsExactly(close, older, weaker);
        ComparableIssue[] many = IntStream.range(0, 9).mapToObj(i -> garage(NOW, LEAK)).toArray(ComparableIssue[]::new);
        assertThat(candidates(subject, many)).hasSize(DuplicateRules.MAX_CANDIDATES);
    }

    /** How the rules do on a labelled set: the pairs they suggested and should not have, and the ones they missed. */
    record Score(int found, List<String> wrong, List<String> missed) {

        double precision() {
            return (double) found / (found + wrong.size());
        }

        double recall() {
            return (double) found / (found + missed.size());
        }
    }

    static Score score(String file) throws IOException {
        int found = 0;
        List<String> wrong = new ArrayList<>();
        List<String> missed = new ArrayList<>();
        for (JsonNode pair : pairs(file)) {
            String area = pair.get("areaLabel").asString();
            ComparableIssue first = issue(A, GARAGE, area, IssueState.RECEIVED, NOW, null, pair.get("first").asString());
            ComparableIssue second = issue(A, GARAGE, area, IssueState.RECEIVED, NOW, null, pair.get("second").asString());
            boolean suggested = !candidates(first, second).isEmpty();
            assertThat(!candidates(second, first).isEmpty()).as("either way round: %s", pair.get("id")).isEqualTo(suggested);
            boolean same = pair.get("sameFault").asBoolean();
            if (suggested && same) {
                found++;
            } else if (suggested) {
                wrong.add(pair.get("id").asString());
            } else if (same) {
                missed.add(pair.get("id").asString());
            }
        }
        return new Score(found, wrong, missed);
    }

    static List<JsonNode> pairs(String file) throws IOException {
        try (InputStream in = DuplicateRulesTest.class.getResourceAsStream("/duplicate-pairs/v1/" + file)) {
            return new String(in.readAllBytes(), StandardCharsets.UTF_8).lines().map(JSON::readTree).toList();
        }
    }

    /** The pairs the rules were tuned on: a change that loses one of them shows here. */
    @Test
    void theDevelopmentPairsStayAsTuned() throws IOException {
        assertThat(score("development.jsonl")).isEqualTo(new Score(18, List.of(), List.of("DEV-07", "CHK-02")));
    }

    /**
     * The one run on pairs the rules were not tuned on: precision 0.71 and
     * recall 0.67, <b>below the 80% target</b> of US-05. Recorded as it is, so
     * that nobody reads the development score as the quality of the rules. A
     * new rule set needs new pairs, not these.
     */
    @Test
    void theCheckPairsMissTheTargetAsRecorded() throws IOException {
        Score score = score("check.jsonl");

        assertThat(score).isEqualTo(new Score(10,
                List.of("CHK2-17", "CHK2-21", "CHK2-28", "CHK2-29"),
                List.of("CHK2-03", "CHK2-07", "CHK2-10", "CHK2-12", "CHK2-15")));
        assertThat(score.precision()).isBetween(0.71, 0.72);
        assertThat(score.recall()).isBetween(0.66, 0.67);
    }

    @Test
    void oneThingWrittenInSeveralWordsIsOneMatch() {
        assertThat(candidates(garage(NOW, "Lâmpada fundida junto às caixas do correio."),
                garage(NOW, "A minha caixa do correio foi forçada."))).isEmpty();
        assertThat(candidates(garage(NOW, "Smoke next to the storage rooms."),
                garage(NOW, "Graffiti on the storage room."))).isEmpty();
    }
}
