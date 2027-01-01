package pt.isep.bmc.issue.application;

import java.time.Instant;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.Deque;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;
import java.util.function.Supplier;
import pt.isep.bmc.issue.application.command.NotificationRequests;
import pt.isep.bmc.issue.application.port.out.AssociationRepository;
import pt.isep.bmc.issue.application.port.out.BuildingRepository;
import pt.isep.bmc.issue.application.port.out.ClosureDecisionRepository;
import pt.isep.bmc.issue.application.port.out.CriticalCheckLog;
import pt.isep.bmc.issue.application.port.out.CriticalSignalRepository;
import pt.isep.bmc.issue.application.port.out.DispatchEventLog;
import pt.isep.bmc.issue.application.port.out.DuplicateIdempotencyKeyException;
import pt.isep.bmc.issue.application.port.out.DuplicateReadModel;
import pt.isep.bmc.issue.application.port.out.EventOutbox;
import pt.isep.bmc.issue.application.port.out.IdGenerator;
import pt.isep.bmc.issue.application.port.out.IdempotencyRecord;
import pt.isep.bmc.issue.application.port.out.IdempotencyScope;
import pt.isep.bmc.issue.application.port.out.IdempotencyStore;
import pt.isep.bmc.issue.application.port.out.ImpactRepository;
import pt.isep.bmc.issue.application.port.out.InterventionRepository;
import pt.isep.bmc.issue.application.port.out.IssueRepository;
import pt.isep.bmc.issue.application.port.out.MembershipRepository;
import pt.isep.bmc.issue.application.port.out.OutboxEvent;
import pt.isep.bmc.issue.application.port.out.ReportRepository;
import pt.isep.bmc.issue.application.port.out.SubscriptionRepository;
import pt.isep.bmc.issue.application.port.out.SummaryRepository;
import pt.isep.bmc.issue.application.port.out.TransactionRunner;
import pt.isep.bmc.issue.application.port.out.TriageDecisionRepository;
import pt.isep.bmc.issue.application.port.out.TriageSuggestionRepository;
import pt.isep.bmc.issue.application.query.AssociationView;
import pt.isep.bmc.issue.domain.building.Area;
import pt.isep.bmc.issue.domain.building.AreaId;
import pt.isep.bmc.issue.domain.building.BuildingId;
import pt.isep.bmc.issue.domain.dispatch.DispatchEventRecord;
import pt.isep.bmc.issue.domain.dispatch.InterventionProjection;
import pt.isep.bmc.issue.domain.event.NotificationRequested;
import pt.isep.bmc.issue.domain.issue.AssociationDecision;
import pt.isep.bmc.issue.domain.issue.AssociationStatus;
import pt.isep.bmc.issue.domain.issue.ClosureDecision;
import pt.isep.bmc.issue.domain.issue.ComparableIssue;
import pt.isep.bmc.issue.domain.issue.CriticalCheckStatus;
import pt.isep.bmc.issue.domain.issue.CriticalSignal;
import pt.isep.bmc.issue.domain.issue.Issue;
import pt.isep.bmc.issue.domain.issue.IssueHistoryEntry;
import pt.isep.bmc.issue.domain.issue.IssueId;
import pt.isep.bmc.issue.domain.issue.IssuePair;
import pt.isep.bmc.issue.domain.issue.IssueSummary;
import pt.isep.bmc.issue.domain.issue.TriageDecision;
import pt.isep.bmc.issue.domain.issue.TriageSuggestion;
import pt.isep.bmc.issue.domain.membership.BuildingAccess;
import pt.isep.bmc.issue.domain.membership.Membership;
import pt.isep.bmc.issue.domain.membership.UserId;
import pt.isep.bmc.issue.domain.report.Report;
import pt.isep.bmc.issue.domain.report.ReportId;

/**
 * In-memory fakes of every output port. The transaction runner undoes the
 * writes of a transaction whose work throws, like a real rollback.
 */
