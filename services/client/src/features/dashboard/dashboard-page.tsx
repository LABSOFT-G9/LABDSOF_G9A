import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  AlertTriangle,
  Building2,
  CalendarCheck,
  CircleCheck,
  Clock,
  HardHat,
  Inbox,
  type LucideIcon,
  Plus,
  Route,
  ShieldCheck,
  Siren,
  Timer,
  TimerOff,
} from "lucide-react";
import { useMemo, useState } from "react";
import { useServices } from "@/app/context";
import type { AttentionItem, BuildingKpis, Issue, IssueCategory } from "@/contracts/issue";
import { useSession } from "@/features/auth";
import { buildingKpisQuery, dashboardIssuesQuery } from "@/features/dashboard/api";
import { BarList } from "@/features/dashboard/bar-list";
import { computeKpis, isOpen, isUrgent, type Kpis } from "@/features/dashboard/kpis";
import { assignmentsQuery } from "@/features/interventions";
import { IssueProgress, IssueStateBadge, LIFECYCLE } from "@/features/issues";
import { areasQuery } from "@/features/reports";
import type { Session, SessionMembership } from "@/ports/auth-session";
import { BuildingView } from "@/shared/components/building/building-view";
import { ErrorState } from "@/shared/components/error-state";
import { PageHeader } from "@/shared/components/page-header";
import { t } from "@/shared/i18n";
import { buildingLayout, type FloorLevel, floorOf } from "@/shared/lib/building";
import { timeAgo } from "@/shared/lib/format";
import { cn } from "@/shared/lib/utils";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/shared/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/shared/ui/empty";
import { Skeleton } from "@/shared/ui/skeleton";

const D = t.dashboard;
const CATEGORIES: readonly IssueCategory[] = ["plumbing", "electrical", "lift", "cleaning", "structural", "other"];

/**
 * No building and no contractor link: over HTTP `/me` never says who is a contractor (#80), so this is either one or
 * someone who has just registered. Only their requests in Dispatch can tell.
 */
const mayBeContractor = (session: Session) => session.contractor === null && session.memberships.length === 0;

export function DashboardPage() {
  const session = useSession();
  const { dispatch } = useServices();
  const firstName = session.name.split(" ")[0] ?? session.name;
  const administers = session.memberships.some((m) => m.role === "administrator");
  const staff = session.platformRoles.includes("platform_staff");
  const unsure = !staff && mayBeContractor(session);
  const requests = useQuery({ ...assignmentsQuery(dispatch), enabled: unsure });
  const contractor = !staff && (session.contractor !== null || (unsure && (requests.data?.items.length ?? 0) > 0));
  const subtitle = administers
    ? D.subtitleAdmin
    : session.memberships.length > 0
      ? D.subtitleResident
      : contractor
        ? D.subtitleContractor
        : D.subtitle;

  return (
    <>
      <PageHeader title={D.greeting(firstName)} subtitle={subtitle} />

      {staff || session.contractor ? (
        <div className="mb-6 flex flex-wrap gap-2">
          {staff ? (
            <Badge variant="secondary">
              <ShieldCheck aria-hidden />
              {D.platformStaff}
            </Badge>
          ) : null}
          {session.contractor ? (
            <Badge variant="secondary">
              <HardHat aria-hidden />
              {D.contractor(session.contractor.status)}
            </Badge>
          ) : null}
        </div>
      ) : null}

      {session.memberships.length > 0 ? (
        <BuildingsOverview memberships={session.memberships} />
      ) : contractor ? null : unsure && requests.isPending ? (
        <div role="status">
          <span className="sr-only">{t.common.loading}</span>
          <Skeleton className="h-24 w-full" />
        </div>
      ) : unsure && requests.isError ? (
        <ErrorState error={requests.error} onRetry={() => void requests.refetch()} />
      ) : (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Building2 aria-hidden />
            </EmptyMedia>
            <EmptyTitle>{D.noMemberships}</EmptyTitle>
            <EmptyDescription>{D.noMembershipsHint}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}

      {contractor ? <ContractorOverview /> : null}
    </>
  );
}

function BuildingsOverview({ memberships }: { memberships: readonly SessionMembership[] }) {
  const { issues: issueApi, clock } = useServices();
  const [buildingId, setBuildingId] = useState(memberships[0]!.buildingId);
  const membership = memberships.find((m) => m.buildingId === buildingId) ?? memberships[0]!;
  const administrator = membership.role === "administrator";
  const query = useQuery(dashboardIssuesQuery(issueApi));
  const areas = useQuery(areasQuery(issueApi, membership.buildingId));
  // An administrator's figures come from the Issue service, over every issue of the building (US-25).
  const figures = useQuery({ ...buildingKpisQuery(issueApi, membership.buildingId), enabled: administrator });
  const main = administrator ? figures : query;

  const now = clock.now();
  const issues = useMemo(
    () => (query.data?.items ?? []).filter((issue) => issue.buildingId === membership.buildingId),
    [query.data, membership.buildingId],
  );
  const kpis = computeKpis(issues, now);
  const floors = useMemo(
    () =>
      buildingLayout([
        ...(areas.data ?? []).map((a) => floorOf(a.label)),
        ...issues.map((i) => floorOf(i.areaLabel)),
        ...(figures.data?.openByArea ?? []).map((a) => floorOf(a.areaLabel)),
      ]),
    [areas.data, issues, figures.data],
  );
  const partial = !!query.data && !query.data.complete;

  return (
    <div className="space-y-6">
      {memberships.length > 1 ? (
        <div role="group" aria-label={D.buildings} className="bg-muted inline-flex flex-wrap gap-1 rounded-lg p-1">
          {memberships.map((m) => (
            <Button
              key={m.buildingId}
              size="sm"
              variant={m.buildingId === buildingId ? "default" : "ghost"}
              aria-pressed={m.buildingId === buildingId}
              onClick={() => setBuildingId(m.buildingId)}
            >
              <Building2 aria-hidden />
              {m.buildingName}
              <span className="text-xs opacity-70">· {D.roles[m.role]}</span>
            </Button>
          ))}
        </div>
      ) : null}

      {main.isPending ? (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6" role="status">
          <span className="sr-only">{t.common.loading}</span>
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <Skeleton key={i} className="h-24" />
          ))}
        </div>
      ) : main.isError ? (
        <ErrorState error={main.error} onRetry={() => void main.refetch()} />
      ) : administrator && figures.data ? (
        <AdministratorView
          figures={figures.data}
          issues={issues}
          partial={partial}
          membership={membership}
          floors={floors}
          now={now}
        />
      ) : (
        <ResidentView kpis={kpis} issues={issues} membership={membership} floors={floors} now={now} />
      )}

      {!administrator && query.data && !query.data.complete ? (
        <p className="text-muted-foreground text-xs">{D.partial(query.data.items.length)}</p>
      ) : null}
    </div>
  );
}

