package pt.isep.bmc.dispatch.domain;

import static org.assertj.core.api.Assertions.assertThat;
import static pt.isep.bmc.dispatch.domain.DomainFixtures.*;

import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import pt.isep.bmc.dispatch.domain.projection.AdministratorAccess;
import pt.isep.bmc.dispatch.domain.projection.MembershipId;
import pt.isep.bmc.dispatch.domain.projection.ProjectedMembership;
import pt.isep.bmc.dispatch.domain.shared.UserId;

/**
 * Technical design 4.3: projections apply by version; only an active
 * administrator membership inside its validity period counts.
 */
class ProjectionRulesTest {

    private static final MembershipId MEMBERSHIP = new MembershipId(UUID.randomUUID());

    private static ProjectedMembership membership(String role, boolean active, long version) {
        return new ProjectedMembership(MEMBERSHIP, ADMIN_A, BUILDING_A, role, active, version, null, null, NOW);
    }

    private static ProjectedMembership administrator(Instant validFrom, Instant validUntil) {
        return new ProjectedMembership(MEMBERSHIP, ADMIN_A, BUILDING_A, "administrator", true, 1, validFrom, validUntil,
                NOW);
    }

    @Test
    void onlyANewerVersionReplacesTheStoredRow() {
        assertThat(membership("administrator", false, 2).replaces(membership("administrator", true, 1))).isTrue();
        assertThat(membership("administrator", true, 1).replaces(membership("administrator", false, 2)))
                .as("a replayed grant cannot undo a later revocation").isFalse();
        assertThat(membership("administrator", true, 1).replaces(membership("administrator", true, 1))).isFalse();
        assertThat(issue("in_coordination", true, "plumbing").replaces(dispatchablePlumbing())).isFalse();
    }

    @Test
    void residentsRevokedAdministratorsAndOtherUsersAdministerNothing() {
        assertThat(AdministratorAccess.of(ADMIN_A, List.of(membership("resident", true, 1)), NOW).administers(BUILDING_A))
                .isFalse();
        assertThat(AdministratorAccess.of(ADMIN_A, List.of(membership("administrator", false, 2)), NOW)
                .administers(BUILDING_A)).isFalse();
        assertThat(AdministratorAccess.of(new UserId("someone-else"), List.of(membership("administrator", true, 1)), NOW)
                .administers(BUILDING_A)).isFalse();
        assertThat(AdministratorAccess.of(ADMIN_A, List.of(membership("administrator", true, 1)), NOW)
                .administers(BUILDING_A)).isTrue();
    }

    @Test
    void anAdministratorCountsOnlyInsideTheValidityPeriod() {
        Instant start = NOW.minusSeconds(86_400);
        Instant end = NOW.plusSeconds(86_400);

        assertThat(AdministratorAccess.of(ADMIN_A, List.of(administrator(start, end)), NOW).administers(BUILDING_A))
                .isTrue();
        assertThat(AdministratorAccess.of(ADMIN_A, List.of(administrator(start, end)), end).administers(BUILDING_A))
                .as("the end is exclusive: the membership has ended, with no MembershipRevoked").isFalse();
        assertThat(AdministratorAccess.of(ADMIN_A, List.of(administrator(start, end)), start).administers(BUILDING_A))
                .as("the start is inclusive").isTrue();
        assertThat(AdministratorAccess.of(ADMIN_A, List.of(administrator(NOW.plusSeconds(1), null)), NOW)
                .administers(BUILDING_A)).as("not started yet").isFalse();
        assertThat(AdministratorAccess.of(ADMIN_A, List.of(administrator(null, null)), NOW).administers(BUILDING_A))
                .as("no validity in the event: open-ended").isTrue();
    }
}
