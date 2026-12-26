import { useInfiniteQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Building2, FileText, Layers, Plus, Search, X } from "lucide-react";
import { useId, useState } from "react";
import { useServices } from "@/app/context";
import type { IssueState, ReportSummary } from "@/contracts/issue";
import { useSession } from "@/features/auth";
import { IssueProgress, IssueStateBadge } from "@/features/issues";
import { reportListQuery } from "@/features/reports/api";
import { ErrorState } from "@/shared/components/error-state";
import { PageHeader } from "@/shared/components/page-header";
import { t } from "@/shared/i18n";
import { floorOf } from "@/shared/lib/building";
import { formatDateTime, timeAgo } from "@/shared/lib/format";
import { cn } from "@/shared/lib/utils";
import { Button } from "@/shared/ui/button";
import { Card, CardContent } from "@/shared/ui/card";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/shared/ui/empty";
import { Input } from "@/shared/ui/input";
import { Skeleton } from "@/shared/ui/skeleton";

type Stage = "all" | "open" | "underWay" | "closed";
const STAGES: readonly Stage[] = ["all", "open", "underWay", "closed"];
const STAGE_OF: Record<IssueState, Exclude<Stage, "all">> = {
  received: "open",
  in_triage: "open",
  triaged: "open",
  in_coordination: "underWay",
  scheduled: "underWay",
  in_progress: "underWay",
  awaiting_validation: "underWay",
  resolved: "closed",
  cancelled: "closed",
};

function NewReportButton() {
  return (
    <Button asChild>
      <Link to="/reports/new">
        <Plus aria-hidden />
        {t.reports.newReport}
      </Link>
    </Button>
  );
}

/** US-01: "view it again later". Own reports, plus every report of the buildings the caller administers. */
export function ReportsPage() {
  const { issues, clock } = useServices();
  const session = useSession();
  const query = useInfiniteQuery(reportListQuery(issues));
  const reports = query.data?.pages.flatMap((page) => page.items) ?? [];
  const [stage, setStage] = useState<Stage>("all");
  const [buildingId, setBuildingId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const searchId = useId();

  const buildingName = (id: string) => session.memberships.find((m) => m.buildingId === id)?.buildingName ?? null;
  const needle = search.trim().toLowerCase();
  const inScope = reports.filter(
    (r) =>
      (buildingId === null || r.buildingId === buildingId) && (!needle || r.areaLabel.toLowerCase().includes(needle)),
  );
  const shown = inScope.filter((r) => stage === "all" || STAGE_OF[r.issue.state] === stage);
  const count = (s: Stage) => inScope.filter((r) => s === "all" || STAGE_OF[r.issue.state] === s).length;
  const filtered = stage !== "all" || buildingId !== null || needle !== "";
  const clear = () => {
    setStage("all");
    setBuildingId(null);
    setSearch("");
  };

  return (
    <>
      <PageHeader title={t.reports.title} subtitle={t.reports.subtitle} />
      <div className="mb-6">
        <NewReportButton />
      </div>
      {query.isPending ? (
        <div className="space-y-3" role="status">
          <span className="sr-only">{t.common.loading}</span>
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-24 w-full" />
          ))}
        </div>
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : reports.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <FileText aria-hidden />
            </EmptyMedia>
            <EmptyTitle>{t.reports.empty}</EmptyTitle>
            <EmptyDescription>{t.reports.emptyHint}</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <NewReportButton />
          </EmptyContent>
        </Empty>
      ) : (
        <>
          <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
            <div
              role="group"
              aria-label={t.reports.filterLabel}
              className="bg-muted inline-flex w-fit flex-wrap gap-1 rounded-lg p-1"
            >
              {STAGES.map((s) => (
                <Button
                  key={s}
                  size="sm"
                  variant={stage === s ? "default" : "ghost"}
                  aria-pressed={stage === s}
                  onClick={() => setStage(s)}
                >
                  {t.reports.filters[s]}
                  <span className="tabular text-xs opacity-70">{count(s)}</span>
                </Button>
              ))}
            </div>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
              {session.memberships.length > 1 ? (
                <div role="group" aria-label={t.reports.building} className="flex flex-wrap gap-1">
                  <Button
                    size="sm"
                    variant={buildingId === null ? "secondary" : "ghost"}
                    aria-pressed={buildingId === null}
                    onClick={() => setBuildingId(null)}
                  >
                    {t.reports.allBuildings}
                  </Button>
                  {session.memberships.map((m) => (
                    <Button
                      key={m.buildingId}
                      size="sm"
                      variant={buildingId === m.buildingId ? "secondary" : "ghost"}
                      aria-pressed={buildingId === m.buildingId}
                      onClick={() => setBuildingId(m.buildingId)}
                    >
                      {m.buildingName}
                    </Button>
                  ))}
                </div>
              ) : null}
              <div className="relative sm:w-64">
                <label htmlFor={searchId} className="sr-only">
                  {t.reports.search}
                </label>
                <Search
                  className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2"
                  aria-hidden
                />
                <Input
                  id={searchId}
                  type="search"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder={t.reports.searchPlaceholder}
                  className="pl-8"
                />
              </div>
            </div>
          </div>

          <p className="text-muted-foreground mb-3 text-sm" aria-live="polite">
            {t.reports.shown(shown.length, reports.length)}
            {filtered && query.hasNextPage ? ` · ${t.reports.loadedOnly}` : null}
          </p>

          {shown.length === 0 ? (
            <Empty className="border">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <Search aria-hidden />
                </EmptyMedia>
                <EmptyTitle>{t.reports.noMatch}</EmptyTitle>
                <EmptyDescription>{t.reports.noMatchHint}</EmptyDescription>
              </EmptyHeader>
              <EmptyContent>
                <Button variant="outline" onClick={clear}>
                  <X aria-hidden />
                  {t.reports.clearFilters}
                </Button>
              </EmptyContent>
            </Empty>
          ) : (
            <ul className="grid gap-3 md:grid-cols-2">
              {shown.map((report) => (
                <li key={report.reportId}>
                  <ReportCard report={report} building={buildingName(report.buildingId)} now={clock.now()} />
                </li>
              ))}
            </ul>
          )}
          {query.hasNextPage ? (
            <Button
              variant="outline"
              className="mt-4"
              disabled={query.isFetchingNextPage}
              onClick={() => void query.fetchNextPage()}
            >
              {query.isFetchingNextPage ? t.reports.loadingMore : t.reports.showMore}
            </Button>
          ) : null}
        </>
      )}
    </>
  );
}