interface ViewProps {
  kpis: Kpis;
  issues: readonly Issue[];
  membership: SessionMembership;
  floors: FloorLevel[];
  now: Date;
}

function Tile({
  label,
  value,
  hint,
  icon: Icon,
  tone,
}: {
  label: string;
  value: string | number;
  hint?: string;
  icon: LucideIcon;
  tone?: "alert";
}) {
  return (
    <Card className="gap-2 py-4">
      <CardContent className="space-y-1.5 px-4">
        <p className="text-muted-foreground flex items-center gap-1.5 text-xs font-medium">
          <Icon className={cn("size-3.5", tone === "alert" && "text-destructive")} aria-hidden />
          {label}
        </p>
        <p className="tabular text-3xl font-semibold tracking-tight">{value}</p>
        {hint ? <p className="text-muted-foreground text-xs">{hint}</p> : null}
      </CardContent>
    </Card>
  );
}

interface AdministratorViewProps {
  figures: BuildingKpis;
  /** Whole issues, for the chosen floor's list; the latest ones only when `partial`. */
  issues: readonly Issue[];
  partial: boolean;
  membership: SessionMembership;
  floors: FloorLevel[];
  now: Date;
}

/** Open issues per floor, from the service's count per area (the floor is read from the area's label). */
function openByFloor(figures: BuildingKpis): ReadonlyMap<FloorLevel | null, number> {
  const counts = new Map<FloorLevel | null, number>();
  for (const area of figures.openByArea) {
    if (area.open === 0) continue;
    const floor = floorOf(area.areaLabel);
    counts.set(floor, (counts.get(floor) ?? 0) + area.open);
  }
  return counts;
}

const seconds = (value: number | null) => (value === null ? D.kpi.none : D.duration(value * 1000));

