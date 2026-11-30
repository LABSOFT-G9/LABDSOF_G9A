package pt.isep.bmc.issue.domain.notification;

import java.time.Instant;
import java.util.Collection;
import java.util.Collections;
import java.util.Comparator;
import java.util.List;
import java.util.Objects;
import java.util.Set;
import java.util.TreeSet;
import java.util.stream.Stream;
import pt.isep.bmc.issue.domain.building.BuildingId;
import pt.isep.bmc.issue.domain.issue.Issue;
import pt.isep.bmc.issue.domain.membership.BuildingAccess;
import pt.isep.bmc.issue.domain.membership.Membership;
import pt.isep.bmc.issue.domain.membership.MembershipRole;
import pt.isep.bmc.issue.domain.membership.UserId;

/**
 * Who may be told about one issue at one moment (US-10-03). Every set is
 * worked out from today's memberships and the issue as it is now, with the
 * same rule that lets a person open the issue
 * ({@link BuildingAccess#canViewIssue}), so a notification never links to a
 * page its recipient gets a {@code 404} for.
 *
 * <ul>
 *   <li><b>Administrators:</b> active administrators of the building.</li>
 *   <li><b>Residents:</b> active residents of the building.</li>
 *   <li><b>Followers:</b> the people who reported the issue, always (a
 *       required update), and the subscribers who may still see it (an
 *       optional one). A subscription row alone is not enough: someone who
 *       left the building, or whose role changed, is checked again (#110).</li>
 * </ul>
 *
 * <p>Sets come sorted by user ID, so a request split into parts is split the
 * same way every time.
 */
public final class Audience {

    private static final Comparator<UserId> BY_ID = Comparator.comparing(UserId::value);

    private final Set<UserId> administrators;
    private final Set<UserId> residents;
    private final Set<UserId> reporters;
    private final Set<UserId> subscribers;
    private final boolean published;

    private Audience(
            Set<UserId> administrators, Set<UserId> residents, Set<UserId> reporters, Set<UserId> subscribers,
            boolean published) {
        this.administrators = administrators;
        this.residents = residents;
        this.reporters = reporters;
        this.subscribers = subscribers;
        this.published = published;
    }

    /**
     * @param buildingMemberships every membership of the issue's building, active or not; others are ignored
     * @param reporters           the authors of the issue's reports
     * @param subscribers         the users with a subscription row for the issue
     */
    public static Audience of(
            Issue issue, Collection<Membership> buildingMemberships, Collection<UserId> reporters,
            Collection<UserId> subscribers, Instant now) {
        Objects.requireNonNull(issue, "issue");
        Objects.requireNonNull(now, "now");
        BuildingId building = issue.buildingId();
        return new Audience(
                active(buildingMemberships, building, MembershipRole.ADMINISTRATOR, now),
                active(buildingMemberships, building, MembershipRole.RESIDENT, now),
                sorted(reporters.stream()),
                sorted(subscribers.stream()),
                issue.isPublished());
    }

    public Set<UserId> administrators() {
        return administrators;
    }

    public Set<UserId> residents() {
        return residents;
    }

    /** The reporters, and the subscribers who may see the issue now. */
    public Set<UserId> followers() {
        return sorted(Stream.concat(reporters.stream(), subscribers.stream().filter(this::canView)));
    }

    /** {@link BuildingAccess#canViewIssue}, for this issue and its building's memberships. */
    boolean canView(UserId user) {
        return reporters.contains(user)
                || administrators.contains(user)
                || (published && residents.contains(user));
    }

    private static Set<UserId> active(
            Collection<Membership> memberships, BuildingId building, MembershipRole role, Instant now) {
        return sorted(memberships.stream()
                .filter(m -> m.buildingId().equals(building) && m.role() == role && m.isActiveAt(now))
                .map(Membership::userId));
    }

    private static Set<UserId> sorted(Stream<UserId> users) {
        TreeSet<UserId> set = new TreeSet<>(BY_ID);
        users.forEach(set::add);
        return Collections.unmodifiableSortedSet(set);
    }

    /** Every user of the given sets once, in ID order, without {@code excluded}. */
    static List<UserId> union(UserId excluded, List<Set<UserId>> sets) {
        TreeSet<UserId> all = new TreeSet<>(BY_ID);
        sets.forEach(all::addAll);
        if (excluded != null) {
            all.remove(excluded);
        }
        return List.copyOf(all);
    }
}