/** The whole card answers the pointer; the area name is the one link (its accessible name stays the area). */
function ReportCard({ report, building, now }: { report: ReportSummary; building: string | null; now: Date }) {
  const floor = floorOf(report.areaLabel);
  return (
    <Card
      className={cn(
        "relative h-full gap-4 py-4 transition-[transform,box-shadow] duration-(--duration-fast) ease-(--ease-out)",
        "focus-within:ring-ring/50 hover:-translate-y-0.5 hover:shadow-md focus-within:ring-[3px]",
      )}
    >
      <CardContent className="space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <Link
              to="/reports/$reportId"
              params={{ reportId: report.reportId }}
              className="font-semibold outline-none after:absolute after:inset-0 after:rounded-xl"
            >
              {report.areaLabel}
            </Link>
            <p className="text-muted-foreground flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
              {building ? (
                <span className="inline-flex items-center gap-1">
                  <Building2 className="size-3" aria-hidden />
                  {building}
                </span>
              ) : null}
              {floor !== null ? (
                <span className="inline-flex items-center gap-1">
                  <Layers className="size-3" aria-hidden />
                  {t.building.floor(floor)}
                </span>
              ) : null}
            </p>
          </div>
          <IssueStateBadge state={report.issue.state} />
        </div>
        <IssueProgress state={report.issue.state} />
        <p className="text-muted-foreground text-xs">
          {report.authoredByMe ? t.reports.mine : t.reports.sources[report.source]} ·{" "}
          <time dateTime={report.submittedAt} title={formatDateTime(report.submittedAt)}>
            {timeAgo(report.submittedAt, now)}
          </time>
        </p>
      </CardContent>
    </Card>
  );
}