function AdministratorView({ figures, issues, partial, membership, floors, now }: AdministratorViewProps) {
  const [floor, setFloor] = useState<FloorLevel | null>(null);
  const byFloor = useMemo(() => openByFloor(figures), [figures]);
  const onFloor = floor === null ? [] : issues.filter((i) => isOpen(i) && floorOf(i.areaLabel) === floor);

  return (
    <>
      <section aria-label={membership.buildingName} className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Tile label={D.kpi.open} value={figures.open} icon={Inbox} />
        <Tile
          label={D.kpi.awaitingTriage}
          value={figures.awaitingTriage}
          hint={D.kpi.triagePending(figures.triageOverdue)}
          icon={Clock}
          {...(figures.triageOverdue > 0 ? { tone: "alert" as const } : {})}
        />
        <Tile
          label={D.kpi.urgent}
          value={figures.urgent}
          hint={D.kpi.urgentHint}
          icon={Siren}
          {...(figures.urgent > 0 ? { tone: "alert" as const } : {})}
        />
        <Tile label={D.kpi.underWay} value={figures.underWay} hint={D.kpi.underWayHint} icon={Route} />
        <Tile label={D.kpi.resolved} value={figures.resolved} icon={CircleCheck} />
        <Tile
          label={D.kpi.medianAge}
          value={seconds(figures.medianOpenAgeSeconds)}
          hint={D.kpi.medianAgeHint}
          icon={CalendarCheck}
        />
        <Tile
          label={D.kpi.timeToTriage}
          value={seconds(figures.medianTimeToTriageSeconds)}
          hint={D.kpi.timeToTriageHint}
          icon={Timer}
        />
        <Tile
          label={D.kpi.timeToClose}
          value={seconds(figures.medianTimeToCloseSeconds)}
          hint={D.kpi.timeToCloseHint}
          icon={TimerOff}
        />
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle role="heading" aria-level={2} className="text-base">
              {D.building}
            </CardTitle>
            <CardDescription>{D.buildingHint}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <BuildingView
              name={membership.buildingName}
              floors={floors}
              counts={byFloor}
              highlight={floor ?? undefined}
              onSelectFloor={(level) => setFloor((current) => (current === level ? null : level))}
            />
            {floor !== null ? (
              <div aria-live="polite" className="border-t pt-4">
                <h3 className="mb-2 text-sm font-semibold">{D.floorIssues(t.building.floor(floor))}</h3>
                {onFloor.length === 0 ? (
                  <p className="text-muted-foreground text-sm">{D.floorEmpty}</p>
                ) : (
                  <IssueLinks items={onFloor.map(linkOf)} now={now} />
                )}
                {partial ? <p className="text-muted-foreground mt-2 text-xs">{D.partialFloor(issues.length)}</p> : null}
              </div>
            ) : null}
          </CardContent>
        </Card>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle role="heading" aria-level={2} className="flex items-center gap-2 text-base">
                <AlertTriangle className="size-4" aria-hidden />
                {D.attention}
              </CardTitle>
            </CardHeader>
            <CardContent>
              {figures.attention.length === 0 ? (
                <p className="text-muted-foreground text-sm">{D.attentionEmpty}</p>
              ) : (
                <IssueLinks items={figures.attention} now={now} />
              )}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle role="heading" aria-level={2} className="text-base">
                {D.pipeline}
              </CardTitle>
              <CardDescription>{D.pipelineHint}</CardDescription>
            </CardHeader>
            <CardContent>
              <BarList
                rows={[...LIFECYCLE, "cancelled" as const].map((state) => ({
                  key: state,
                  label: t.issues.states[state],
                  value: figures.byState[state],
                }))}
              />
            </CardContent>
          </Card>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle role="heading" aria-level={2} className="text-base">
            {D.byCategory}
          </CardTitle>
        </CardHeader>
        <CardContent>
          <BarList
            className="lg:grid lg:grid-cols-2 lg:gap-x-12 lg:gap-y-2.5 lg:space-y-0"
            rows={[
              ...CATEGORIES.map((category) => ({
                key: category,
                label: t.issues.categories[category],
                value: figures.byCategory[category],
              })),
              { key: "untriaged", label: D.untriaged, value: figures.byCategory.untriaged },
            ]}
          />
        </CardContent>
      </Card>
    </>
  );
}