public final class InMemoryPorts implements TransactionRunner, MembershipRepository, BuildingRepository,
        IssueRepository, ReportRepository, TriageDecisionRepository, TriageSuggestionRepository, EventOutbox,
        IdempotencyStore, IdGenerator, CriticalSignalRepository, CriticalCheckLog, InterventionRepository,
        DispatchEventLog {

    public final List<Membership> memberships = new ArrayList<>();
    public final Map<AreaId, Area> areas = new HashMap<>();
    public final List<Issue> issues = new ArrayList<>();
    public final List<IssueHistoryEntry> history = new ArrayList<>();
    public final Map<ReportId, Report> reports = new HashMap<>();
    public final List<OutboxEvent> outbox = new ArrayList<>();
    public final Map<IdempotencyScope, IdempotencyRecord> keys = new HashMap<>();
    public final List<TriageDecision> decisions = new ArrayList<>();
    public final List<ClosureDecision> closures = new ArrayList<>();
    public final List<AssociationDecision> associationDecisions = new ArrayList<>();
    public final Map<IssuePair, AssociationDecision> associations = new java.util.LinkedHashMap<>();
    public final List<TriageSuggestion> suggestions = new ArrayList<>();
    public final List<IssueSummary> summaries = new ArrayList<>();
    public final List<Mark> confirmations = new ArrayList<>();
    public final List<Mark> subscriptions = new ArrayList<>();
    public final List<CriticalSignal> criticalSignals = new ArrayList<>();
    public final Map<UUID, InterventionProjection> interventions = new java.util.LinkedHashMap<>();
    public final Map<String, DispatchEventRecord> dispatchEvents = new java.util.LinkedHashMap<>();
    /** Failed critical checks as they would be logged: "issue: exception class". Not undone by a rollback. */
    public final List<String> failedCriticalChecks = new ArrayList<>();
    /** When set, the next record() acts as if a concurrent transaction committed this record first. */
    public Runnable beforeNextRecord;
    public RuntimeException failNextTransaction;
    /** When n > 0, the n-th append from now fails. */
    public int failAppendNumber;
    /** When n > 0, the n-th history entry from now cannot be stored. */
    public int failHistoryNumber;

    /** One undo journal per open transaction; a nested transaction that commits is not undone by its parent. */
    private final Deque<List<Runnable>> journals = new ArrayDeque<>();

    @Override
    public <T> T inTransaction(Supplier<T> work) {
        if (failNextTransaction != null) {
            RuntimeException e = failNextTransaction;
            failNextTransaction = null;
            throw e;
        }
        journals.push(new ArrayList<>());
        try {
            T result = work.get();
            journals.pop();
            return result;
        } catch (RuntimeException e) {
            List<Runnable> undo = journals.pop();
            for (int i = undo.size() - 1; i >= 0; i--) {
                undo.get(i).run();
            }
            throw e;
        }
    }

    private void journal(Runnable undo) {
        if (!journals.isEmpty()) {
            journals.peek().add(undo);
        }
    }

    @Override
    public <T> T readOnly(Supplier<T> work) {
        return work.get();
    }

    @Override
    public List<Membership> findAll() {
        return List.copyOf(memberships);
    }

    @Override
    public List<Membership> findByUser(UserId userId) {
        return memberships.stream().filter(m -> m.userId().equals(userId)).toList();
    }

    @Override
    public List<Membership> findByBuilding(BuildingId buildingId) {
        return memberships.stream().filter(m -> m.buildingId().equals(buildingId)).toList();
    }

    /** The notification requests of US-10-03, written to this outbox. */
    public NotificationRequests notifications() {
        return new NotificationRequests(this, this, subscriptionRepository(), this, this);
    }

    /** The {@code NotificationRequested} rows written so far, in order. */
    public List<NotificationRequested> notificationRequests() {
        return outbox.stream()
                .map(OutboxEvent::event)
                .filter(NotificationRequested.class::isInstance)
                .map(NotificationRequested.class::cast)
                .toList();
    }

    @Override
    public Optional<Area> findArea(AreaId id) {
        return Optional.ofNullable(areas.get(id));
    }

    @Override
    public List<Area> findAreas(BuildingId buildingId) {
        return areas.values().stream().filter(a -> a.belongsTo(buildingId)).toList();
    }

    @Override
    public void add(Issue issue) {
        issues.add(issue);
        journal(() -> issues.remove(issue));
    }

    @Override
    public Optional<Issue> find(IssueId id) {
        return findForUpdate(id);
    }

    @Override
    public Optional<Issue> findForUpdate(IssueId id) {
        return issues.stream().filter(issue -> issue.id().equals(id)).findFirst();
    }

    @Override
    public void update(Issue issue) {
        Issue previous = findForUpdate(issue.id()).orElseThrow();
        int index = issues.indexOf(previous);
        issues.set(index, issue);
        journal(() -> issues.set(issues.indexOf(issue), previous));
    }

    @Override
    public List<IssueId> findWithPendingCriticalCheck(Optional<IssueId> after, int limit) {
        return issues.stream()
                .filter(issue -> issue.criticalCheckStatus() == CriticalCheckStatus.PENDING)
                .map(Issue::id)
                .sorted(Comparator.comparing(IssueId::toString))
                .filter(id -> after.isEmpty() || id.toString().compareTo(after.get().toString()) > 0)
                .limit(limit)
                .toList();
    }

    @Override
    public void add(CriticalSignal signal) {
        if (criticalSignals.stream()
                .anyMatch(s -> s.issueId().equals(signal.issueId()) && s.code().equals(signal.code()))) {
            throw new IllegalStateException("one signal per issue and rule");
        }
        criticalSignals.add(signal);
        journal(() -> criticalSignals.remove(signal));
    }

    @Override
    public Set<String> findCodes(IssueId issueId) {
        return criticalSignals.stream()
                .filter(signal -> signal.issueId().equals(issueId))
                .map(CriticalSignal::code)
                .collect(Collectors.toSet());
    }

    @Override
    public void checkFailed(IssueId issueId, String failure) {
        failedCriticalChecks.add(issueId + ": " + failure);
    }

    @Override
    public List<Report> findByIssue(IssueId issueId) {
        return reports.values().stream()
                .filter(report -> report.issueId().equals(issueId))
                .sorted(Comparator.comparing(Report::submittedAt))
                .toList();
    }

    @Override
    public List<InterventionProjection> forIssue(IssueId issueId) {
        return interventions.values().stream().filter(p -> p.issueId().equals(issueId)).toList();
    }

    @Override
    public void save(InterventionProjection intervention) {
        InterventionProjection previous = interventions.put(intervention.interventionId(), intervention);
        journal(() -> {
            if (previous == null) {
                interventions.remove(intervention.interventionId());
            } else {
                interventions.put(previous.interventionId(), previous);
            }
        });
    }

    @Override
    public boolean exists(String eventId) {
        return dispatchEvents.containsKey(eventId);
    }

    @Override
    public void add(DispatchEventRecord record) {
        if (dispatchEvents.putIfAbsent(record.event().eventId(), record) == null) {
            journal(() -> dispatchEvents.remove(record.event().eventId()));
        }
    }

    @Override
    public int nextHistorySequence(IssueId id) {
        return (int) history.stream().filter(entry -> entry.issueId().equals(id)).count() + 1;
    }

    @Override
    public void add(TriageDecision decision) {
        decisions.add(decision);
        journal(() -> decisions.remove(decision));
    }

    @Override
    public Optional<TriageDecision> find(IssueId issueId, long resultingVersion) {
        return decisions.stream()
                .filter(d -> d.issueId().equals(issueId) && d.resultingVersion() == resultingVersion)
                .findFirst();
    }

    @Override
    public boolean existsByEventId(UUID eventId) {
        return suggestions.stream().anyMatch(suggestion -> suggestion.eventId().equals(eventId));
    }

    @Override
    public void add(TriageSuggestion suggestion) {
        suggestions.add(suggestion);
        journal(() -> suggestions.remove(suggestion));
    }

    @Override
    public boolean existsByIssueAndAuthor(IssueId issueId, UserId author) {
        return reports.values().stream()
                .anyMatch(report -> report.issueId().equals(issueId) && report.authorUserId().equals(author));
    }

    @Override
    public void appendHistory(IssueHistoryEntry entry) {
        if (failHistoryNumber > 0 && --failHistoryNumber == 0) {
            throw new IllegalStateException("simulated storage failure");
        }
        history.add(entry);
        journal(() -> history.remove(entry));
    }

    @Override
    public void add(Report report) {
        reports.put(report.id(), report);
        journal(() -> reports.remove(report.id()));
    }

    @Override
    public Optional<Report> findById(ReportId id) {
        return Optional.ofNullable(reports.get(id));
    }

    @Override
    public boolean appendIfAbsent(OutboxEvent event) {
        if (outbox.stream().anyMatch(existing -> existing.eventId().equals(event.eventId()))) {
            return false;
        }
        append(event);
        return true;
    }

    @Override
    public void append(OutboxEvent event) {
        if (failAppendNumber > 0 && --failAppendNumber == 0) {
            throw new IllegalStateException("simulated outbox failure");
        }
        outbox.add(event);
        journal(() -> outbox.remove(event));
    }

    @Override
    public Optional<IdempotencyRecord> find(IdempotencyScope scope) {
        return Optional.ofNullable(keys.get(scope));
    }

    @Override
    public void record(IdempotencyRecord record) {
        if (beforeNextRecord != null) {
            Runnable race = beforeNextRecord;
            beforeNextRecord = null;
            race.run();
        }
        if (keys.containsKey(record.scope())) {
            throw new DuplicateIdempotencyKeyException();
        }
        keys.put(record.scope(), record);
        journal(() -> keys.remove(record.scope()));
    }

    @Override
    public void deleteIfExpired(IdempotencyScope scope, Instant now) {
        IdempotencyRecord record = keys.get(scope);
        if (record != null && record.isExpiredAt(now)) {
            keys.remove(scope);
            journal(() -> keys.put(scope, record));
        }
    }

    @Override
    public int deleteExpired(Instant now, int limit) {
        List<IdempotencyScope> expired = keys.values().stream()
                .filter(r -> r.isExpiredAt(now))
                .sorted(Comparator.comparing(IdempotencyRecord::expiresAt))
                .limit(limit)
                .map(IdempotencyRecord::scope)
                .toList();
        expired.forEach(keys::remove);
        return expired.size();
    }

    @Override
    public UUID newId() {
        return UUID.randomUUID();
    }

    /** One user's impact confirmation or subscription for an issue. */
    public record Mark(IssueId issueId, UserId userId) {
    }

    /**
     * Summaries, impact confirmations and subscriptions have methods whose
     * signatures collide with other ports, so each is its own view of this
     * object, sharing its rollback.
     */
    public SummaryRepository summaryRepository() {
        return new SummaryRepository() {
            @Override
            public void add(IssueSummary summary) {
                summaries.add(summary);
                journal(() -> summaries.remove(summary));
            }

            @Override
            public Optional<IssueSummary> find(IssueId issueId, long resultingVersion) {
                return summaries.stream()
                        .filter(s -> s.issueId().equals(issueId) && s.resultingVersion() == resultingVersion)
                        .findFirst();
            }
        };
    }

    public ImpactRepository impactRepository() {
        return new ImpactRepository() {
            @Override
            public boolean exists(IssueId issueId, UserId userId) {
                return confirmations.contains(new Mark(issueId, userId));
            }

            @Override
            public void add(IssueId issueId, UserId userId, Instant confirmedAt) {
                addMark(confirmations, new Mark(issueId, userId));
            }

            @Override
            public void remove(IssueId issueId, UserId userId) {
                removeMark(confirmations, new Mark(issueId, userId));
            }

            /** As in the SQL: only confirmations of people who are active residents of the issue's building. */
            @Override
            public long count(IssueId issueId, Instant now) {
                BuildingId building = InMemoryPorts.this.find(issueId).orElseThrow().buildingId();
                return confirmations.stream()
                        .filter(mark -> mark.issueId().equals(issueId))
                        .filter(mark -> BuildingAccess.of(mark.userId(), findByUser(mark.userId()), now)
                                .isResidentOf(building))
                        .count();
            }
        };
    }

    /** Decisions about duplicates (US-05), appended and undone with the transaction. */
    public AssociationRepository associationRepository() {
        return new AssociationRepository() {
            @Override
            public Optional<AssociationStatus> statusOf(IssuePair pair) {
                return Optional.ofNullable(associations.get(pair)).flatMap(AssociationDecision::resultingStatus);
            }

            @Override
            public void add(AssociationDecision decision) {
                associationDecisions.add(decision);
                AssociationDecision previous = decision.resultingStatus().isPresent()
                        ? associations.put(decision.pair(), decision)
                        : associations.remove(decision.pair());
                journal(() -> {
                    associationDecisions.remove(decision);
                    if (previous == null) {
                        associations.remove(decision.pair());
                    } else {
                        associations.put(decision.pair(), previous);
                    }
                });
            }

            @Override
            public Optional<AssociationDecision> find(IssueId issueId, long resultingVersion) {
                return associationDecisions.stream()
                        .filter(d -> d.pair().first().equals(issueId) || d.pair().second().equals(issueId))
                        .filter(d -> d.versionOf(issueId) == resultingVersion)
                        .findFirst();
            }
        };
    }

    /** What the duplicate rules compare (US-05), read from the issues and reports held here. */
    public DuplicateReadModel duplicateReadModel() {
        return new DuplicateReadModel() {
            @Override
            public Optional<ComparableIssue> findComparable(IssueId id) {
                return InMemoryPorts.this.find(id).map(InMemoryPorts.this::comparable);
            }

            @Override
            public List<ComparableIssue> findOpenInSameArea(ComparableIssue subject, Instant from, Instant to,
                                                            int limit) {
                return issues.stream()
                        .filter(issue -> !issue.id().equals(subject.id()))
                        .filter(issue -> issue.buildingId().equals(subject.buildingId()))
                        .filter(issue -> issue.areaId().equals(subject.areaId()))
                        .filter(issue -> issue.state().isOpen())
                        .filter(issue -> !issue.createdAt().isBefore(from) && !issue.createdAt().isAfter(to))
                        .limit(limit)
                        .map(InMemoryPorts.this::comparable)
                        .toList();
            }

            @Override
            public List<AssociationView> findAssociations(IssueId id) {
                return associations.values().stream()
                        .filter(d -> d.pair().first().equals(id) || d.pair().second().equals(id))
                        .map(d -> {
                            Issue other = InMemoryPorts.this.find(d.otherThan(id)).orElseThrow();
                            return new AssociationView(other.id(), other.version(), other.state(),
                                    areas.get(other.areaId()).label(), other.createdAt(),
                                    d.resultingStatus().orElseThrow(), d.decidedAt(), d.reason());
                        })
                        .toList();
            }
        };
    }

    private ComparableIssue comparable(Issue issue) {
        return new ComparableIssue(issue.id(), issue.buildingId(), issue.areaId(), areas.get(issue.areaId()).label(),
                issue.state(), issue.version(), issue.createdAt(), issue.category(),
                findByIssue(issue.id()).stream().map(Report::text).toList());
    }

    /** Closure decisions (US-09-02), appended and undone with the transaction. */
    public ClosureDecisionRepository closureRepository() {
        return new ClosureDecisionRepository() {
            @Override
            public void add(ClosureDecision decision) {
                if (find(decision.issueId(), decision.resultingVersion()).isPresent()) {
                    throw new IllegalStateException("one decision per issue version");
                }
                closures.add(decision);
                journal(() -> closures.remove(decision));
            }

            @Override
            public Optional<ClosureDecision> find(IssueId issueId, long resultingVersion) {
                return closures.stream()
                        .filter(d -> d.issueId().equals(issueId) && d.resultingVersion() == resultingVersion)
                        .findFirst();
            }
        };
    }

    public SubscriptionRepository subscriptionRepository() {
        return new SubscriptionRepository() {
            @Override
            public boolean exists(IssueId issueId, UserId userId) {
                return subscriptions.contains(new Mark(issueId, userId));
            }

            @Override
            public void add(IssueId issueId, UserId userId, Instant subscribedAt) {
                addMark(subscriptions, new Mark(issueId, userId));
            }

            @Override
            public void remove(IssueId issueId, UserId userId) {
                removeMark(subscriptions, new Mark(issueId, userId));
            }

            @Override
            public List<UserId> findByIssue(IssueId issueId) {
                return subscriptions.stream().filter(mark -> mark.issueId().equals(issueId)).map(Mark::userId)
                        .toList();
            }
        };
    }

    private void addMark(List<Mark> marks, Mark mark) {
        if (marks.contains(mark)) {
            throw new IllegalStateException("one row per user and issue");
        }
        marks.add(mark);
        journal(() -> marks.remove(mark));
    }

    private void removeMark(List<Mark> marks, Mark mark) {
        if (marks.remove(mark)) {
            journal(() -> marks.add(mark));
        }
    }
}
