import { MapPin } from "lucide-react";
import { t } from "@/shared/i18n";
import { compareFloors, type FloorLevel } from "@/shared/lib/building";
import { cn } from "@/shared/lib/utils";

export interface FloorListProps {
  /** Bottom to top, as `buildingLayout` returns them; shown top to bottom, like the building. */
  readonly floors: readonly FloorLevel[];
  readonly highlight?: FloorLevel | null;
  /** Open issues per floor (dashboard). */
  readonly counts?: ReadonlyMap<FloorLevel | null, number>;
  readonly onSelectFloor?: (level: FloorLevel) => void;
  readonly className?: string;
}

/**
 * The building as text: one row per floor, the highlighted one marked by an icon and a word, never colour alone
 * (NFR-07). It sits next to the 3D model as its text alternative, and replaces it where WebGL is not available.
 */
export function FloorList({ floors, highlight = null, counts, onSelectFloor, className }: FloorListProps) {
  const top = [...floors].sort(compareFloors).reverse();
  const max = Math.max(1, ...top.map((level) => counts?.get(level) ?? 0));
  return (
    <ol className={cn("@container space-y-1 text-sm", className)}>
      {top.map((level) => {
        const here = level === highlight;
        const count = counts?.get(level) ?? 0;
        const body = (
          <>
            <span className="flex min-w-[7rem] flex-1 items-center gap-2">
              {here ? (
                <MapPin className="text-primary size-3.5 shrink-0" aria-hidden />
              ) : (
                <span className="size-3.5 shrink-0" />
              )}
              <span className={cn("truncate", here && "font-semibold")}>{t.building.floor(level)}</span>
              {here ? <span className="text-primary text-xs font-medium">{t.building.here}</span> : null}
            </span>
            {counts ? (
              <span className="flex shrink-0 items-center gap-2">
                <span
                  className="bg-muted relative hidden h-1.5 w-12 overflow-hidden rounded-full @xs:block"
                  aria-hidden
                >
                  <span
                    className="bg-primary absolute inset-y-0 left-0 rounded-full"
                    style={{ width: `${(count / max) * 100}%` }}
                  />
                </span>
                <span className="tabular text-muted-foreground text-right text-xs whitespace-nowrap">
                  {t.building.openIssues(count)}
                </span>
              </span>
            ) : null}
          </>
        );
        const row = cn(
          "flex min-h-8 w-full items-center justify-between gap-3 rounded-md px-2 py-1",
          here && "bg-primary/10",
        );
        return (
          <li key={String(level)} aria-current={here ? "location" : undefined}>
            {onSelectFloor ? (
              <button
                type="button"
                onClick={() => onSelectFloor(level)}
                className={cn(
                  row,
                  "hover:bg-accent focus-visible:ring-ring/50 text-left outline-none focus-visible:ring-[3px]",
                )}
              >
                {body}
              </button>
            ) : (
              <div className={row}>{body}</div>
            )}
          </li>
        );
      })}
    </ol>
  );
}