function ResidentView({ kpis, issues, membership, floors, now }: ViewProps) {
  const home = membership.unit ? floorOf(`Unit ${membership.unit}`) : null;
  const latest = issues.toSorted((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 4);
  return (
    <>
      <section aria-label={membership.buildingName} className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Tile label={D.kpi.open} value={kpis.open} icon={Inbox} />
        <Tile label={D.kpi.underWay} value={kpis.underWay} hint={D.kpi.underWayHint} icon={Route} />
        <Tile label={D.kpi.resolved} value={kpis.resolved} icon={CircleCheck} />
        <Card className="justify-center gap-2 py-4">
          <CardContent className="px-4">
            <Button asChild className="w-full">
              <Link to="/reports/new">
                <Plus aria-hidden />
                {D.reportFault}
              </Link>
            </Button>
          </CardContent>
        </Card>
      </section>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle role="heading" aria-level={2} className="flex items-center gap-2 text-base">
              <Building2 className="size-4" aria-hidden />
              {membership.buildingName}
            </CardTitle>
            <CardDescription className="flex flex-wrap items-center gap-2">
              <Badge variant="outline">{D.roles[membership.role]}</Badge>
              {membership.unit ? <span>{D.unit(membership.unit)}</span> : null}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <BuildingView
              name={membership.buildingName}
              floors={floors}
              counts={kpis.byFloor}
              {...(home === null ? {} : { highlight: home })}
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle role="heading" aria-level={2} className="text-base">
              {D.latest}
            </CardTitle>
          </CardHeader>
          <CardContent>
            {latest.length === 0 ? (
              <p className="text-muted-foreground text-sm">{D.latestEmpty}</p>
            ) : (
              <IssueLinks items={latest.map(linkOf)} now={now} progress />
            )}
          </CardContent>
        </Card>
      </div>
    </>
  );
}

/** What a link to an issue shows: the service's attention items have exactly this, whole issues more. */
type IssueLink = Pick<AttentionItem, "issueId" | "areaLabel" | "state" | "createdAt" | "urgent">;

const linkOf = (issue: Issue): IssueLink => ({
  issueId: issue.issueId,
  areaLabel: issue.areaLabel,
  state: issue.state,
  createdAt: issue.createdAt,
  urgent: isUrgent(issue),
});

function IssueLinks({ items, now, progress = false }: { items: readonly IssueLink[]; now: Date; progress?: boolean }) {
  return (
    <ul className="divide-y">
      {items.map((issue) => (
        <li key={issue.issueId} className="space-y-2 py-3 first:pt-0 last:pb-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <Link
                to="/issues/$issueId"
                params={{ issueId: issue.issueId }}
                className="font-medium underline-offset-4 hover:underline focus-visible:underline"
              >
                {issue.areaLabel}
              </Link>
              <p className="text-muted-foreground text-xs">
                {timeAgo(issue.createdAt, now)}
                {issue.urgent ? (
                  <span className="text-destructive ml-2 inline-flex items-center gap-1 font-medium">
                    <Siren className="size-3" aria-hidden />
                    {D.urgentMark}
                  </span>
                ) : null}
              </p>
            </div>
            <IssueStateBadge state={issue.state} />
          </div>
          {progress ? <IssueProgress state={issue.state} /> : null}
        </li>
      ))}
    </ul>
  );
}

function ContractorOverview() {
  const { dispatch, clock } = useServices();
  const query = useQuery(assignmentsQuery(dispatch));
  const items = query.data?.items ?? [];
  const now = clock.now();
  const awaiting = items.filter((a) => a.awaitingResponseTo !== null).length;
  const booked = items.filter((a) => a.state === "booked").length;
  const active = items.filter((a) => a.state === "in_progress").length;

  return (
    <section aria-labelledby="requests-title" className="mt-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="requests-title" className="text-lg font-semibold">
          {D.requests.title}
        </h2>
        <Button asChild variant="outline" size="sm">
          <Link to="/requests">{D.requests.all}</Link>
        </Button>
      </div>
      {query.isPending ? (
        <Skeleton className="h-24 w-full" />
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : (
        <>
          <div className="grid grid-cols-3 gap-3">
            <Tile
              label={D.requests.awaiting}
              value={awaiting}
              icon={Clock}
              {...(awaiting > 0 ? { tone: "alert" as const } : {})}
            />
            <Tile label={D.requests.booked} value={booked} icon={CalendarCheck} />
            <Tile label={D.requests.active} value={active} icon={HardHat} />
          </div>
          <Card>
            <CardHeader>
              <CardTitle role="heading" aria-level={2} className="text-base">
                {D.requests.latest}
              </CardTitle>
            </CardHeader>
            <CardContent>
              {items.length === 0 ? (
                <p className="text-muted-foreground text-sm">{D.requests.empty}</p>
              ) : (
                <ul className="divide-y">
                  {items.slice(0, 4).map((a) => (
                    <li
                      key={a.interventionId}
                      className="flex flex-wrap items-center justify-between gap-2 py-3 first:pt-0 last:pb-0"
                    >
                      <div className="min-w-0">
                        <Link
                          to="/requests/$interventionId"
                          params={{ interventionId: a.interventionId }}
                          className="font-medium underline-offset-4 hover:underline focus-visible:underline"
                        >
                          {a.work.areaLabel}
                        </Link>
                        <p className="text-muted-foreground text-xs">{timeAgo(a.updatedAt, now)}</p>
                      </div>
                      <Badge variant={a.awaitingResponseTo !== null ? "default" : "outline"}>
                        {a.awaitingResponseTo !== null ? D.requests.awaiting : t.booking.interventionStates[a.state]}
                      </Badge>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </section>
  );
}
